import type { AudioCodec, CanvasSink, Input, WrappedCanvas } from 'mediabunny';

import { decodeSong } from './audio.web';
import { segmentAt, type CompSegment, type CompSource, type Composition } from './composition';
import { Compositor, type Picture } from './compositor.web';
import type { ExportOptions, ExportResult } from './exporter.web';
import { mediaBlob } from './library';
import { frameSize } from './player.web';

// Renders the finished video one frame at a time: every frame is read from the footage at its exact
// time, drawn, and written as H.264 with the song as AAC. Nothing is played, so nothing depends on how
// fast the device is: a slow phone takes longer and still writes every frame. The recorder in
// exporter.web.ts stands in where a browser can't write these.

const SAMPLE_RATE = 48_000;
/** The song under the cutaways' own sound. */
const SFX_GAIN = 0.5;
/** A cut into the middle of a song clicks without a moment to come in and go out. */
const FADE_IN = 0.004;
const FADE_OUT = 0.03;

/** Every phone and every app plays AAC. Browser tests can widen this list. */
const soundCodecs = (): AudioCodec[] => (globalThis as { __SHOWTIME_SOUND_CODECS__?: AudioCodec[] }).__SHOWTIME_SOUND_CODECS__ ?? ['aac'];

const bitrateFor = (pixels: number) => (pixels >= 1920 * 1080 ? 14_000_000 : pixels >= 1280 * 720 ? 9_000_000 : 5_000_000);

/** This browser can write the video frame by frame at this size. */
async function codecsFor(width: number, height: number): Promise<{ sound: AudioCodec } | undefined> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof AudioEncoder === 'undefined') return undefined;
  const { canEncodeVideo, getFirstEncodableAudioCodec } = await import('mediabunny');
  if (!(await canEncodeVideo('avc', { width, height, bitrate: bitrateFor(width * height) }).catch(() => false))) return undefined;
  const sound = await getFirstEncodableAudioCodec(soundCodecs(), { numberOfChannels: 2, sampleRate: SAMPLE_RATE, bitrate: 256_000 }).catch(() => null);
  return sound ? { sound } : undefined;
}

/** The song from where the video starts to where it ends, with the cutaways' sound under it. */
async function mix(comp: Composition, songUrl: string): Promise<AudioBuffer> {
  const seconds = comp.durationSec - comp.startSec;
  const ac = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * SAMPLE_RATE)), SAMPLE_RATE);
  const song = ac.createBufferSource();
  song.buffer = await decodeSong(ac, songUrl);
  const level = ac.createGain();
  if (comp.startSec > 0.01) {
    level.gain.setValueAtTime(0, 0);
    level.gain.linearRampToValueAtTime(1, FADE_IN);
  }
  if (comp.durationSec < song.buffer.duration - 0.05) {
    level.gain.setValueAtTime(1, Math.max(FADE_IN, seconds - FADE_OUT));
    level.gain.linearRampToValueAtTime(0, seconds);
  }
  song.connect(level).connect(ac.destination);
  song.start(0, comp.startSec, seconds);
  const under = ac.createGain();
  under.gain.value = SFX_GAIN;
  under.connect(ac.destination);
  for (const cue of comp.sfx ?? []) {
    try {
      const blob = await mediaBlob(cue.mediaId);
      if (!blob) continue;
      const node = ac.createBufferSource();
      node.buffer = await ac.decodeAudioData(await blob.arrayBuffer());
      node.connect(under);
      node.start(Math.max(0, cue.at - comp.startSec), 0, cue.dur);
    } catch {
      // That cutaway plays with the song alone.
    }
  }
  return ac.startRendering();
}

/** One footage file, opened when the video first needs it and read in order from there. */
class Reel {
  private input?: Input;
  private sink?: CanvasSink;
  private first = 0;

  constructor(
    private readonly src: CompSource,
    private readonly frame: { width: number; height: number },
  ) {}

  private async open(): Promise<CanvasSink> {
    if (this.sink) return this.sink;
    const { ALL_FORMATS, BlobSource, CanvasSink: Sink, Input: Reader } = await import('mediabunny');
    const kept = this.src.mediaId ? await mediaBlob(this.src.mediaId) : undefined;
    const blob = kept ?? (this.src.url ? await fetch(this.src.url).then((r) => (r.ok ? r.blob() : undefined)) : undefined);
    if (!blob) throw new Error('Some of the footage is missing on this device.');
    this.input = new Reader({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await this.input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('Some of the footage could not be read.');
    this.first = await track.getFirstTimestamp();
    // Turned the way it was filmed, and no bigger than the video needs: a phone's 4K clip in a 1080p
    // video would only cost memory. A quarter over, so punch-ins stay sharp.
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    const scale = Math.min(1, Math.max(this.frame.width / width, this.frame.height / height) * 1.25);
    this.sink = new Sink(track, { width: Math.max(2, Math.round(width * scale)), height: Math.max(2, Math.round(height * scale)), fit: 'fill', poolSize: 2 });
    return this.sink;
  }

  /** The frames at these moments of the file, one for each, in order. */
  async *at(times: Iterable<number>): AsyncGenerator<WrappedCanvas | null> {
    const sink = await this.open();
    const from = this.first;
    yield* sink.canvasesAtTimestamps(
      (function* () {
        for (const t of times) yield Math.max(from, t);
      })(),
    );
  }

  close(): void {
    this.input?.dispose();
    this.input = undefined;
    this.sink = undefined;
  }
}

/** Lets the page breathe without slowing down when the tab is in the background, the way timers do. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

/** A decoder or encoder that goes quiet has stalled: give up on it, so the recorder can take over. */
const STALL_MS = 20_000;

function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The export stalled.')), STALL_MS);
  });
  return Promise.race([work, stalled]).finally(() => clearTimeout(timer));
}

/** The finished video, or undefined when this browser can't write it this way. */
export async function exportFrames(comp: Composition, songUrl: string, opts: ExportOptions & { fps: number }): Promise<ExportResult | undefined> {
  const { fps } = opts;
  const { width, height } = frameSize(comp.aspect, opts.size);
  const codecs = await codecsFor(width, height);
  if (!codecs) return undefined;
  const { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output } = await import('mediabunny');
  const stopped = () => {
    if (opts.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
  };

  const sound = await mix(comp, songUrl);
  stopped();

  const canvas = document.createElement('canvas');
  const compositor = new Compositor(canvas);
  compositor.resize(width, height);
  // No players: the frames are handed over one by one.
  compositor.setComposition(comp, new Map());

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: bitrateFor(width * height), keyFrameInterval: 2 });
  const audio = new AudioBufferSource({ codec: codecs.sound, bitrate: 256_000 });
  output.addVideoTrack(picture, { frameRate: fps });
  output.addAudioTrack(audio);

  const reels = new Map<string, Reel>();
  let frames: AsyncGenerator<WrappedCanvas | null> | undefined;
  try {
    await output.start();
    const total = Math.max(1, Math.round((comp.durationSec - comp.startSec) * fps));
    const timeOf = (i: number) => comp.startSec + i / fps;
    let on: CompSegment | undefined;
    for (let i = 0; i < total; i++) {
      stopped();
      const t = timeOf(i);
      const seg = segmentAt(comp.segments, t);
      if (seg !== on) {
        await frames?.return(undefined);
        frames = undefined;
        on = seg;
        const source = seg?.source;
        const src = source && comp.sources.find((s) => s.id === source.id);
        if (seg && source && src && (src.mediaId || src.url)) {
          let reel = reels.get(src.id);
          if (!reel) reels.set(src.id, (reel = new Reel(src, { width, height })));
          frames = reel.at(
            (function* () {
              for (let k = i; k < total && segmentAt(comp.segments, timeOf(k)) === seg; k++) yield source.mediaAt + (timeOf(k) - seg.start);
            })(),
          );
        }
      }
      let shown: Picture | null | undefined;
      if (frames) {
        const next = await within(frames.next());
        const c = next.done ? undefined : next.value?.canvas;
        // Nothing at this moment: the last frame stays up.
        shown = c ? { image: c, width: c.width, height: c.height } : null;
      }
      compositor.render(t, false, shown);
      await within(picture.add(i / fps, 1 / fps));
      if (i % 6 === 0) {
        opts.onProgress?.(i / total);
        await breathe();
      }
    }
    picture.close();
    await audio.add(sound);
    audio.close();
    await output.finalize();
    if (!target.buffer) throw new Error('The video came out empty.');
    opts.onProgress?.(1);
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), extension: 'mp4', width, height };
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  } finally {
    await frames?.return(undefined).catch(() => undefined);
    for (const reel of reels.values()) reel.close();
    compositor.dispose();
  }
}

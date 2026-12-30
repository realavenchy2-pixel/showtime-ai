import type { AudioCodec, CanvasSink, Input, WrappedCanvas } from 'mediabunny';

import { decodeSong } from './audio.web';
import { litStretches, segmentAt, type CompSegment, type CompSource, type Composition } from './composition';
import { Compositor, type Picture } from './compositor.web';
import { followCuts } from './cutouts';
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

/** Whether this browser can really write one: having the encoders isn't enough, some can't write the sound. */
export async function canWriteFrames(width: number, height: number): Promise<boolean> {
  return !!(await codecsFor(width, height));
}

/** Something that plays before the video starts: a clip, with its own sound. */
export interface Opener {
  blob: Blob;
  seconds: number;
}

/** The song from where the video starts to where it ends, with the cutaways' sound under it. */
async function mix(comp: Composition, songUrl: string, opener?: Opener): Promise<AudioBuffer> {
  const seconds = comp.durationSec - comp.startSec;
  const from = opener?.seconds ?? 0;
  const ac = new OfflineAudioContext(2, Math.max(1, Math.round((from + seconds) * SAMPLE_RATE)), SAMPLE_RATE);
  if (opener) {
    try {
      const voice = ac.createBufferSource();
      voice.buffer = await ac.decodeAudioData(await opener.blob.arrayBuffer());
      const out = ac.createGain();
      out.gain.setValueAtTime(1, Math.max(0, from - 0.06));
      out.gain.linearRampToValueAtTime(0, from);
      voice.connect(out).connect(ac.destination);
      voice.start(0, 0, from);
    } catch {
      // Nobody was heard on it: it opens quiet.
    }
  }
  const song = ac.createBufferSource();
  song.buffer = await decodeSong(ac, songUrl);
  const level = ac.createGain();
  if (comp.startSec > 0.01) {
    level.gain.setValueAtTime(0, from);
    level.gain.linearRampToValueAtTime(1, from + FADE_IN);
  }
  if (comp.durationSec < song.buffer.duration - 0.05) {
    level.gain.setValueAtTime(1, from + Math.max(FADE_IN, seconds - FADE_OUT));
    level.gain.linearRampToValueAtTime(0, from + seconds);
  }
  song.connect(level).connect(ac.destination);
  song.start(from, comp.startSec, seconds);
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
      node.start(from + Math.max(0, cue.at - comp.startSec), 0, cue.dur);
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
    private readonly src: Pick<CompSource, 'mediaId' | 'url'> & { blob?: Blob },
    private readonly frame: { width: number; height: number },
  ) {}

  private async open(): Promise<CanvasSink> {
    if (this.sink) return this.sink;
    const { ALL_FORMATS, BlobSource, CanvasSink: Sink, Input: Reader } = await import('mediabunny');
    const kept = this.src.blob ?? (this.src.mediaId ? await mediaBlob(this.src.mediaId) : undefined);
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

/** A drawing that holds, no bigger than the video needs. A canvas, because a bitmap goes into WebGL upside down. */
async function stillOf(src: Pick<CompSource, 'mediaId' | 'url'>, frame: { width: number; height: number }): Promise<HTMLCanvasElement> {
  const blob = (src.mediaId ? await mediaBlob(src.mediaId) : undefined) ?? (src.url ? await fetch(src.url).then((r) => (r.ok ? r.blob() : undefined)) : undefined);
  if (!blob) throw new Error('One of the drawings is missing on this device.');
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, Math.max(frame.width / bitmap.width, frame.height / bitmap.height) * 1.25);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: Math.max(2, Math.round(bitmap.width * scale)), height: Math.max(2, Math.round(bitmap.height * scale)) });
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** Fills the page with a picture, cropped to its middle. */
function cover(g: CanvasRenderingContext2D, image: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): void {
  const scale = Math.max(width / image.width, height / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  g.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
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

/** How much of the bar cutting them out of the room is, when none of it was done before. */
const CUT_SHARE = 0.4;

/** A decoder or encoder that goes quiet has stalled: give up on it, so the recorder can take over. */
const STALL_MS = 20_000;

function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The export stalled.')), STALL_MS);
  });
  return Promise.race([work, stalled]).finally(() => clearTimeout(timer));
}

/** Stretches shown some other way than the video, on the same clock and under the same song, each one ending in a flash. */
export interface Before {
  comp: Composition;
  parts: { start: number; end: number }[];
}

/** How long the white takes to clear. */
const FLASH_SEC = 0.3;

export interface FrameOptions extends ExportOptions {
  fps: number;
  opener?: Opener;
  before?: Before;
  /** Draws on top of every frame of the video itself. `at` is song time. */
  stamp?: (g: CanvasRenderingContext2D, width: number, height: number, at: number) => void;
}

/** The finished video, or undefined when this browser can't write it this way. */
export async function exportFrames(comp: Composition, songUrl: string, opts: FrameOptions): Promise<ExportResult | undefined> {
  const { fps, opener, before, stamp } = opts;
  const { width, height } = frameSize(comp.aspect, opts.size);
  const codecs = await codecsFor(width, height);
  if (!codecs) return undefined;
  const { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output } = await import('mediabunny');
  const stopped = () => {
    if (opts.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
  };

  const sound = await mix(comp, songUrl, opener);
  stopped();

  // Who's in front in every frame there's a light on. Mostly it's done already, from when they watched the take.
  const cuts = followCuts([comp, ...(before ? [before.comp] : [])].flatMap(litStretches));
  let share = 0;
  let from = 1;
  await cuts?.all((done) => {
    from = Math.min(from, done);
    share = from < 1 ? CUT_SHARE * (done - from) : 0;
    if (share) opts.onProgress?.(share);
  }, opts.signal);
  share = from < 1 ? CUT_SHARE * (1 - from) : 0;
  if (opts.signal?.aborted) cuts?.stop();
  stopped();

  const drawer = (what: Composition) => {
    const canvas = document.createElement('canvas');
    const compositor = new Compositor(canvas);
    compositor.resize(width, height);
    // No players: the frames are handed over one by one.
    compositor.setComposition(what, new Map());
    compositor.setCuts(cuts);
    return { comp: what, canvas, compositor };
  };
  const video = drawer(comp);
  const other = before && drawer(before.comp);
  /** Which of the two is up at this moment of the song. */
  const upAt = (t: number) => (other && before?.parts.some((x) => t >= x.start - 1e-6 && t < x.end - 1e-6) ? other : video);

  // With something before the video or on top of it, every frame goes onto a page of its own first.
  const page = opener || other || stamp ? document.createElement('canvas') : undefined;
  if (page) Object.assign(page, { width, height });
  const g = page?.getContext('2d', { alpha: false });

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const picture = new CanvasSource(page ?? video.canvas, { codec: 'avc', bitrate: bitrateFor(width * height), keyFrameInterval: 2 });
  const audio = new AudioBufferSource({ codec: codecs.sound, bitrate: 256_000 });
  output.addVideoTrack(picture, { frameRate: fps });
  output.addAudioTrack(audio);

  const reels = new Map<string, Reel>();
  let frames: AsyncGenerator<WrappedCanvas | null> | undefined;
  try {
    await output.start();
    const total = Math.max(1, Math.round((comp.durationSec - comp.startSec) * fps));
    const lead = opener ? Math.round(opener.seconds * fps) : 0;
    const progress = (done: number) => opts.onProgress?.(share + (1 - share) * (done / (lead + total)));
    if (opener && g) {
      const reel = new Reel({ blob: opener.blob }, { width, height });
      reels.set('opener', reel);
      let i = 0;
      const moments = reel.at(Array.from({ length: lead }, (_, k) => k / fps));
      for await (const shown of { [Symbol.asyncIterator]: () => ({ next: () => within(moments.next()) }) }) {
        stopped();
        // Nothing at this moment: the last frame stays up.
        if (shown) cover(g, shown.canvas, width, height);
        await within(picture.add(i / fps, 1 / fps));
        i += 1;
        if (i % 6 === 0) {
          progress(i);
          await breathe();
        }
      }
      await moments.return(undefined);
    }
    const timeOf = (i: number) => comp.startSec + i / fps;
    let on: CompSegment | undefined;
    /** The drawing this stretch holds, until it's been put up. */
    let still: HTMLCanvasElement | undefined;
    for (let i = 0; i < total; i++) {
      stopped();
      const t = timeOf(i);
      const up = upAt(t);
      const segAt = (at: number) => (upAt(at) === up ? segmentAt(up.comp.segments, at) : undefined);
      const seg = segAt(t);
      if (seg !== on) {
        await frames?.return(undefined);
        frames = undefined;
        on = seg;
        still = undefined;
        const source = seg?.source;
        const src = source && up.comp.sources.find((s) => s.id === source.id);
        const { stepFps } = up.comp;
        /** On twos: each drawing stays up until the next one. */
        const drawnAt = (along: number) => (stepFps ? Math.floor(along * stepFps + 1e-3) / stepFps : along);
        if (seg && src?.still) still = await stillOf(src, { width, height });
        else if (seg && source && src && (src.mediaId || src.url)) {
          let reel = reels.get(src.id);
          if (!reel) reels.set(src.id, (reel = new Reel(src, { width, height })));
          frames = reel.at(
            (function* () {
              for (let k = i; k < total && segAt(timeOf(k)) === seg; k++) yield source.mediaAt + drawnAt(timeOf(k) - seg.start);
            })(),
          );
        }
      }
      let shown: Picture | null | undefined;
      if (still) {
        shown = { image: still, width: still.width, height: still.height };
        still = undefined;
      } else if (seg?.push !== undefined) {
        shown = null;
      } else if (frames) {
        const next = await within(frames.next());
        const c = next.done ? undefined : next.value?.canvas;
        // Nothing at this moment: the last frame stays up.
        shown = c ? { image: c, width: c.width, height: c.height, at: next.value!.timestamp } : null;
      }
      up.compositor.render(t, false, shown);
      if (g) {
        g.drawImage(up.canvas, 0, 0);
        const flashed = before?.parts.reduce((last, x) => (x.end <= t + 1e-6 ? Math.max(last, x.end) : last), -1) ?? -1;
        if (flashed >= 0 && t - flashed < FLASH_SEC) {
          g.fillStyle = `rgba(255,255,255,${((1 - (t - flashed) / FLASH_SEC) ** 2).toFixed(3)})`;
          g.fillRect(0, 0, width, height);
        }
        stamp?.(g, width, height, t);
      }
      await within(picture.add((lead + i) / fps, 1 / fps));
      if (i % 6 === 0) progress(lead + i);
      if (opts.behind || i % 6 === 0) await breathe();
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
    cuts?.stop();
    video.compositor.dispose();
    other?.compositor.dispose();
  }
}

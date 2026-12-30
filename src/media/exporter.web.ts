import { RECORD_FPS } from '@/engine/switchx';
import type { Song } from '@/engine/types';

import { audioContext, playPrimed, primeElement, songUrlNow } from './audio.web';
import { litStretches, type Composition } from './composition';
import { Compositor } from './compositor.web';
import { followCuts } from './cutouts';
import { canWriteFrames, exportFrames } from './frameExport.web';
import { mediaBlob } from './library';
import { frameSize, sourceUrls } from './player.web';
import { recordingMime } from './recorder.web';

// Renders the finished video on this device, frame by frame where the browser can write H.264 and AAC
// (frameExport.web.ts). Where it can't, this plays the composition into a canvas at full size, with the
// master song as its sound, and records the result in real time.

export interface ExportOptions {
  /** Longest side in pixels. */
  size: number;
  fps?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** A song player that was started inside a tap, so phones let it play during the render. */
  audio?: ExportAudio;
  /** Something's playing on the screen meanwhile: it lets go after every frame, so that doesn't stutter. */
  behind?: boolean;
}

export type ExportAudio = HTMLAudioElement;

/**
 * Call straight from the tap that starts an export. Phones refuse to start sound later on their own,
 * so the song's player and the audio engine are both woken up here.
 */
export function prepareExportAudio(song: Song | undefined): ExportAudio | undefined {
  audioContext();
  const url = song ? songUrlNow(song) : undefined;
  if (!url) return undefined;
  const audio = new Audio();
  audio.crossOrigin = 'anonymous';
  audio.preload = 'auto';
  audio.src = url;
  primeElement(audio);
  return audio;
}

const sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

export interface ExportResult {
  blob: Blob;
  /** File extension that matches what this browser can write: mp4 where it can, webm otherwise. */
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
}

export function canExport(): boolean {
  // Whatever records takes here can record the finished video too, so there's always a way out.
  return typeof MediaRecorder !== 'undefined' && !!recordingMime() && 'captureStream' in HTMLCanvasElement.prototype;
}

export async function exportComposition(comp: Composition, songUrl: string, opts: ExportOptions): Promise<ExportResult> {
  try {
    const made = await exportFrames(comp, songUrl, { ...opts, fps: opts.fps ?? RECORD_FPS });
    if (made) return made;
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    // A file or a codec it couldn't get through: playing it back still can.
    console.warn('export: recording it instead', err);
  }
  return recordComposition(comp, songUrl, opts);
}

/** Plays the video and records it, in real time. */
async function recordComposition(comp: Composition, songUrl: string, opts: ExportOptions): Promise<ExportResult> {
  const mime = recordingMime();
  if (!mime) throw new Error('This browser cannot save video. Try Chrome or Safari.');
  // Footage is recorded at this rate, so nothing is doubled or dropped to fit another one.
  const fps = opts.fps ?? RECORD_FPS;
  const { width, height } = frameSize(comp.aspect, opts.size);
  const canvas = document.createElement('canvas');
  const compositor = new Compositor(canvas);
  compositor.resize(width, height);
  compositor.setComposition(comp, await sourceUrls(comp));
  const cuts = followCuts(litStretches(comp));
  await cuts?.all(undefined, opts.signal);
  compositor.setCuts(cuts);

  const own = !opts.audio;
  const audio = opts.audio ?? new Audio();
  if (own) {
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = songUrl;
  }
  audio.pause();
  if (audio.readyState < 3) {
    await new Promise<void>((resolve, reject) => {
      audio.addEventListener('canplay', () => resolve(), { once: true });
      audio.addEventListener('error', () => reject(new Error('The song could not be loaded for the export.')), { once: true });
      if (own) audio.load();
    });
  }
  audio.currentTime = comp.startSec;

  // The song goes straight into the file, not to the speakers.
  const ac = audioContext();
  const dest = ac.createMediaStreamDestination();
  let source = sources.get(audio);
  if (!source) {
    source = ac.createMediaElementSource(audio);
    sources.set(audio, source);
  }
  source.connect(dest);

  // Premium sound effects: decoded up front, then started on the audio clock under the song.
  const sfxGain = ac.createGain();
  sfxGain.gain.value = 0.5;
  sfxGain.connect(dest);
  const sfx: { at: number; dur: number; buffer: AudioBuffer }[] = [];
  for (const cue of comp.sfx ?? []) {
    try {
      const blob = await mediaBlob(cue.mediaId);
      if (blob) sfx.push({ at: cue.at, dur: cue.dur, buffer: await ac.decodeAudioData(await blob.arrayBuffer()) });
    } catch {
      // That cutaway plays with the song alone.
    }
  }
  const startSfx = () => {
    const t0 = ac.currentTime - (audio.currentTime - comp.startSec);
    for (const x of sfx) {
      const when = t0 + (x.at - comp.startSec);
      if (when + x.dur < ac.currentTime) continue;
      const node = ac.createBufferSource();
      node.buffer = x.buffer;
      node.connect(sfxGain);
      const skip = Math.max(0, ac.currentTime - when);
      node.start(Math.max(ac.currentTime, when), skip, Math.max(0.05, x.dur - skip));
    }
  };

  const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const pixels = width * height;
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: pixels >= 1920 * 1080 ? 14_000_000 : pixels >= 1280 * 720 ? 9_000_000 : 5_000_000,
    audioBitsPerSecond: 192_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };

  let raf = 0;
  const cleanup = () => {
    cancelAnimationFrame(raf);
    audio.pause();
    try {
      source.disconnect(dest);
    } catch {
      // Already disconnected.
    }
    if (own) {
      audio.removeAttribute('src');
      audio.load();
    }
    stream.getTracks().forEach((t) => t.stop());
    try {
      sfxGain.disconnect();
    } catch {
      // Already disconnected.
    }
    cuts?.stop();
    compositor.dispose();
  };

  return new Promise<ExportResult>((resolve, reject) => {
    const fail = (err: Error) => {
      cleanup();
      reject(err);
    };
    recorder.onerror = () => fail(new Error('The export stopped. Keep this tab open and on screen while it renders.'));
    recorder.onstop = () => {
      cleanup();
      if (opts.signal?.aborted) return reject(new DOMException('Export cancelled', 'AbortError'));
      resolve({ blob: new Blob(chunks, { type: recorder.mimeType || mime }), extension: mime.includes('mp4') ? 'mp4' : 'webm', width, height });
    };
    opts.signal?.addEventListener('abort', () => recorder.state !== 'inactive' && recorder.stop(), { once: true });

    const start = comp.startSec;
    const end = comp.durationSec;
    const draw = () => {
      const t = audio.currentTime;
      compositor.render(Math.min(t, end), true);
      opts.onProgress?.(Math.min(1, Math.max(0, (t - start) / Math.max(0.001, end - start))));
      if (t >= end - 0.02 || audio.ended) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      raf = requestAnimationFrame(draw);
    };

    // Draw the first frame before recording starts so the file doesn't open on black.
    compositor.render(start, false);
    const begin = () => {
      recorder.start(1000);
      playPrimed(audio).then(
        () => {
          startSfx();
          raf = requestAnimationFrame(draw);
        },
        () => fail(new Error('The export could not start playing the song.')),
      );
    };
    // Give the first footage file a moment to decode its opening frame.
    const waitStart = performance.now();
    const wait = () => {
      compositor.render(start, false);
      if (compositor.ready(start) || performance.now() - waitStart > 4000) begin();
      else raf = requestAnimationFrame(wait);
    };
    wait();
  });
}

/** Whether this browser can write a file this size frame by frame. */
export const canWriteAt = (width: number, height: number): Promise<boolean> => canWriteFrames(width, height);

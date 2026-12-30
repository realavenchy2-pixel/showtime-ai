import { titleFromFile } from '@/engine/edits';
import type { Song } from '@/engine/types';

import { analyzeTrack, envelopes, mixToMono, peaks, type Analysis } from './analyze';
import { demoAudioUrl, mediaBlob, mediaUrl, mediaUrlNow, saveMedia } from './library';
import type { ImportedSong } from './types';
import { smallSong } from './ulaw';

// Browser audio: decoding files, mapping an imported song, and the one shared AudioContext.

/** Rate everything is analyzed at. Plenty for beats, and a quarter of the memory of 44.1 kHz stereo. */
const ANALYSIS_RATE = 22050;

let ctx: AudioContext | undefined;

/** The shared context. Browsers start it suspended; call from a tap so `resume` is allowed. */
export function audioContext(): AudioContext {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx ??= new Ctor();
  // An iPhone has a third one: interrupted, after a call or while something else had the sound.
  if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
  return ctx;
}

/**
 * How long sound takes to come out after the browser plays it, when the browser says. Bluetooth
 * headphones can add a fifth of a second, and the artist performs to what they hear.
 */
export function outputLag(): number {
  const sec = (audioContext() as AudioContext & { outputLatency?: number }).outputLatency;
  return typeof sec === 'number' && sec > 0 && sec < 0.6 ? sec : 0;
}

/** The whole song, decoded at the context's own rate. */
export async function decodeSong(ac: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('The song could not be loaded for the export.');
  return ac.decodeAudioData(await res.arrayBuffer());
}

export async function decodeMono(data: ArrayBuffer): Promise<{ mono: Float32Array; sampleRate: number }> {
  const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const off = new Offline(1, 1, ANALYSIS_RATE);
  const buffer = await off.decodeAudioData(data);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return { mono: mixToMono(channels), sampleRate: buffer.sampleRate };
}

/** What the recorder reads from a song: its hits over time, and the waveform close up. */
interface SongDetail {
  onset: Float32Array;
  peaks: number[];
}

/** The song that was decoded last. A part of it's about to be cut out, and decoding three minutes again takes a phone seconds. */
let decoded: { key: string; mono: Float32Array; sampleRate: number } | undefined;
let lettingGo: ReturnType<typeof setTimeout> | undefined;
const KEPT_MS = 90_000;
function keepDecoded(key: string, mono: Float32Array, sampleRate: number): void {
  decoded = { key, mono, sampleRate };
  clearTimeout(lettingGo);
  lettingGo = setTimeout(() => (decoded = undefined), KEPT_MS);
}

/** Waveform points a second close up: enough to see every hit. */
const DETAIL_RATE = 10;
const detailCache = new Map<string, Promise<SongDetail>>();

function detailOf(mono: Float32Array, sampleRate: number): SongDetail {
  return { onset: envelopes(mono, sampleRate).onset, peaks: peaks(mono, Math.max(1, Math.round((mono.length / sampleRate) * DETAIL_RATE))) };
}

/** Reads a song file the artist picked: saves it, finds the tempo and bar grid. */
export async function importSong(file: File): Promise<ImportedSong & { analysis: Analysis }> {
  const data = await file.arrayBuffer();
  const { mono, sampleRate } = await decodeMono(data.slice(0));
  const analysis = analyzeTrack(mono, sampleRate);
  const audioId = await saveMedia(file, 'song');
  detailCache.set(audioId, Promise.resolve(detailOf(mono, sampleRate)));
  keepDecoded(audioId, mono, sampleRate);
  return {
    audioId,
    title: titleFromFile(file.name),
    durationSec: analysis.durationSec,
    bpm: analysis.bpm,
    downbeatSec: analysis.downbeatSec,
    confidence: analysis.confidence,
    peaks: analysis.peaks,
    sections: analysis.sections,
    analysis,
  };
}

/** The beat of a song that's here already, found again. Undefined when its file isn't. */
export async function mapAgain(song: Song): Promise<Pick<Song, 'bpm' | 'downbeatSec'> | undefined> {
  const data = await songData(song);
  if (!data) return undefined;
  const { mono, sampleRate } = await decodeMono(data);
  const { bpm, downbeatSec } = analyzeTrack(mono, sampleRate);
  return { bpm, downbeatSec };
}

export async function songUrl(song: Song): Promise<string | undefined> {
  if (!song.audioId) return undefined;
  return song.source === 'demo' ? demoAudioUrl(song.audioId) : mediaUrl(song.audioId);
}

async function songData(song: Song): Promise<ArrayBuffer | undefined> {
  if (!song.audioId) return undefined;
  if (song.source === 'demo') {
    const url = demoAudioUrl(song.audioId);
    if (!url) return undefined;
    const res = await fetch(url);
    return res.ok ? res.arrayBuffer() : undefined;
  }
  return (await mediaBlob(song.audioId))?.arrayBuffer();
}

/** Decoded once per song, however many things ask. */
function songDetail(song: Song): Promise<SongDetail> {
  const key = song.audioId ?? song.id;
  let cached = detailCache.get(key);
  if (!cached) {
    cached = songData(song).then(async (data) => {
      if (!data) return { onset: new Float32Array(0), peaks: [] };
      const { mono, sampleRate } = await decodeMono(data);
      keepDecoded(key, mono, sampleRate);
      return detailOf(mono, sampleRate);
    });
    cached.catch(() => detailCache.delete(key));
    detailCache.set(key, cached);
  }
  return cached;
}

/** The song's hits over time, for lining takes up by ear. */
export function songOnsets(song: Song): Promise<Float32Array> {
  return songDetail(song).then((d) => d.onset);
}

/** The waveform close up, for picking the exact spot a take starts. */
export function songWave(song: Song): Promise<number[]> {
  return songDetail(song).then((d) => d.peaks);
}

/** The sound of a song that's here, one channel of it. */
async function monoOf(song: Song): Promise<{ mono: Float32Array; sampleRate: number } | undefined> {
  const key = song.audioId ?? song.id;
  if (decoded?.key === key) return decoded;
  const data = await songData(song);
  return data ? decodeMono(data) : undefined;
}

/** All of it, small enough to send to be listened to. Undefined when it isn't here, or it's too long. */
export async function songToSend(song: Song): Promise<Blob | undefined> {
  const have = await monoOf(song).catch(() => undefined);
  return have && smallSong(have.mono, have.sampleRate);
}

/** One part of the song on its own, as a small WAV with one channel: what gets listened to for the words. */
export async function cutPart(song: Song, from: number, to: number): Promise<Blob | undefined> {
  const have = await monoOf(song);
  if (!have) return undefined;
  return wavOf(have.mono.subarray(Math.max(0, Math.floor(from * have.sampleRate)), Math.ceil(to * have.sampleRate)), have.sampleRate);
}

/** Sound as a WAV file, 16 bits, one channel. */
export function wavOf(mono: Float32Array, sampleRate: number): Blob {
  const view = new DataView(new ArrayBuffer(44 + mono.length * 2));
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + mono.length * 2, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, mono.length * 2, true);
  for (let i = 0; i < mono.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mono[i])) * 32767, true);
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/** Waveform peaks for a song that does not carry its own (the demo beats). */
export async function songPeaks(song: Song, count = 240): Promise<number[]> {
  if (song.peaks?.length) return song.peaks;
  const data = await songData(song);
  if (!data) return [];
  const { mono } = await decodeMono(data);
  return peaks(mono, count);
}

/** A short click for the count-in, scheduled on the audio clock so it lands exactly on the beat. */
export function scheduleClick(atCtxTime: number, accent: boolean): void {
  const ac = audioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.frequency.value = accent ? 1568 : 1046;
  gain.gain.setValueAtTime(0.0001, atCtxTime);
  gain.gain.exponentialRampToValueAtTime(0.5, atCtxTime + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, atCtxTime + 0.09);
  osc.connect(gain).connect(ac.destination);
  osc.start(atCtxTime);
  osc.stop(atCtxTime + 0.12);
}

const priming = new WeakMap<HTMLMediaElement, number>();

/**
 * Call from a tap. Phones only let a song start later on its own (after a count-in, during an export)
 * if the same player was first started inside a tap. This starts it silently and stops it again.
 */
export function primeElement(el: HTMLMediaElement): void {
  const id = (priming.get(el) ?? 0) + 1;
  priming.set(el, id);
  el.muted = true;
  const settle = (started: boolean) => {
    if (priming.get(el) !== id) return;
    if (started) el.pause();
    el.muted = false;
  };
  try {
    void el.play().then(
      () => settle(true),
      () => settle(false),
    );
  } catch {
    settle(false);
  }
}

/** A player that hasn't started by now isn't going to. */
const STUCK_MS = 5000;

/** Starts a player that was primed earlier, with sound. One that gets stuck is stopped, and that's a no. */
export async function playPrimed(el: HTMLMediaElement): Promise<void> {
  priming.set(el, (priming.get(el) ?? 0) + 1);
  el.muted = false;
  let stuck: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      el.play(),
      new Promise<never>((_, no) => {
        stuck = setTimeout(() => no(new Error('The song never started.')), STUCK_MS);
      }),
    ]);
  } catch (err) {
    // It could still get going by itself later, with nobody waiting for it.
    el.pause();
    throw err;
  } finally {
    clearTimeout(stuck);
  }
}

/** The song's URL when it is already known, without waiting. Lets a tap handler prime a player right away. */
export function songUrlNow(song: Song): string | undefined {
  if (!song.audioId) return undefined;
  return song.source === 'demo' ? demoAudioUrl(song.audioId) : mediaUrlNow(song.audioId);
}

import type { PartName } from '@/engine/parts';
import type { Project, Song, SongParts } from '@/engine/types';

import { decodeMono, wavOf } from './audio.web';
import { mediaBlob } from './library';
import type { PartSound } from './parts';
import { songUnder } from './rawTake.web';

// One part of a song that was taken apart, or the beat with nobody on it: a few seconds of it, from the files on this
// device. For a player to play to, a phone call's worth of sound is plenty; what goes under a take is the real thing.

export type { PartSound };

const covers = (parts: SongParts | undefined, from: number, to: number): parts is SongParts => !!parts && from >= parts.from - 0.05 && to <= parts.to + 0.05;
const filesOf = (parts: SongParts, which: PartName): string[] => (which === 'beat' ? [parts.drums, parts.bass, parts.other] : [parts[which]]);

// ---------- For a player ----------

/** They're decoded once and let go of a minute later. */
const LETS_GO_MS = 60_000;
const open = new Map<string, Promise<PartSound | undefined>>();

function decoded(mediaId: string): Promise<PartSound | undefined> {
  const had = open.get(mediaId);
  if (had) return had;
  const sound = mediaBlob(mediaId)
    .then(async (blob) => (blob ? decodeMono(await blob.arrayBuffer()) : undefined))
    .catch(() => undefined);
  open.set(mediaId, sound);
  setTimeout(() => open.delete(mediaId), LETS_GO_MS);
  return sound;
}

/** Quieter than this next to the beat, they don't play in this bit. */
const SILENT = 0.03;
const loud = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / Math.max(1, x.length));

async function mixed(parts: SongParts, which: PartName, from: number, to: number): Promise<PartSound | undefined> {
  const sounds = await Promise.all(filesOf(parts, which).map(decoded));
  const [first] = sounds;
  if (!first || sounds.some((s) => !s || s.sampleRate !== first.sampleRate)) return undefined;
  const { sampleRate } = first;
  const mono = new Float32Array(Math.max(1, Math.round((to - from) * sampleRate)));
  const at = Math.round((from - parts.from) * sampleRate);
  for (const s of sounds) for (let i = Math.max(0, -at); i < mono.length && at + i < s!.mono.length; i++) mono[i] += s!.mono[at + i];
  return { mono, sampleRate };
}

/**
 * A few seconds of one part of the song, or of the beat. A player who's got nothing to do right there gets the beat, so
 * they still know where they are. Undefined when the song wasn't taken apart there.
 */
export async function partSound(song: Song, which: PartName, from: number, to: number): Promise<PartSound | undefined> {
  const { parts } = song;
  if (!covers(parts, from, to)) return undefined;
  const own = await mixed(parts, which, from, to);
  if (!own || which === 'beat') return own;
  const beat = await mixed(parts, 'beat', from, to);
  return beat && loud(own.mono) < loud(beat.mono) * SILENT ? beat : own;
}

/** The same, as a WAV. */
export async function cutOf(song: Song, which: PartName, from: number, to: number): Promise<Blob | undefined> {
  const sound = await partSound(song, which, from, to);
  if (!sound) return undefined;
  const most = sound.mono.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
  // One on its own can be hard to hear, and three on top of each other can go over the top.
  const level = most > 0.001 ? Math.min(8, 0.92 / most) : 1;
  return wavOf(sound.mono.map((v) => v * level), sound.sampleRate);
}

// ---------- The real thing ----------

/** What a video sounds like at. */
const RATE = 48000;

/** Both channels, the way a studio would want it. */
function wavFile(sound: AudioBuffer): Blob {
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c));
  const each = sides.length;
  const bytes = sound.length * each * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, each, true);
  view.setUint32(24, sound.sampleRate, true);
  view.setUint32(28, sound.sampleRate * each * 2, true);
  view.setUint16(32, each * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0; i < sound.length; i++) for (let c = 0; c < each; c++) view.setInt16(44 + (i * each + c) * 2, Math.max(-1, Math.min(1, sides[c][i])) * 32767, true);
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/** That stretch of the song just the way it is: it comes apart better the more there is of it. */
export async function toTakeApart(p: Pick<Project, 'song'>, from: number, to: number): Promise<Blob | undefined> {
  const sound = await songUnder(p, { start: from, mediaOffsetSec: 0 }, to - from).catch(() => undefined);
  return sound && wavFile(sound);
}

/**
 * The beat with nobody on it, to go under a piece of a take. Undefined when the song wasn't taken apart there. With
 * `any`, some of it's enough: a take that starts before the part does is quiet until it comes in.
 */
export async function beatUnder(song: Song, start: number, seconds: number, { any }: { any?: boolean } = {}): Promise<AudioBuffer | undefined> {
  const { parts } = song;
  if (!parts || (any ? start > parts.to - 1 || start + seconds < parts.from + 1 : !covers(parts, start, Math.min(start + seconds, parts.to)))) return undefined;
  const long = Math.max(1, Math.ceil(seconds * RATE));
  const mix = [new Float32Array(long), new Float32Array(long)];
  const at = Math.round((start - parts.from) * RATE);
  // One after the other: three minutes of three of them at once is more than a phone has room for.
  for (const id of filesOf(parts, 'beat')) {
    const blob = await mediaBlob(id);
    if (!blob) return undefined;
    const sound = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    mix.forEach((side, c) => {
      const from = sound.getChannelData(Math.min(c, sound.numberOfChannels - 1));
      for (let i = Math.max(0, -at); i < long && at + i < from.length; i++) side[i] += from[at + i];
    });
  }
  const most = mix.reduce((n, side) => side.reduce((m, v) => Math.max(m, Math.abs(v)), n), 0);
  if (most > 0.98) for (const side of mix) for (let i = 0; i < long; i++) side[i] *= 0.98 / most;
  const buffer = new AudioBuffer({ length: long, numberOfChannels: 2, sampleRate: RATE });
  mix.forEach((side, c) => buffer.copyToChannel(side, c));
  return buffer;
}

/** The same, as a file to keep. */
export async function beatWav(song: Song, from: number, to: number): Promise<Blob | undefined> {
  const sound = await beatUnder(song, from, to - from);
  return sound && wavFile(sound);
}

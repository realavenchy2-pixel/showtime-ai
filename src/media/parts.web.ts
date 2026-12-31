import type { PartName } from '@/engine/parts';
import type { Project, Song, SongParts } from '@/engine/types';

import { decodeMono, wavOf } from './audio.web';
import { mediaBlob } from './library';
import type { PartSound } from './parts';
import { songUnder } from './rawTake.web';

// One part of a song that was taken apart, or the beat with nobody on it: a few seconds of it, from the files on this
// device. They're decoded once and let go of a minute later.

export type { PartSound };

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

const filesOf = (parts: SongParts, which: PartName): string[] => (which === 'beat' ? [parts.drums, parts.bass, parts.other] : [parts[which]]);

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
  if (!parts || from < parts.from - 0.05 || to > parts.to + 0.05) return undefined;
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
  // Three parts on top of each other can go over the top, and one on its own can be hard to hear.
  const level = most > 0.001 ? Math.min(8, 0.92 / most) : 1;
  return wavOf(level === 1 ? sound.mono : sound.mono.map((v) => v * level), sound.sampleRate);
}

/** That stretch of the song the way it is, both channels and every hi-hat, as a WAV: it comes apart better the more there is of it. */
export async function toTakeApart(p: Pick<Project, 'song'>, from: number, to: number): Promise<Blob | undefined> {
  const sound = await songUnder(p, { start: from, mediaOffsetSec: 0 }, to - from).catch(() => undefined);
  if (!sound) return undefined;
  const sides = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c));
  const each = sides.length;
  const view = new DataView(new ArrayBuffer(44 + sound.length * each * 2));
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + sound.length * each * 2, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, each, true);
  view.setUint32(24, sound.sampleRate, true);
  view.setUint32(28, sound.sampleRate * each * 2, true);
  view.setUint16(32, each * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, sound.length * each * 2, true);
  for (let i = 0, at = 44; i < sound.length; i++) for (const side of sides) view.setInt16((at += 2) - 2, Math.max(-1, Math.min(1, side[i])) * 32767, true);
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/** What a video sounds like at. */
const RATE = 48000;

/** The beat with nobody on it, to go under a piece of a take. Undefined when the song wasn't taken apart there. */
export async function beatUnder(song: Song, start: number, seconds: number): Promise<AudioBuffer | undefined> {
  const sound = await partSound(song, 'beat', start, Math.min(start + seconds, song.parts?.to ?? 0));
  if (!sound) return undefined;
  const ac = new OfflineAudioContext(2, Math.max(1, Math.ceil(seconds * RATE)), RATE);
  const buffer = ac.createBuffer(1, sound.mono.length, sound.sampleRate);
  buffer.getChannelData(0).set(sound.mono);
  const from = ac.createBufferSource();
  from.buffer = buffer;
  from.connect(ac.destination);
  from.start();
  return ac.startRendering();
}

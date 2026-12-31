import { friendFilms, moveLine, onFollowStand, standFollows } from './crew';
import { formatTime } from './director';
import { presetOf } from './formats';
import { scenesOf } from './production';
import type { Bit, CutSegment, Project, SetGuide, Song, Take } from './types';

// A setup that's shot in a few bits: the phone never moves, and the artist does the same part of the song a few times
// over, doing something else every time. They're all on the song, so the cut can go to any of them at any moment. It
// opens on the first one and lets it run, and it gets faster from there. One bit is a video already: every one after it
// only makes it cut harder, so they can stop whenever they want.

/** The bits of the setup they picked, in the order they're shot. */
export const bitsOf = (p: Pick<Project, 'format'>): Bit[] => presetOf(p)?.bits ?? [];

/** What's been kept of this bit. */
const keptOf = (p: Project, id: string): Take | undefined => p.takes.find((t) => t.bit === id && t.kept);

/** The bit that's up: the one they went back for, or the first one nothing's been kept of. Undefined when they're all in, or it isn't shot that way. */
export function bitUp(p: Project): Bit | undefined {
  const bits = bitsOf(p);
  return bits.find((b) => b.id === p.bitNow) ?? bits.find((b) => !keptOf(p, b.id));
}

/** How far they are: the bit that's up, counted from 1, out of how many, and how many are in. */
export function bitCount(p: Project): { n: number; of: number; done: number } | undefined {
  const bits = bitsOf(p);
  if (!bits.length) return undefined;
  const up = bitUp(p);
  return { n: up ? bits.indexOf(up) + 1 : bits.length, of: bits.length, done: bits.filter((b) => keptOf(p, b.id)).length };
}

/** This take is the one for its bit. The next bit's up. */
export function keepBit(p: Project, takeId?: string): Project {
  const take = p.takes.find((t) => t.id === takeId) ?? p.takes.filter((t) => t.bit === bitUp(p)?.id).at(-1);
  if (!take?.bit || p.shootLocked) return p;
  const { bitNow: _, ...rest } = p;
  return { ...rest, takes: p.takes.map((t) => (t.bit !== take.bit || !!t.kept === (t.id === take.id) ? t : { ...t, kept: t.id === take.id || undefined })) };
}

/** Back to a bit, to shoot it again. */
export function pickBit(p: Project, id: string): Project {
  if (p.shootLocked || p.bitNow === id || !bitsOf(p).some((b) => b.id === id)) return p;
  return { ...p, bitNow: id };
}

/** The take that carries each bit: the one they kept, or the last one of it. */
export function bitTakes(p: Project): Map<string, Take> {
  const out = new Map<string, Take>();
  for (const b of bitsOf(p)) {
    const mine = p.takes.filter((t) => t.bit === b.id);
    const best = mine.find((t) => t.kept) ?? mine.at(-1);
    if (best) out.set(b.id, best);
  }
  return out;
}

/** Whether the cut goes between bits. With one, it's one take like any other. */
export const cutsBits = (p: Pick<Project, 'cut' | 'takes'>): boolean => new Set(p.cut.segments.map((s) => p.takes.find((t) => t.id === s.takeId)?.bit).filter(Boolean)).size > 1;

/** What the director says before the bit that's up. */
export function bitCall(p: Project): string | undefined {
  const up = bitUp(p);
  return up && `${up.title}. ${up.say}`;
}

/** Said when one's kept and there's another to shoot. */
export function nextBitLine(p: Project): string {
  const count = bitCount(p);
  const up = bitUp(p);
  if (!count || !up) return '';
  return `Got it. ${count.of - count.done === 1 ? 'Last one' : 'Next one'}, same part of the song, phone stays right there. ${up.title}: ${up.say}`;
}

/** The set guide for a scene as it is right now: with the bit that's up on it, or for the stand that turns with them. */
export function guideNow(p: Project, scene: number): SetGuide | undefined {
  const guide = p.guides?.[scene];
  if (!guide) return undefined;
  const bit = bitUp(p) ?? bitsOf(p).at(-1);
  // Shot in bits, the phone never moves, whatever it's on.
  if (bit) return { ...guide, bit };
  if (!standFollows(p)) return guide;
  const part = scenesOf(p)[scene]?.section;
  return onFollowStand(guide, part ? part.end - part.start : 0);
}

/** What stays up while it rolls: the move, for whoever makes it. */
export function cueNow(p: Project, scene: number): string | undefined {
  const guide = guideNow(p, scene);
  return guide && (friendFilms(p) ? moveLine(guide) : guide.walk?.cue);
}

// ---------- The cut ----------

/** This many seconds of video is one time through the way it's cut. */
const ROUND_SEC = 15;
/** Cuts land on beats, or on halves of them when a beat's this long. */
const LONG_BEAT_SEC = 0.55;
/** Nobody can see what's in a shorter piece than this. */
const LEAST_SEC = 0.33;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The closest place to cut on this song. */
function onGrid(song: Song, t: number): number {
  let step = 60 / song.bpm;
  while (step > LONG_BEAT_SEC) step /= 2;
  return song.downbeatSec + Math.round((t - song.downbeatSec) / step) * step;
}

/**
 * The cut between bits: the way the setup says it goes, stretched over this part and laid on the beat. A bit that wasn't
 * shot is stood in for by the one that's been off the screen longest. Undefined with fewer than two of them.
 */
export function bitCut(p: Project, range: { start: number; end: number }, uid: (prefix: string) => string): CutSegment[] | undefined {
  const { song } = p;
  const ways = presetOf(p)?.cut;
  const takes = bitTakes(p);
  if (!song || !ways?.length || takes.size < 2) return undefined;
  const rounds = Math.max(1, Math.round((range.end - range.start) / ROUND_SEC));
  const bar = 240 / song.bpm;
  const seen = new Map<string, number>();
  const out: CutSegment[] = [];
  let from = range.start;
  for (let r = 0; r < rounds; r++) {
    const way = ways[r % ways.length];
    // Every time through ends where a bar does.
    const over = r === rounds - 1 ? range.end : song.downbeatSec + Math.round((range.start + ((range.end - range.start) * (r + 1)) / rounds - song.downbeatSec) / bar) * bar;
    const all = way.reduce((n, [, share]) => n + share, 0);
    let gone = 0;
    let t = from;
    way.forEach(([want, share], i) => {
      gone += share;
      const last = i === way.length - 1;
      const to = last ? over : Math.min(over, onGrid(song, from + ((over - from) * gone) / all));
      if (!last && (to - t < LEAST_SEC || over - to < LEAST_SEC)) return;
      const covers = (id: string) => {
        const take = takes.get(id);
        return !!take && take.start <= t + 0.05 && take.end >= to - 0.05;
      };
      const was = p.takes.find((x) => x.id === out[out.length - 1]?.takeId)?.bit;
      const others = [...takes.keys()].filter((id) => covers(id) && id !== was).sort((a, b) => (seen.get(a) ?? -1) - (seen.get(b) ?? -1));
      const bit = covers(want) ? want : (others[0] ?? [...takes.keys()].find(covers));
      const takeId = bit ? takes.get(bit)!.id : '';
      if (bit) seen.set(bit, out.length);
      const before = out[out.length - 1];
      if (before && before.takeId === takeId) before.end = round3(to);
      else out.push({ id: uid('seg'), sectionId: (song.sections.find((s) => t >= s.start - 0.01 && t < s.end - 0.01) ?? song.sections[0]).id, start: round3(t), end: round3(to), takeId });
      t = to;
    });
    from = over;
  }
  return out;
}

/** The part they're shooting, for a line on the screen: "0:10 to 0:25". */
export const partLine = (range: { start: number; end: number }): string => `${formatTime(range.start)} to ${formatTime(range.end)}`;

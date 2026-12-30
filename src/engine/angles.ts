import { barSec } from './samples';
import type { FaceSeen, Project, Song, Take } from './types';

// One take, cut like there were three cameras on it. A long stretch of the same take is split on the bar into
// the whole frame, a closer one and a close-up, the way an editor punches in on a single performance so it
// never sits still. Nothing is made up: every angle is part of what they shot.

/** Part of the frame: how far in, and what it's centered on (0 to 1, from the left and the top). */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

/** Where a face is until the director has seen the take: people stand in the middle, with their head up top. */
export const FACE = { x: 0.5, y: 0.34 };

/** A close-up holds their face a little over the middle, with their chain and their hands under it. */
const UNDER = 0.06;
/** How far outside an angle a face still says where they were in it: people don't jump. */
const NEAR_SEC = 1.2;

const middle = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Where they mostly were between two moments of the footage. */
function between(faces: FaceSeen[], from: number, to: number): { x: number; y: number } | undefined {
  let seen = faces.filter((f) => f.t >= from - 0.15 && f.t <= to + 0.15);
  if (!seen.length) {
    const away = (f: FaceSeen) => Math.max(from - f.t, f.t - to);
    const near = faces.filter((f) => away(f) <= NEAR_SEC).sort((a, b) => away(a) - away(b));
    seen = near.slice(0, 2);
  }
  // Halfway between how far they went each way keeps both ends of a sway in it, more than where they were the longest.
  const edge = (k: 'x' | 'y') => (Math.min(...seen.map((f) => f[k])) + Math.max(...seen.map((f) => f[k]))) / 2;
  return seen.length ? { x: (edge('x') + middle(seen.map((f) => f.x))) / 2, y: middle(seen.map((f) => f.y)) } : undefined;
}

/**
 * What a closer angle on this take is centered on, between two moments of its file: where their face really is right
 * then, where the director saw it, or where people usually stand.
 */
export function faceIn(take: Pick<Take, 'faces' | 'review'> | undefined, from: number, to: number): { x: number; y: number } {
  const seen = take?.faces?.length ? (between(take.faces, from, to) ?? between(take.faces, -Infinity, Infinity)) : undefined;
  return seen ? { x: seen.x, y: Math.min(0.9, seen.y + UNDER) } : (take?.review?.face ?? FACE);
}

/** Their place in the whole take, for a frame that's only as wide as they are. Undefined when nobody's looked. */
export function faceOver(take: Pick<Take, 'faces' | 'review'> | undefined): { x: number; y: number } | undefined {
  return take?.faces?.length || take?.review?.face ? faceIn(take, -Infinity, Infinity) : undefined;
}

/** How the angles go round: how many beats of the pattern each one holds, and how close it is. It opens on the whole frame. */
const ROUND: { holds: number; zoom: number }[] = [
  { holds: 2, zoom: 1 },
  { holds: 1, zoom: 1.26 },
  { holds: 1, zoom: 1 },
  { holds: 2, zoom: 1.48 },
  { holds: 1, zoom: 1.26 },
  { holds: 1, zoom: 1 },
];
/** An angle shorter than this is a flicker. */
const SHORTEST_SEC = 1.5;

export interface Angle {
  start: number;
  end: number;
  crop?: Crop;
}

/** What one step of the pattern lasts: a bar, or two when the song's so fast that a bar is a flicker. */
function stepSec(song: Song): number {
  const bar = barSec(song.bpm);
  return bar < SHORTEST_SEC ? bar * 2 : bar;
}

/**
 * The angles over one unbroken stretch of a take, cut on the downbeats. Short ones stay whole. It ends on the
 * whole frame, so the video closes on all of them. `faceAt`: where they are between two moments of the song.
 */
export function anglesOver(song: Song, start: number, end: number, faceAt: (from: number, to: number) => { x: number; y: number } = () => FACE): Angle[] {
  const step = stepSec(song);
  if (end - start < step * 2.5) return [{ start, end }];
  const cuts = [start];
  let at = start;
  for (let i = 0; at < end - 0.01; i++) {
    const want = at + ROUND[i % ROUND.length].holds * step;
    // The nearest downbeat to where it should end, never closer than most of a step.
    let k = Math.round((want - song.downbeatSec) / step);
    while (song.downbeatSec + k * step < at + step * 0.7) k += 1;
    const next = song.downbeatSec + k * step;
    at = end - next < step * 0.7 ? end : next;
    cuts.push(at);
  }
  const n = cuts.length - 1;
  const zooms = Array.from({ length: n }, (_, i) => ROUND[i % ROUND.length].zoom);
  if (n > 1 && zooms[n - 1] !== 1) {
    zooms[n - 1] = 1;
    if (zooms[n - 2] === 1 && n > 2) zooms[n - 2] = ROUND[1].zoom;
  }
  return zooms.map((zoom, i) => ({ start: cuts[i], end: cuts[i + 1], ...(zoom > 1 ? { crop: { zoom, ...faceAt(cuts[i], cuts[i + 1]) } } : {}) }));
}

/** Where their face was in a take, found on this device. Nobody in it is an answer too. */
export function setFaces(p: Project, takeId: string, faces: FaceSeen[]): Project {
  if (!p.takes.some((t) => t.id === takeId)) return p;
  return { ...p, takes: p.takes.map((t) => (t.id === takeId ? { ...t, faces } : t)) };
}

/** Whether a video's single takes get cut into angles. A live performance is one long look at them on purpose. */
export function cutsAngles(p: Pick<Project, 'fx' | 'format'>): boolean {
  return !!p.fx.angles && p.format?.mode !== 'live';
}

export function setAngles(p: Project, on: boolean): Project {
  if (p.final.locked || p.job || !!p.fx.angles === on) return p;
  return { ...p, fx: { ...p.fx, angles: on } };
}

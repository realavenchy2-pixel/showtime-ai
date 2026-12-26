import { barSec } from './samples';
import type { Project, Song } from './types';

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
 * whole frame, so the video closes on all of them.
 */
export function anglesOver(song: Song, start: number, end: number, face: { x: number; y: number } = FACE): Angle[] {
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
  return zooms.map((zoom, i) => ({ start: cuts[i], end: cuts[i + 1], ...(zoom > 1 ? { crop: { zoom, ...face } } : {}) }));
}

/** Whether a video's single takes get cut into angles. A live performance is one long look at them on purpose. */
export function cutsAngles(p: Pick<Project, 'fx' | 'format'>): boolean {
  return !!p.fx.angles && p.format?.mode !== 'live';
}

export function setAngles(p: Project, on: boolean): Project {
  if (p.final.locked || p.job || !!p.fx.angles === on) return p;
  return { ...p, fx: { ...p.fx, angles: on } };
}

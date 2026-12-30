import type { FxPackId, FxPlan, Project } from './types';

// The stage light: the room behind them goes dark, they stay lit, and a colored light hits the wall behind them on the
// beat. It turns a bedroom into a set. Which color, and how hard it's hitting at every moment of the song, is worked out
// here, so the preview and the file are the same; who's in front and what's the room is `media/cutNet.ts`.

/** A colored light: red, green and blue, 0 to 1. */
export type Wash = readonly [number, number, number];

const RED: Wash = [1, 0.07, 0.12];
const BLUE: Wash = [0.1, 0.3, 1];
const VIOLET: Wash = [0.6, 0.12, 1];
const AMBER: Wash = [1, 0.42, 0.1];
const WHITE: Wash = [0.72, 0.8, 1];

export interface Spotlight {
  /** What's behind them most of the time. */
  main: Wash;
  /** What it cuts to when the camera's right in their face. */
  close: Wash;
}

const LIGHTS: Record<FxPackId, Spotlight> = {
  drill: { main: RED, close: BLUE },
  trapHype: { main: VIOLET, close: RED },
  melodic: { main: BLUE, close: VIOLET },
  boomBap: { main: AMBER, close: WHITE },
  dark: { main: WHITE, close: RED },
  copied: { main: VIOLET, close: BLUE },
};

/** The light on this video, when there is one. */
export function spotlight(fx: Pick<FxPlan, 'spotlight' | 'pack'>): Spotlight | undefined {
  return fx.spotlight ? LIGHTS[fx.pack ?? 'trapHype'] : undefined;
}

/** Turns the light on or off, while the edit's open. */
export function setSpotlight(p: Project, on: boolean): Project {
  if (p.final.locked || p.job || !!p.fx.spotlight === on) return p;
  return { ...p, fx: { ...p.fx, spotlight: on } };
}

/** How hard each beat of a bar hits. A song that counts double has its snare on the three. */
const FAST = [1, 0.3, 0.78, 0.3];
const SLOW = [0.9, 1, 0.7, 1];
/** Beats it takes to mostly go out. */
const GONE = 0.42;

/**
 * How hard the light's hitting at this moment of the song, 0 to 1. It's all there on the beat and going out before the
 * next one. The big ones are never more than three a second, whatever the song, so it's nothing like a strobe.
 */
export function lightHit(song: { bpm: number; downbeatSec: number }, t: number): number {
  const at = ((t - song.downbeatSec) * song.bpm) / 60;
  const now = Math.floor(at + 1e-6);
  const hard = song.bpm >= 120 ? FAST : SLOW;
  let most = 0;
  for (let b = now; b > now - 4; b--) most = Math.max(most, hard[((b % 4) + 4) % 4] * Math.exp(-(at - b) / GONE));
  return Math.min(1, most);
}

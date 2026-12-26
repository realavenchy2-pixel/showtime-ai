import { barSec } from './samples';
import { readScene, scenesOf } from './production';
import type { Project, RollCall } from './types';

// "How we shot it": the director calling a take, then that same moment in the finished video, cut on the
// bar. The call half is the few seconds before the camera rolled, kept on the device with the video
// (call.web.ts). What goes into the clip is worked out here; behind.web.ts makes it.

/** How long the finished half runs, about. It ends on a bar. */
const SHOT_SEC = 8;
const SHORTEST_SEC = 3;
/** Calls kept with one video. */
const KEEP = 6;

/** Keeps this scene's call instead of the one from its last take. */
export function keepRollCall(p: Project, call: RollCall): Project {
  const others = (p.rollCalls ?? []).filter((c) => c.scene !== call.scene);
  return { ...p, rollCalls: [...others, call].slice(-KEEP) };
}

/** Files that were kept before and aren't anymore. */
export function droppedCalls(before: Project | undefined, after: Project | undefined): string[] {
  const kept = new Set((after?.rollCalls ?? []).map((c) => c.mediaId));
  return (before?.rollCalls ?? []).map((c) => c.mediaId).filter((id) => !kept.has(id));
}

export interface BehindPlan {
  call: RollCall;
  /** The part of the finished video that follows, in song time. */
  start: number;
  end: number;
}

/** The loudest whole number of bars in a stretch of the song, or its first ones when the waveform isn't there. */
function bestBars(p: Project, from: number, to: number): { start: number; end: number } {
  const song = p.song!;
  const bar = barSec(song.bpm);
  const room = to - from;
  if (room <= bar * 2) return { start: from, end: to };
  const length = Math.min(Math.max(2, Math.round(SHOT_SEC / bar)), Math.floor(room / bar + 0.02)) * bar;
  const peaks = song.peaks ?? [];
  const per = song.durationSec / Math.max(1, peaks.length);
  const loud = (start: number) => {
    const part = peaks.slice(Math.floor(start / per), Math.ceil((start + length) / per));
    return part.length ? part.reduce((sum, x) => sum + x, 0) / part.length : 0;
  };
  let best: { start: number; loud: number } | undefined;
  for (let k = Math.ceil((from - song.downbeatSec) / bar - 0.02); ; k++) {
    const start = song.downbeatSec + k * bar;
    if (start + length > to + 0.05) break;
    const l = loud(start);
    if (!best || l > best.loud + 1e-6) best = { start: Math.max(from, start), loud: l };
  }
  // The downbeat falls so late that no whole bars fit: from the top of the scene, then.
  const start = best?.start ?? from;
  return { start, end: Math.min(to, start + length) };
}

/**
 * What the clip is made of: the call for the scene that hits hardest, of the ones that were called and made
 * it into the video. None without a call, or a finished video to show.
 */
export function behindPlan(p: Project): BehindPlan | undefined {
  if (!p.song || !p.versions?.length) return undefined;
  const range = p.range ?? { start: 0, end: p.song.durationSec };
  const scenes = scenesOf(p);
  const cut = new Set(p.cut.segments.map((s) => s.takeId));
  const called = (p.rollCalls ?? [])
    .map((call) => ({ call, scene: scenes[call.scene] }))
    .filter(({ call, scene }) => scene && p.takes.some((t) => t.scene === call.scene && cut.has(t.id)))
    .map(({ call, scene }) => ({ call, start: Math.max(range.start, scene.section.start), end: Math.min(range.end, scene.section.end), energy: readScene(p, scene).energy ?? 0 }))
    .filter((x) => x.end - x.start >= SHORTEST_SEC)
    .sort((a, b) => b.energy - a.energy || b.call.at - a.call.at);
  const pick = called[0];
  return pick && { call: pick.call, ...bestBars(p, pick.start, pick.end) };
}

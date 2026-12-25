import { latestVideoStart, videoRange } from './actions';
import { formatTime } from './director';
import { scenesOf, smartSnippetStart } from './production';
import { barSec } from './samples';
import type { Project, Song } from './types';

// The part of the song one take covers. It opens on what the take is for (its scene, or the whole
// video) and the artist can take it anywhere: slide the song, drag either end, or tap a preset. The
// very first take also decides where the video starts, so sliding it moves the whole video.

export interface Part {
  start: number;
  end: number;
}

/** The shortest take worth recording. */
export const MIN_TAKE_SEC = 4;

const round = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, n));

/** Snaps a moment to the nearest beat, so a take starts where the music does. The top of the song stays the top. */
export function onBeat(song: Song, t: number): number {
  if (t < 0.15) return 0;
  const beat = 60 / song.bpm;
  return round(clamp(song.downbeatSec + Math.round((t - song.downbeatSec) / beat) * beat, 0, song.durationSec));
}

/** True when the next take decides where the whole video starts: nothing is shot yet and it opens the video. */
export function startsVideo(p: Project, sceneIndex?: number): boolean {
  return !!p.song && p.takes.length === 0 && !p.shootLocked && !p.versions?.length && (sceneIndex ?? 0) === 0;
}

/** What the take is for: its scene, or the whole video when it isn't shot scene by scene. */
export function homePart(p: Project, sceneIndex?: number): Part {
  const scene = sceneIndex === undefined ? undefined : scenesOf(p)[sceneIndex];
  return scene ? { start: scene.section.start, end: scene.section.end } : videoRange(p);
}

/** Where a start may go: anywhere that leaves a take, or for the first one, a whole video. */
export function latestStart(p: Project, sceneIndex?: number): number {
  const dur = p.song?.durationSec ?? 0;
  return startsVideo(p, sceneIndex) ? latestVideoStart(p) : Math.max(0, dur - MIN_TAKE_SEC);
}

/** The start as it will be used: on a beat and inside the song. */
export function settleStart(p: Project, sceneIndex: number | undefined, t: number): number {
  if (!p.song) return 0;
  return round(clamp(onBeat(p.song, t), 0, latestStart(p, sceneIndex)));
}

/**
 * Where the take stops. An end the artist set stays as long as it leaves a take; otherwise it runs to
 * the end of what it's for, so an early start is a run-up, and a start past that keeps the usual length.
 */
export function endFor(p: Project, sceneIndex: number | undefined, start: number, wanted?: number): number {
  const dur = p.song?.durationSec ?? 0;
  const home = homePart(p, sceneIndex);
  if (wanted !== undefined && wanted >= start + MIN_TAKE_SEC - 0.01) return round(Math.min(dur, wanted));
  const end = start <= home.end - MIN_TAKE_SEC ? home.end : start + (home.end - home.start);
  return round(clamp(end, Math.min(dur, start + MIN_TAKE_SEC), dur));
}

/** The end bar, dragged: on a beat, after the start, inside the song. */
export function settleEnd(p: Project, start: number, t: number): number {
  const dur = p.song?.durationSec ?? 0;
  if (!p.song) return 0;
  const at = t >= dur - 0.15 ? dur : onBeat(p.song, t);
  return round(clamp(at, Math.min(dur, start + MIN_TAKE_SEC), dur));
}

export interface StartPreset {
  id: 'plan' | 'early' | 'loud' | 'song';
  label: string;
  /** Song time it starts at. */
  at: number;
}

/**
 * One-tap starts. Each says exactly where it goes, and it's only a starting point: the song still
 * slides from there. `opened`: where the plan had the video when the recorder opened.
 */
export function startPresets(p: Project, sceneIndex?: number, opened?: number): StartPreset[] {
  const song = p.song;
  if (!song) return [];
  const home = homePart(p, sceneIndex);
  const first = startsVideo(p, sceneIndex);
  const all: StartPreset[] = [];
  if (first) {
    all.push({ id: 'plan', label: p.quickStart ? "Director's pick" : 'The plan', at: opened ?? home.start });
    const range = videoRange(p);
    if ((song.peaks?.length ?? 0) >= 4) all.push({ id: 'loud', label: 'Loudest part', at: smartSnippetStart(song, range.end - range.start) });
  } else {
    all.push({ id: 'plan', label: sceneIndex === undefined ? 'Top of the video' : `Top of scene ${sceneIndex + 1}`, at: home.start });
    all.push({ id: 'early', label: '2 bars early', at: home.start - 2 * barSec(song.bpm) });
  }
  all.push({ id: 'song', label: 'Top of the song', at: 0 });
  const out: StartPreset[] = [];
  for (const x of all) {
    if (x.id === 'early' && x.at < 0) continue;
    // The top of the song is the real 0:00, never snapped somewhere else.
    const at = x.id === 'song' ? 0 : x.id === 'plan' ? round(x.at) : settleStart(p, sceneIndex, x.at);
    if (!out.some((o) => Math.abs(o.at - at) < 0.3)) out.push({ ...x, at });
  }
  return out;
}

/** What the take covers, when that isn't simply its scene: said before recording, not after. */
export function partNote(p: Project, sceneIndex: number | undefined, part: Part): string | undefined {
  if (startsVideo(p, sceneIndex)) return undefined;
  const scenes = scenesOf(p);
  const scene = sceneIndex === undefined ? undefined : scenes[sceneIndex];
  const home = homePart(p, sceneIndex);
  const name = scene ? `scene ${scene.index + 1}` : 'the video';
  const from = Math.max(home.start, part.start);
  const to = Math.min(home.end, part.end);
  if (to - from < 0.5) return `This take misses ${name}, which runs ${formatTime(home.start)} to ${formatTime(home.end)}.`;
  // A scene this take runs all the way through is covered too.
  const also = scene ? scenes.filter((s) => s.index !== scene.index && part.start <= s.section.start + 0.3 && part.end >= s.section.end - 0.3).map((s) => s.index + 1) : [];
  if (from - home.start > 1 || home.end - to > 1) return `Covers ${formatTime(from)} to ${formatTime(to)} of ${name}. B-roll carries the rest.`;
  if (also.length) return `Runs through ${also.length === 1 ? `scene ${also[0]}` : `scenes ${also.join(' and ')}`} too.`;
  return undefined;
}

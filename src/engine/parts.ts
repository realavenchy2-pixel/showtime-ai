import { videoRange } from './actions';
import { modeOf } from './formats';
import type { BandPlayer, Project, Song, SongParts } from './types';

// The song taken apart, for a band to play. A drummer who hears the whole song plays a bit of everything, and anybody
// who hears a voice starts singing along. So every player gets only their own part of it, and what goes along with a take
// that's getting a band put behind it is the beat with nobody on it.

/** One part of the song, or all of it but the voice. */
export type PartName = 'drums' | 'bass' | 'other' | 'beat';

/** Kept on both sides of the video, for a close-up that starts a little before it. */
const AROUND_SEC = 2;

/** What a player hears: their own, when the song comes apart that far. */
const HEARS: Record<BandPlayer, PartName> = { drums: 'drums', percussion: 'drums', bass: 'bass', keys: 'other', guitar: 'other', strings: 'other', horns: 'other', dj: 'beat' };
export const hears = (player: BandPlayer): PartName => HEARS[player];

/** The stretch of the song that has to come apart for this video, and for a take that runs past it. */
export function partsOver(p: Project, take?: { start: number; end: number }): { from: number; to: number } | undefined {
  if (!p.song) return undefined;
  const range = videoRange(p);
  const [start, end] = [Math.min(range.start, take?.start ?? range.start), Math.max(range.end, take?.end ?? range.end)];
  return { from: Math.max(0, Math.floor((start - AROUND_SEC) * 10) / 10), to: Math.min(p.song.durationSec, Math.ceil((end + AROUND_SEC) * 10) / 10) };
}

/** Whether that's been done, and it still covers the video. */
export function hasParts(song: Song | undefined, over: { from: number; to: number } | undefined): song is Song & { parts: SongParts } {
  return !!song?.parts && !!over && song.parts.from <= over.from + 0.05 && song.parts.to >= over.to - 0.05;
}

/** A band plays it, so it's worth taking apart. */
export const wantsParts = (p: Project): boolean => modeOf(p) === 'band' && !!p.song?.audioId && !hasParts(p.song, partsOver(p));

export function setParts(p: Project, parts: SongParts): Project {
  return p.song ? { ...p, song: { ...p.song, parts } } : p;
}

/** The same song, taken apart already for another video of it. */
export function partsElsewhere(p: Project, projects: Project[], over = partsOver(p)): SongParts | undefined {
  return projects.find((x) => x.id !== p.id && !!x.song?.audioId && x.song.audioId === p.song?.audioId && hasParts(x.song, over))?.song?.parts;
}

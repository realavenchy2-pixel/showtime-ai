import { BAND, bandOf, closeUpsOn, player } from './band';
import { presetOf } from './formats';
import { BROLL_MODEL } from './samples';
import type { BandPlayer, BrollIdea, Project, Song } from './types';

// What a filmed band session cuts to: hands on the instruments, a bar at a time, in the same room.

/** Whose hands a cutaway is of, when it's one of the band's. */
export const handsOf = (idea: Pick<BrollIdea, 'id'>): BandPlayer | undefined => BAND.find((x) => new RegExp(`^band-${x.id}(-\\d+)?$`).test(idea.id))?.id;

/** "The drummer". */
export function bandCutTitle(idea: Pick<BrollIdea, 'id'>): string | undefined {
  const who = handsOf(idea);
  return who && `The ${player(who).name.toLowerCase().replace('dj', 'DJ')}`;
}

/** Kept on both sides of what's on screen, so a close-up can be slid onto the beat after it's made. */
const ROOM_SEC = 0.6;
/** The shortest one there is to make. */
const LEAST_SEC = 3;

/**
 * The stretch of the song a close-up of the band is played to, in whole seconds, and where the beat falls in it:
 * `one` is the first of the bar.
 */
export function playedOver(song: Song, idea: Pick<BrollIdea, 'at' | 'durationSec'>): { from: number; seconds: number; beats: { t: number; one: boolean }[] } {
  const seconds = Math.max(LEAST_SEC, Math.ceil(idea.durationSec + 2 * ROOM_SEC - 0.01));
  const at = idea.at ?? 0;
  const from = Math.max(0, Math.min(song.durationSec - seconds, at - (seconds - idea.durationSec) / 2));
  const beat = 60 / song.bpm;
  const beats: { t: number; one: boolean }[] = [];
  for (let k = Math.ceil((from - song.downbeatSec) / beat - 1e-6); ; k++) {
    const t = song.downbeatSec + k * beat - from;
    if (t >= seconds) break;
    beats.push({ t: Math.round(Math.max(0, t) * 100) / 100, one: ((k % 4) + 4) % 4 === 0 });
  }
  return { from: Math.round(from * 1000) / 1000, seconds, beats };
}

/** Where in its own file a close-up starts, once it's known what moment of the song that file begins on. */
export const startsIn = (idea: Pick<BrollIdea, 'at' | 'durationSec'>, begins: number, seconds: number): number => Math.round(Math.max(0, Math.min(seconds - idea.durationSec, (idea.at ?? 0) - begins)) * 1000) / 1000;

/** At most this many players get one. */
const MOST = 4;

export function bandCutaways(p: Project): BrollIdea[] {
  const room = presetOf(p)?.room;
  const on = closeUpsOn(p);
  return bandOf(p)
    .slice(0, MOST)
    .map((id) => ({
      id: `band-${id}`,
      lyric: `Your band: ${player(id).name.toLowerCase().replace('dj', 'DJ')}`,
      shot: `${player(id).hands}${room ? `, ${room}` : ''}. Hands and instrument only, no faces. Shallow focus, handheld, in time with the beat`,
      durationSec: 3,
      bars: 1,
      status: 'idea' as const,
      keep: on,
      model: BROLL_MODEL,
    }));
}

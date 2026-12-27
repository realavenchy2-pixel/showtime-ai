import { BAND, bandOf, closeUpsOn, player } from './band';
import { presetOf } from './formats';
import { BROLL_MODEL } from './samples';
import type { BrollIdea, Project } from './types';

// What a filmed band session cuts to: hands on the instruments, a bar at a time, in the same room.

/** Whose hands a cutaway is of, when it's one of the band's: "The drummer". */
export function bandCutTitle(idea: Pick<BrollIdea, 'id'>): string | undefined {
  const who = BAND.find((x) => idea.id === `band-${x.id}`);
  return who && `The ${who.name.toLowerCase().replace('dj', 'DJ')}`;
}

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

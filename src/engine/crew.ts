import { feet, heightWord } from './shots';
import type { CameraMove, Project, SetGuide } from './types';

// Who's on set: the artist alone with the phone on a stand, or a friend holding it. With a friend the
// director runs two people: where the artist stands and performs, and where the friend stands, how high
// the phone goes and the move they make.

/** A friend is holding the phone. */
export function friendFilms(p: Pick<Project, 'crew'> | undefined): boolean {
  return !!p?.crew?.friend;
}

/** What to call them on screen: their name when the artist said it. */
export function friendName(p: Project | undefined): string {
  return p?.crew?.name?.trim() || 'Your friend';
}

/**
 * Who's filming from here on. The phone moves when it changes hands, so a frame agreed on for the scene
 * that's up gets checked again. A name stays when they step away and come back.
 */
export function setCrew(p: Project, friend: boolean, name?: string): Project {
  const called = name?.replace(/\s+/g, ' ').trim().slice(0, 40) || p.crew?.name;
  if (p.crew && p.crew.friend === friend && called === p.crew.name) return p;
  const swapped = friendFilms(p) !== friend;
  const { phone, ...spot } = p.setUp ?? { scene: 0 };
  const shot = !!p.setUp && p.takes.some((t) => t.scene === p.setUp!.scene);
  return {
    ...p,
    crew: { friend, ...(called ? { name: called } : {}) },
    ...(swapped && p.setUp && phone ? { setUp: { ...spot, ...(shot ? { phone: false } : {}) } } : {}),
  };
}

/** The move, said to the person making it. */
const MOVE: Record<CameraMove, string> = {
  still: 'Hold it as still as you can',
  push: 'Walk in slowly, about a step over the scene',
  pull: 'Start a step closer, then back away slowly',
  arc: 'Walk a slow arc around them, about a quarter circle',
  sway: 'Move a little with the beat, but keep them in frame',
};

export function moveLine(guide: SetGuide): string {
  return guide.say ?? `${MOVE[guide.move]}.`;
}

/** Where the friend stands and how they hold the phone, in a line said to them. */
export function filmLine(guide: SetGuide): string {
  const steps = Math.max(1, Math.round(guide.camera.z / 0.75));
  const height = heightWord(guide.camera.height, guide.pose);
  // The phone is that low, so they are too.
  const low = guide.camera.height < 0.95;
  const tilt = guide.angle === 'low' ? ', tilted up at them' : guide.angle === 'high' ? ', tilted down at them' : '';
  return `Stand about ${feet(guide.camera.z)} feet away (${steps} big ${steps === 1 ? 'step' : 'steps'}). Phone ${guide.upright ? 'upright' : 'sideways'} in both hands at ${height === 'seat height' ? 'knee height' : height}${low ? ', so get low' : ''}${tilt}.`;
}

/** The two of them, for the director. */
export function crewFor(p: Project): Record<string, unknown> | undefined {
  return friendFilms(p) ? { filming: 'a friend', name: p.crew?.name } : undefined;
}

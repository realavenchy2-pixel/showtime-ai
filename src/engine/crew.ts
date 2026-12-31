import { feet, heightWord, len, levelDistance } from './shots';
import type { CameraMove, Framing, Pose, Project, SetGuide, Walk } from './types';

// Who's on set: the artist alone with the phone on a stand, the artist with a stand that turns to follow
// their face, or a friend holding it. With a friend the director runs two people: where the artist stands
// and performs, and where the friend stands, how high the phone goes and the move they make. A stand that
// turns can't come closer or back up, so there the artist makes the move: they walk it.

/** How the phone's held: on a stand, on one that turns with their face, or by a friend. */
export type Filming = 'stand' | 'follows' | 'friend';

export function filming(p: Pick<Project, 'crew'> | undefined): Filming {
  return p?.crew?.friend ? 'friend' : p?.crew?.follows ? 'follows' : 'stand';
}

/** A friend is holding the phone. */
export const friendFilms = (p: Pick<Project, 'crew'> | undefined): boolean => filming(p) === 'friend';

/** It's on a stand that turns with them. */
export const standFollows = (p: Pick<Project, 'crew'> | undefined): boolean => filming(p) === 'follows';

/** What to call them on screen: their name when the artist said it. */
export function friendName(p: Project | undefined): string {
  return p?.crew?.name?.trim() || 'Your friend';
}

/**
 * Who's filming from here on. The phone moves when it changes hands, so a frame agreed on for the scene
 * that's up gets checked again. A name stays when they step away and come back, and so does the stand
 * that turns when a friend takes the phone off it for a scene.
 */
export function setFilming(p: Project, how: Filming, name?: string): Project {
  const called = name?.replace(/\s+/g, ' ').trim().slice(0, 40) || p.crew?.name;
  const now = filming(p);
  if (p.crew && now === how && called === p.crew.name) return p;
  const follows = how === 'follows' || (how === 'friend' && !!p.crew?.follows);
  const { phone, ...spot } = p.setUp ?? { scene: 0 };
  const shot = !!p.setUp && p.takes.some((t) => t.scene === p.setUp!.scene);
  return {
    ...p,
    crew: { friend: how === 'friend', ...(follows ? { follows } : {}), ...(called ? { name: called } : {}) },
    ...(now !== how && p.setUp && phone ? { setUp: { ...spot, ...(shot ? { phone: false } : {}) } } : {}),
  };
}

/** A friend's on the phone, or they're on their own with it on a stand. */
export const setCrew = (p: Project, friend: boolean, name?: string): Project => setFilming(p, friend ? 'friend' : 'stand', name);

/** The friend's gone: back to the stand they had. */
export const withoutFriend = (p: Project): Project => setFilming(p, p.crew?.follows ? 'follows' : 'stand');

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

// ---------- A stand that turns with them ----------

/** Chin height: it turns with them, but most of them can't look up or down, so that's where their face is when they get there. */
const CHIN_M: Record<Pose, number> = { stand: 1.5, lean: 1.45, sit: 1.1, hang: 1.5 };
/** How far from the phone they are when they're this close in the picture. */
const FAR_M: Record<Framing, number> = { wide: 2.4, medium: 1.2, close: 0.7 };
const SO_CLOSE: Record<Framing, string> = { wide: 'with all of you in it', medium: 'waist up', close: 'chest up' };
/** One slow step. */
const STEP_M = 0.6;
/** Past this, three slow steps don't fill it: they come in, back up and come in again. */
const LONG_SEC = 32;

/** "about 3 steps", and what that means for how slow they go. */
function paced(m: number): { steps: string; slow: string } {
  const n = Math.max(1, Math.round(m / STEP_M));
  return n === 1 ? { steps: 'about a step', slow: "It's only about a step, so take the whole part to do it." } : { steps: `about ${n} steps`, slow: `It's only about ${n} steps, so spread them out over the whole part.` };
}

/** What they do in this shot, from the phone's far spot to its near one. */
function walkFor(move: CameraMove, away: number, near: number, end: Framing, seconds: number): Walk {
  const { steps, slow } = paced(away - near);
  const [mark, up] = [[0, 0], [0, away - near]] as const;
  switch (move) {
    case 'push':
      return seconds > LONG_SEC
        ? { say: `Start on your mark and walk right at the phone, slow, until you're ${SO_CLOSE[end]}, about ${feet(near)} feet away. Then back up and come in again. Save the closest one for the line that hits hardest.`, cue: 'Come in slow, back up, come in again', from: mark, to: up, back: true }
        : { say: `Start on your mark and walk right at the phone. ${slow} You end ${SO_CLOSE[end]}, about ${feet(near)} feet away.`, cue: `Walk it in slow, ${steps}`, from: mark, to: up };
    case 'pull':
      return { say: `Start right up on the phone, about ${feet(near)} feet away, and back up slow until you're on your mark. ${slow}`, cue: `Back up slow, ${steps}`, from: up, to: mark };
    case 'arc':
      return { say: 'Walk a slow quarter circle around the phone, the same distance from it the whole way. It turns with you.', cue: 'Slow quarter circle around the phone', from: [-0.7, 0], to: [0.7, 0], around: true, back: true };
    case 'sway':
      return { say: 'Go side to side with the beat, nice and slow. It keeps you in the middle.', cue: 'Side to side, slow', from: [-0.45, 0], to: [0.45, 0], back: true };
    default:
      return { say: 'Stay where you are and move how you want. It turns with you.', from: mark, to: mark };
  }
}

/** They walk to it or away from it, so it stays at their chin. */
const walksIn = (guide: SetGuide): boolean => !!guide.walk && (guide.move === 'push' || guide.move === 'pull');

/** How high the phone goes, off their own body. */
export const phoneHigh = (guide: SetGuide): string => (walksIn(guide) ? 'chin height' : heightWord(guide.camera.height, guide.pose));

/** Where the stand goes, in a line. */
export function trackLine(guide: SetGuide): string {
  const goes = walksIn(guide);
  const height = phoneHigh(guide);
  const tilt = goes && !guide.upright ? 'tipped down until your shoes are in' : guide.angle === 'low' ? 'tilted up at you' : guide.angle === 'high' ? 'tilted down at you' : 'level';
  return `Phone ${guide.upright ? 'upright' : 'sideways'} on your stand, about ${feet(guide.camera.z)} feet away, ${height}, ${tilt}. Get it locked on your face before the song starts.`;
}

/** Steps about a phone somebody holds or props up: this one's on a stand, and that's said once. */
const NOT_THIS = /^(hold or prop|turn the phone|propped up|someone filming|short on room)/i;
/** A line in a setup about a phone that stays put. */
const PUT = /^\s*(phone\b|it never moves)/i;
/** How much room it takes, from the wall or in front of them. */
const ROOM = /about [\d.]+ m \([\d.]+ ft\) (from the wall to where the phone goes|clear in front of you for the phone)/;

/** The steps for the stand they've got: where it goes and what they do, right before they check the frame. */
function stepsFor(guide: SetGuide, walk: Walk): string[] {
  const steps = guide.steps
    .filter((s) => !NOT_THIS.test(s))
    .map((s) => (s.match(/[^.]+(?:\.\d[^.]*)*\.?/g) ?? [s]).filter((x) => !PUT.test(x)).join('').trim())
    .filter(Boolean)
    .map((s) => s.replace(ROOM, (_, where: string) => `about ${len(where.startsWith('from') ? guide.backroomM + guide.camera.z : guide.camera.z)} ${where}`));
  const check = steps.findIndex((s) => /in frame/i.test(s));
  const at = check < 0 ? steps.length : check;
  return [...steps.slice(0, at), trackLine(guide), walk.say, ...steps.slice(at)];
}

/**
 * The same shot on a stand that turns with them. They bring the move, so a take that holds still for
 * everybody else is one they walk in: that's what the stand is for. `seconds` is how long the take runs.
 */
export function onFollowStand(guide: SetGuide, seconds: number): SetGuide {
  const close = guide.framing === 'close';
  const holds = guide.move === 'still';
  // Seated or hanging on to something they stay where they are, and from up close there's nowhere to walk to.
  const move: CameraMove = guide.pose !== 'stand' || (close && guide.move === 'push') ? 'still' : holds && !close ? 'push' : guide.move;
  const goes = move === 'push' || move === 'pull';
  // Which end of it is the far one: a take that comes in starts there, one that backs away ends there.
  const far: Framing = move === 'push' ? guide.framing : guide.to && guide.to !== 'close' ? guide.to : 'wide';
  const near: Framing = move === 'push' ? (guide.to && guide.to !== far ? guide.to : 'close') : guide.framing === far ? 'close' : guide.framing;
  const height = goes ? CHIN_M[guide.pose] : guide.camera.height;
  // Level, their shoes are only in it from further back.
  const away = !goes ? guide.camera.z : far === 'wide' ? (guide.upright ? Math.max(guide.camera.z, levelDistance(height, guide.lensMm)) : Math.max(guide.camera.z, FAR_M.wide)) : FAR_M[far];
  const { say: _, ...plain } = guide;
  const next: SetGuide = {
    ...plain,
    move,
    walk: walkFor(move, away, Math.min(FAR_M[near], away - 0.3), near, seconds),
    camera: { x: goes ? 0 : guide.camera.x, height, z: away },
    ...(goes ? { angle: 'level' as const } : {}),
    ...(holds && goes ? { why: 'Your stand turns with you, so you bring the move: start back where we see all of you and walk it in.' } : {}),
  };
  return { ...next, steps: stepsFor(next, next.walk!) };
}

/** What's behind them gets made new, and a stand that turns would show in every inch of it. */
const HOLD = 'Turn the face tracking off for this one, so the phone never moves. The place behind you gets made new, and every little turn would show in it. I add the moves after.';

/** The same shot on that stand when they're going somewhere else in it: it holds still. */
export function onHeldStand(guide: SetGuide): SetGuide {
  const at = guide.steps.findIndex((s) => /^propped up/i.test(s));
  return { ...guide, hold: HOLD, steps: at < 0 ? [...guide.steps, HOLD] : [...guide.steps.slice(0, at + 1), HOLD, ...guide.steps.slice(at + 1)] };
}

/** The two of them, or the stand that turns with them, for the director. */
export function crewFor(p: Project): Record<string, unknown> | undefined {
  const how = filming(p);
  return how === 'friend' ? { filming: 'a friend', name: p.crew?.name } : how === 'follows' ? { filming: 'a stand that turns with their face' } : undefined;
}

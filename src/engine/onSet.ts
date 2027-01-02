import { finishShooting } from './actions';
import { bitCount, bitsOf, bitUp, guideNow, keepBit } from './bits';
import { filmLine, friendFilms, moveLine, trackLine } from './crew';
import { keepOnHook } from './hook';
import { allScenesLocked, isRealLook, isSceneLocked, lockScene, nextScene, sceneName, scenesOf, type Scene } from './production';
import { feet, FRAMING_NAME, heightWord, shotTitle } from './shots';
import { currentStage } from './stages';
import { boardIsNext, markBoardSeen } from './storyboard';
import type { Project, SetGuide } from './types';

// On set, one step at a time, the way a director runs it: where you stand (you show it, they say yes),
// where the phone goes (they look at the frame), roll, then keep it or run it back. The steps are a
// guide, never a gate: the artist can roll whenever they want.

/** `board`: look over the storyboard. `background`: pick where this scene ends up, when it's switched. `spot`: find where to stand. `phone`: set the phone. `roll`: ready for the take. `check`: a take is in. `wrap`: every scene is in. */
export type SetStep = 'board' | 'background' | 'spot' | 'phone' | 'roll' | 'check' | 'wrap';

export interface OnSet {
  /** 0-based index of the scene that's up. */
  scene: number;
  of: number;
  step: SetStep;
  /** Where it happens, in a few words. */
  title: string;
  /** "Wide · low angle". */
  shot?: string;
  /** What to have in hand, and what it is in the video. */
  bring?: string;
  /** Where to stand, in a line. */
  stand?: string;
  /** Where the phone goes, in a line. With a friend filming, it's said to them. */
  phone?: string;
  /** What the friend filming does during the take. */
  move?: string;
  /** What has to be in the frame. */
  frame?: string;
  light?: string;
  /** Takes shot for this scene. */
  takes: number;
  /** What the director said about the last one. */
  verdict?: 'keep' | 'again';
  note?: string;
  /** Shot in a few bits: the one that's up, out of how many, and what they do in it. */
  bit?: { n: number; of: number; title: string; say: string };
}

/** The takes of the scene that's up, and of the bit that's up when it's shot in a few. */
const ownTakes = (p: Project, scene: number) => {
  const bit = bitUp(p)?.id;
  return p.takes.filter((t) => t.scene === scene && (!bit || t.bit === bit));
};

/** What the artist agreed on for this scene. The same spot as the scene before stays agreed. */
function agreed(p: Project, scene: Scene): { spot: boolean; phone: boolean } {
  const s = p.setUp;
  if (!s) return { spot: false, phone: false };
  if (s.scene === scene.index) return { spot: !!s.spot, phone: !!s.phone };
  const before = scenesOf(p)[s.scene];
  const here = scene.look?.spot?.trim().toLowerCase();
  return { spot: !!s.spot && !!here && before?.look?.spot?.trim().toLowerCase() === here, phone: false };
}

/** About three big steps: distances a person can walk off without a tape measure. */
const paces = (m: number) => Math.max(1, Math.round(m / 0.75));

const POSE: Record<SetGuide['pose'], string> = {
  stand: 'stand',
  lean: 'lean on it',
  sit: 'take a seat',
  hang: 'both hands on it, arms up',
};

function standLine(scene: Scene, guide: SetGuide, real: boolean): string {
  const spot = scene.look?.spot?.trim();
  const room = real ? "a step or two out from what's behind you" : `about ${feet(guide.backroomM)} feet out from the wall`;
  const how = guide.pose === 'stand' ? `stand ${room}` : guide.pose === 'sit' ? POSE.sit : `${POSE[guide.pose]}, ${room}`;
  return spot ? `${spot}: ${how}.` : `${how.charAt(0).toUpperCase()}${how.slice(1)}.`;
}

function phoneLine(guide: SetGuide): string {
  const n = paces(guide.camera.z);
  const tilt = guide.angle === 'low' ? ', tilted up at you' : guide.angle === 'high' ? ', tilted down at you' : '';
  return `Phone ${guide.upright ? 'upright' : 'sideways'}, about ${feet(guide.camera.z)} feet away (${n} big ${n === 1 ? 'step' : 'steps'}), ${heightWord(guide.camera.height, guide.pose)}${tilt}.`;
}

/** What's in the frame at each framing: what to check when they're on their mark. */
const IN_FRAME: Record<SetGuide['framing'], string> = { wide: 'head to toe', medium: 'waist up', close: 'chest up' };

/** Where the shoot is right now, or undefined when the video isn't being shot scene by scene. */
export function onSet(p: Project): OnSet | undefined {
  if (!p.planApproved || !p.guides?.length || p.shootLocked || currentStage(p)?.id !== 'shoot') return undefined;
  const scenes = scenesOf(p);
  const up = nextScene(p);
  if (!up) return allScenesLocked(p) ? { scene: scenes.length - 1, of: scenes.length, step: 'wrap', title: '', takes: p.takes.length } : undefined;
  const guide = guideNow(p, up.index);
  const takes = ownTakes(p, up.index);
  const last = takes[takes.length - 1];
  const ok = agreed(p, up);
  // A shot changed after a take moves the phone, so the phone gets set again before the next one.
  const moved = p.setUp?.scene === up.index && p.setUp.phone === false;
  const unpicked = !isRealLook(p, up.look) && !!up.look?.options?.length && !up.look.locationLocked;
  // A hook is one take where they already are: it can roll from the first second.
  const step: SetStep = p.hook ? (takes.length && !moved ? 'check' : 'roll') : boardIsNext(p) ? 'board' : unpicked ? 'background' : takes.length && !moved ? 'check' : !ok.spot ? 'spot' : !ok.phone ? 'phone' : 'roll';
  const [bit, count] = [bitUp(p), bitCount(p)];
  return {
    scene: up.index,
    of: scenes.length,
    step,
    ...(bit && count ? { bit: { n: count.n, of: count.of, title: bit.title, say: bit.say } } : {}),
    title: sceneName(up).split(' · ').pop() ?? '',
    ...(guide
      ? {
          ...(p.standIns?.length ? { bring: p.standIns.map((x) => `${x.real} (${x.as})`).join(', ') } : {}),
          shot: shotTitle(guide),
          stand: standLine(up, guide, isRealLook(p, up.look)),
          phone: friendFilms(p) ? filmLine(guide) : guide.walk ? trackLine(guide) : `${phoneLine(guide)}${guide.hold ? ' Face tracking off for this one.' : ''}`,
          ...(friendFilms(p) ? { move: moveLine(guide) } : guide.walk ? { move: guide.walk.say } : {}),
          frame: `${FRAMING_NAME[guide.framing]}, ${IN_FRAME[guide.framing]}`,
          light: guide.light === 'behind camera' ? 'light behind the phone, on your face' : guide.light === 'overhead' ? 'light from above' : `light on your ${guide.light}`,
        }
      : {}),
    takes: takes.length,
    ...(last?.review ? { verdict: last.review.verdict, note: last.review.note } : {}),
  };
}

/**
 * Whether what the director thought of a take is still worth hearing: nothing newer was shot of that
 * scene, and the artist hasn't kept it and moved on. A verdict on a take that's already decided is noise.
 */
export function verdictStands(p: Project, takeId: string): boolean {
  const take = p.takes.find((t) => t.id === takeId);
  if (!take || p.shootLocked) return false;
  const same = p.takes.filter((t) => t.scene === take.scene);
  return same[same.length - 1].id === takeId && !(take.scene !== undefined && isSceneLocked(p, take.scene));
}

/** The director looked and said yes: that's where they stand. */
export function approveSpot(p: Project): Project {
  const now = onSet(p);
  if (!now || now.step === 'wrap') return p;
  p = markBoardSeen(p);
  const same = p.setUp?.scene === now.scene;
  if (same && p.setUp?.spot) return p;
  return { ...p, setUp: { scene: now.scene, spot: true, ...(same && p.setUp?.phone ? { phone: true } : {}) } };
}

/** The phone is where it goes and they're in the frame. The spot was right too, or it wouldn't look right. */
export function approvePhone(p: Project): Project {
  const now = onSet(p);
  if (!now || now.step === 'wrap' || (p.setUp?.scene === now.scene && p.setUp.phone)) return p;
  return { ...markBoardSeen(p), setUp: { scene: now.scene, spot: true, phone: true } };
}

/**
 * "Next." From the storyboard it's on to scene one. Then it locks the scene that's up when there's a take
 * of it, and wraps the shoot after the last one. With nothing shot yet there's nothing to move on from.
 * `takeId`: the take they were watching when they said keep it.
 */
export function nextOnSet(p: Project, takeId?: string): Project {
  const now = onSet(p);
  if (!now) return p;
  if (now.step === 'board') return markBoardSeen(p);
  // Keeping a hook's take is the whole shoot, and the video. Shot in bits, it's on to the next one.
  if (p.hook) return keepOnHook(p, takeId);
  if (now.step === 'wrap') return finishShooting(p);
  if (!ownTakes(p, now.scene).length || isSceneLocked(p, now.scene)) return p;
  if (bitsOf(p).length) {
    const kept = keepBit(p, takeId);
    if (bitUp(kept)) return kept;
    return lockScene(kept, now.scene);
  }
  return lockScene(p, now.scene);
}

/**
 * How long a call can be quiet before the director says something, and before they hop off, in seconds.
 * Face time is billed, so it isn't long, except when hands are busy: walking to the spot, standing the
 * phone up, or typing instead of talking. Before a hook they say their one line and leave it there: getting
 * set takes a minute, and the button's right there.
 */
export function quietLimits(p: Project | undefined, typing = false): { nudge: number; leave: number } {
  const step = p && onSet(p)?.step;
  if (step === 'spot' || step === 'phone') return { nudge: 45, leave: 150 };
  if (p?.hook && step === 'roll') return { nudge: 50, leave: 100 };
  return typing ? { nudge: 45, leave: 120 } : { nudge: 24, leave: 55 };
}

/** The scene that's up and what to do, for the director to say out loud. */
export function onSetFor(p: Project): Record<string, unknown> | undefined {
  const now = onSet(p);
  if (!now) return undefined;
  if (now.step === 'wrap') return { step: 'wrap', scenes: now.of };
  return {
    scene: now.scene + 1,
    of: now.of,
    step: now.step,
    where: now.title,
    shot: now.shot,
    bring: now.bring,
    stand: now.stand,
    phone: now.phone,
    move: now.move,
    frame: now.frame,
    light: now.light,
    bit: now.bit && { ...now.bit, note: 'Shot in a few bits of the same part, phone in the same place. Any of them is enough for a video.' },
    takes: now.takes,
    lastTake: now.verdict ? { verdict: now.verdict, note: now.note?.slice(0, 200) } : undefined,
  };
}

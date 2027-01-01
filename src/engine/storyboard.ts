import { videoRange } from './actions';
import { formatTime } from './director';
import { bandCutTitle } from './bandShots';
import { toYou } from './follow';
import { isOneTake, modeOf, MODES, presetOf } from './formats';
import { firstWords, isRealLook, sceneName, shotList } from './production';
import { feet, shotTitle } from './shots';
import type { BrollIdea, Look, Project, SetGuide } from './types';

// The storyboard: the whole shoot before anybody presses record. A full video is its scenes and
// cutaways in the order they play; a live performance or a snippet is one take, so it's one big frame
// and how it goes.

export interface BoardFrame {
  id: string;
  kind: 'scene' | 'cutaway';
  /** 0-based scene index, for a scene. */
  scene?: number;
  /** Seconds into the video. */
  start: number;
  end: number;
  title: string;
  /** What happens in it. */
  what?: string;
  /** "Wide · low angle". */
  shot?: string;
  why?: string;
  /** The words sung in it. */
  words?: string;
  /** Where it's filmed, when that isn't the title already. */
  spot?: string;
  /** Goes through the switch into a new place. */
  switched?: boolean;
  /** How it gets made, in a few words. */
  how: string;
  /** A photo of the real spot, for a shot that stays there. */
  photo?: string;
  guide?: SetGuide;
  look?: Look;
  idea?: BrollIdea;
}

export interface Board {
  title: string;
  /** The shoot in one line: how long, how many scenes, how many takes. */
  line: string;
  /** Filmed in one take: one frame, and `steps` say how it goes. */
  oneTake: boolean;
  frames: BoardFrame[];
  steps: string[];
  /** What to have ready before the first scene. */
  bring: string[];
}

/** The first sentence or two of a prompt: enough to see it. */
function gist(text: string | undefined, max = 150): string | undefined {
  const t = text?.replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  if (t.length <= max) return t;
  const stop = Math.max(t.lastIndexOf('. ', max), t.lastIndexOf('; ', max));
  return stop > 40 ? t.slice(0, stop + 1) : `${t.slice(0, t.lastIndexOf(' ', max))}...`;
}

/** What the spot looks like: a photo they took of it, or the one from their walkaround. */
function spotPhoto(p: Project, look: Look): string | undefined {
  if (look.photoId) return look.photoId;
  const spots = p.scout?.spots ?? [];
  const named = look.spot?.trim().toLowerCase();
  return (named ? spots.find((s) => s.name.toLowerCase() === named) : spots.length === 1 ? spots[0] : undefined)?.photoId;
}

/** They showed what the spot looks like, for the scene on this section. */
export function setSpotPhoto(p: Project, sectionId: string, photoId: string): Project {
  const look = p.looks[sectionId];
  return look ? { ...p, looks: { ...p.looks, [sectionId]: { ...look, photoId } } } : p;
}

export function storyboard(p: Project): Board {
  const range = videoRange(p);
  const mode = modeOf(p);
  const setup = presetOf(p);
  const oneTake = isOneTake(p);
  // One place the whole way through, whether that's one take of it or a few.
  const placed = mode !== 'music' ? setup : undefined;
  const scenes: BoardFrame[] = shotList(p).map(({ scene, lyrics, guide }) => {
    const look = scene.look;
    const title = placed ? (p.follow ? `Take ${scene.index + 1}` : placed.title) : (sceneName(scene).split(' · ').pop() ?? `Scene ${scene.index + 1}`);
    const call = guide ?? p.shotCalls?.[scene.section.id];
    return {
      id: scene.section.id,
      kind: 'scene',
      scene: scene.index,
      start: Math.max(0, scene.section.start - range.start),
      end: Math.min(range.end, scene.section.end) - range.start,
      title,
      what: gist(guide?.say ? toYou(guide.say) : placed ? placed.pitch : look?.prompt),
      shot: guide ? shotTitle(guide) : undefined,
      // How it's shot is the thing to know about a take that follows a video.
      why: guide?.say ? toYou(guide.say) : call?.why || undefined,
      words: lyrics ? gist(lyrics, 90) : undefined,
      spot: look?.spot && look.spot !== title ? look.spot : undefined,
      switched: !!look && !isRealLook(p, look),
      how: look && !isRealLook(p, look) ? 'You, put somewhere new' : 'Your own take',
      photo: look && isRealLook(p, look) ? spotPhoto(p, look) : undefined,
      guide,
      look,
    };
  });
  const cutaways: BoardFrame[] = p.broll.ideas
    .filter((i) => i.keep && i.at !== undefined)
    .map((idea) => ({ id: idea.id, kind: 'cutaway', start: Math.max(0, idea.at! - range.start), end: idea.at! - range.start + idea.durationSec, title: bandCutTitle(idea) ?? firstWords(idea.shot, 5), what: gist(idea.shot), how: idea.clipId ? 'Your own clip' : 'B-roll I make', idea }));
  const frames = [...scenes, ...cutaways].sort((a, b) => a.start - b.start || (a.kind === 'scene' ? -1 : 1));

  const seconds = range.end - range.start;
  const switched = scenes.filter((s) => s.switched).length;
  const where = switched === 0 ? 'shot where you are' : switched === scenes.length ? 'switched into new places' : `${switched} switched into new places`;
  const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  const bring = [...new Set(scenes.flatMap((s) => s.guide?.props?.map((x) => x.for.charAt(0).toUpperCase() + x.for.slice(1)) ?? []))];
  // The guide's own steps say where the phone goes; the setup's come first and are what makes it that setup.
  const guide = scenes[0]?.guide;
  const steps = oneTake ? [...(setup?.setup ?? []), ...(!setup && guide ? [`Phone ${guide.upright ? 'upright' : 'sideways'}, about ${feet(guide.camera.z)} feet from you.`] : [])] : [];
  return {
    title: mode === 'music' ? 'Your storyboard' : MODES.find((m) => m.id === mode)!.title,
    line: [formatTime(seconds), oneTake ? 'one take' : many(scenes.length, p.follow ? 'take' : 'scene'), cutaways.length ? many(cutaways.length, 'cutaway') : '', where].filter(Boolean).join(' · '),
    oneTake,
    frames,
    steps,
    bring,
  };
}

/** The board is worth stopping on once: after the plan locks and before the first take. */
export function boardIsNext(p: Project): boolean {
  return p.planApproved && !!p.guides?.length && !p.boardSeen && !p.shootLocked && p.takes.length === 0 && !p.isSample;
}

export function markBoardSeen(p: Project): Project {
  return p.boardSeen || !p.planApproved ? p : { ...p, boardSeen: true };
}

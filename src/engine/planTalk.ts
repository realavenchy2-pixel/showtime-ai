import { followShown, pickPart, setBrief, setFormat, snippetRange, stopFollowing, videoRange } from './actions';
import { cameraLook } from './cameraLooks';
import { friendName, filming } from './crew';
import { formatTime } from './director';
import { cleanBand } from './band';
import { MODES, modeOf, presetOf, PRESETS, presetsFor } from './formats';
import { mustHaveList, setBackgrounds, setMustHaves, setSongAbout, smartSnippetStart, switchOpens } from './production';
import { canFix, setFixes, setStandIns } from './fixes';
import { editSaid, setEditWish } from './editWish';
import { setWants } from './shown';
import type { BandPlayer, FxIntensity, Project, StandIn, VideoLength, VideoMode } from './types';

// Planning the video by talking it through with the director. The director writes down what the artist
// says as they say it, the plan fills in on screen, and it's the same plan the questions make: what
// they typed before the call counts, and what they said on it is there to change by hand after.

/** What the director writes down from the talk. Only what's in it changes; the rest of the plan stays. */
export interface PlanNotes {
  make?: VideoMode;
  /** A live or snippet setup by its id (`booth`, `walkup`). */
  setup?: string;
  /** Their own setup, in their words. */
  idea?: string;
  /** The street or the corner, for a setup on their own block. */
  address?: string;
  /** Who's in the live band, all of them, when they changed it. */
  band?: BandPlayer[];
  /** Switched into new places, or shot where they really are. */
  where?: 'new' | 'real';
  part?: VideoLength;
  /** The part of the song, in song seconds. */
  from?: number;
  to?: number;
  seconds?: number;
  about?: string;
  message?: string;
  musts?: string[];
  /** The video they see, scene by scene, in their words. */
  vision?: string;
  /** What they want from a video they showed the director, all of it every time. */
  feel?: string[];
  /** Shoot theirs like it, take for take, or not after all. */
  follow?: boolean;
  /** How hard the edit hits, and whether it's edited like the video they showed. */
  hits?: FxIntensity;
  editLike?: boolean;
  /** What they hold in place of the real thing, all of it. */
  props?: StandIn[];
  /** What should be something else on screen, all of it. */
  fixes?: string[];
  broll?: boolean;
}

const SETUP_IDS = PRESETS.map((x) => x.id);

export function writePlan(p: Project, notes: PlanNotes): Project {
  if (p.planApproved || p.job || !p.song?.analyzed) return p;
  let next = p;
  // With nowhere new to go yet there's one answer, so nobody has to be asked.
  const where = switchOpens(p) ? 'real' : notes.where;
  if (where && next.backgrounds !== where) next = setBackgrounds(next, where);

  const setup = PRESETS.find((x) => x.id === notes.setup);
  if (notes.make || setup || notes.idea?.trim() || notes.address?.trim() || notes.band?.length) {
    const now = next.format;
    // A setup says what it's for; their own idea goes with whatever they're making.
    const mode = setup?.mode ?? notes.make ?? (notes.band?.length ? 'band' : undefined) ?? now?.mode ?? 'music';
    const same = now?.mode === mode;
    next = setFormat(next, {
      mode,
      preset: setup?.id ?? (notes.idea?.trim() ? 'custom' : same ? now?.preset : undefined),
      custom: notes.idea ?? (same ? now?.custom : undefined),
      address: notes.address ?? (same ? now?.address : undefined),
      band: cleanBand(notes.band) ?? (same ? now?.band : undefined),
      closeUps: same ? now?.closeUps : undefined,
    });
    // A music video is what a plan starts as: now it's an answer, not a default.
    if (mode === 'music' && !next.format) next = { ...next, format: { mode } };
  }

  const song = next.song!;
  // A snippet setup has its own length: from where they said to start, or the strongest stretch of it.
  if (setup?.seconds && setup.id !== p.format?.preset) {
    next = pickPart(next, 'snippet', snippetRange(song, p.partPicked && p.range ? p.range.start : smartSnippetStart(song, setup.seconds), setup.seconds));
  }
  if (notes.part || notes.from !== undefined || notes.to !== undefined || notes.seconds) {
    const length = notes.part ?? (next.partPicked ? next.length : undefined) ?? 'snippet';
    if (length === 'full') next = pickPart(next, 'full', { start: notes.from ?? 0, end: notes.to ?? song.durationSec });
    else {
      const asked = notes.seconds ?? (notes.from !== undefined && notes.to !== undefined ? notes.to - notes.from : (presetOf(next)?.seconds ?? 30));
      const seconds = Math.max(5, Math.min(song.durationSec, asked));
      next = pickPart(next, 'snippet', snippetRange(song, notes.from ?? smartSnippetStart(song, seconds), seconds));
    }
  }

  if (notes.about?.trim() || notes.message?.trim()) next = setSongAbout(next, notes.about?.trim() || (next.songAbout ?? ''), notes.message?.trim() || (next.songMessage ?? ''));
  if (notes.musts?.length) next = setMustHaves(next, notes.musts.map((x) => x.trim()).filter(Boolean).join('\n'));
  if (notes.vision?.trim()) next = setBrief(next, notes.vision.trim());
  if (notes.feel) next = setWants(next, notes.feel);
  if (notes.follow !== undefined) next = notes.follow ? followShown(next) : stopFollowing(next);
  if (notes.hits || notes.editLike !== undefined) next = setEditWish(next, { hits: notes.hits, like: notes.editLike });
  if (notes.props) next = setStandIns(next, notes.props);
  if (notes.fixes) next = setFixes(next, notes.fixes);
  if (notes.broll !== undefined) next = { ...next, wantsBroll: notes.broll };
  return next;
}

export type PlanItemId = 'make' | 'part' | 'where' | 'about' | 'vision' | 'feel' | 'musts' | 'crew' | 'edit' | 'camera' | 'props' | 'fixes' | 'broll';

export interface PlanItem {
  id: PlanItemId;
  /** What it's called on the plan. */
  label: string;
  /** What they said, in a few words. Missing until they've said it. */
  value?: string;
  /** What the director still has to ask. */
  ask: string;
  /** The plan can't be written without it. */
  needed: boolean;
}

const short = (text: string | undefined, max = 60): string | undefined => {
  const t = text?.replace(/\s+/g, ' ').trim();
  if (!t) return undefined;
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(20, cut.lastIndexOf(' ')))}...`;
};

/** The plan as it stands while they talk: what's in, and what's still to ask, in the order it's asked. */
export function planSoFar(p: Project): PlanItem[] {
  const mode = modeOf(p);
  const setup = presetOf(p);
  const own = p.format?.preset === 'custom' ? short(p.format.custom, 40) : undefined;
  const oneTake = mode !== 'music';
  const range = videoRange(p);
  const whole = !p.range || (range.start < 0.05 && !!p.song && range.end > p.song.durationSec - 0.05);
  return [
    {
      id: 'make',
      label: 'Making',
      value: !p.format ? undefined : oneTake ? (setup?.title ?? own) : MODES[0].title,
      ask: oneTake ? 'which setup' : "what they're making: a music video, a live performance, a live band or a snippet",
      needed: true,
    },
    {
      id: 'part',
      label: 'Part',
      value: p.partPicked ? (whole ? `Full song, ${formatTime(range.end)}` : `${formatTime(range.start)} to ${formatTime(range.end)}`) : undefined,
      ask: 'which part of the song: all of it, or a snippet and where it starts',
      needed: true,
    },
    {
      id: 'where',
      label: 'Where',
      value: switchOpens(p) || p.backgrounds === 'real' ? (p.scout?.spots.length ? short(p.scout.spots.map((s) => s.name).join(', '), 48) : 'Right here') : p.backgrounds === 'new' ? 'Somewhere new' : undefined,
      ask: 'where it happens: the spots they really have, or somewhere new',
      needed: true,
    },
    { id: 'about', label: 'The song', value: short(p.songAbout), ask: 'what the song is about', needed: !p.brief?.trim() },
    { id: 'vision', label: 'You see', value: short(p.brief), ask: 'what they see when they hear it: places, moments, the outfit', needed: false },
    // Only once there's a video to want something from.
    ...(p.wants?.length || p.shown?.saw ? [{ id: 'feel' as const, label: 'From the video', value: short([...(p.follow ? ['Shot like it'] : []), ...(p.wants ?? [])].join(', '), 80), ask: 'which part of the video they showed you they want', needed: false }] : []),
    { id: 'crew', label: 'Filming', value: !p.crew ? undefined : { friend: friendName(p), follows: 'Just you, on a stand that turns with you', stand: 'Just you' }[filming(p)], ask: "who's filming: just them with the phone on a stand, a stand or gimbal that turns with their face, or a friend, and the friend's name", needed: false },
    { id: 'camera', label: 'Camera', value: p.cameraPicked ? cameraLook(p.cameraLook).name : undefined, ask: 'which camera look: pitch the one that fits the song', needed: false },
    { id: 'edit', label: 'Edit', value: editSaid(p), ask: `how they want it edited: clean, hype or wild${p.shown ? ', or like the video they showed' : ', or like a video they can show you'}`, needed: false },
    // A live performance gets better with something in their hands, and runs with no cutaways unless they want some.
    ...(mode === 'live' || p.standIns?.length ? [{ id: 'props' as const, label: 'Props', value: short(p.standIns?.map((x) => `${x.real} as ${x.as}`).join(', ')), ask: 'what they have at home to perform with: a broom for the mic stand, a brush for the mic', needed: false }] : []),
    ...(canFix(p) ? [{ id: 'fixes' as const, label: 'Change after', value: short(p.fixes?.filter((f) => !f.prop).map((f) => f.what).join(', ')), ask: 'anything in the picture that should be something else once it\'s shot', needed: false }] : []),
    ...(mode !== 'music' || p.wantsBroll !== undefined ? [{ id: 'broll' as const, label: 'B-roll', value: p.wantsBroll === undefined ? undefined : p.wantsBroll ? 'Yes' : 'None', ask: mode === 'live' ? 'whether they want any b-roll: a live performance usually runs with none' : 'whether they want b-roll', needed: false }] : []),
    { id: 'musts', label: 'Must have', value: short(mustHaveList(p).join(', ')), ask: 'anything the video has to have', needed: false },
  ];
}

/**
 * Whatever they never said, the director picks, so a plan can always be locked: the strongest stretch of the song,
 * right where they are, about what the song's about. What they did say stays as it is.
 */
export function fillPlan(p: Project): Project {
  if (p.planApproved || p.job || !p.song?.analyzed) return p;
  const open = new Set(planSoFar(p).filter((x) => x.needed && !x.value).map((x) => x.id));
  if (!open.size) return p;
  const mode = modeOf(p);
  let next = p;
  if (open.has('make')) next = writePlan(next, mode === 'music' ? { make: 'music' } : { make: mode, setup: presetsFor(mode).find((x) => !x.behind && !x.address)?.id });
  if (open.has('part') && !next.partPicked) next = writePlan(next, { part: 'snippet' });
  if (open.has('where') && !next.backgrounds) next = writePlan(next, { where: 'real' });
  const about = p.songRead?.themes?.slice(0, 2).join(', ');
  if (open.has('about')) next = writePlan(next, about ? { about } : { vision: 'You pick. Keep it on me, right where I am, cut to the song.' });
  return next;
}

/** Enough to write the shot list from. */
export function planReady(p: Project): boolean {
  return !!p.song?.analyzed && !p.planApproved && planSoFar(p).every((x) => !x.needed || !!x.value);
}

/** The same, for the director: what it has, what it still needs, and whether it can ask to lock it. */
export function planNotesFor(p: Project): Record<string, unknown> | undefined {
  if (p.planApproved || !p.song?.analyzed) return undefined;
  const items = planSoFar(p);
  return {
    has: Object.fromEntries(items.filter((x) => x.value).map((x) => [x.id, x.id === 'about' ? p.songAbout?.slice(0, 400) : x.id === 'vision' ? p.brief?.slice(0, 600) : x.id === 'musts' ? mustHaveList(p) : x.id === 'feel' ? p.wants : x.value])),
    message: p.songMessage?.trim() ? p.songMessage.trim().slice(0, 240) : undefined,
    stillToAsk: items.filter((x) => !x.value).map((x) => (x.needed ? x.ask : `${x.ask} (nice to have)`)),
    readyToLock: planReady(p),
  };
}

export { SETUP_IDS };

import { revisit, videoRange } from './actions';
import { bandOf, bandWords } from './band';
import { cutawayWindows } from './broll';
import { friendFilms, standFollows } from './crew';
import { needsHands } from './follow';
import { modeOf, presetOf, presetsFor, type FormatPreset } from './formats';
import { barSec } from './samples';
import { RECORD_FPS } from './switchx';
import type { HandLook, HandSwitch, Held, Project, Take } from './types';

// Switching a take outside the app and bringing it back: the take goes out in pieces short enough for one pass,
// cut on the bar so no seam lands in the middle of anything, and each piece that comes back plays in its place.
// The take itself is never touched, so raw to finished still has its raw.

/** One pass of the switch, in frames. */
const MOST_FRAMES = 360;
/** Pieces are written at the frame rate the video is, whatever the phone shot at: every frame lands where it was. */
export const PIECE_FPS = RECORD_FPS;
/** Never a piece shorter than this at the end: there's nothing to switch in it. */
const LEAST_SEC = 1;

export interface Piece {
  n: number;
  takeId: string;
  start: number;
  end: number;
  /** The first words sung in it. */
  words?: string;
  /** What came back for it. */
  back?: HandSwitch;
}

/** The takes that are on screen, in the order they come. */
export function shotTakes(p: Project): Take[] {
  const ids = [...new Set(p.cut.segments.map((s) => s.takeId).filter(Boolean))];
  const all = ids.length ? ids.map((id) => p.takes.find((t) => t.id === id)) : p.takes;
  return all.filter((t): t is Take => !!t?.mediaId);
}

/**
 * A take in as few pieces as the switch allows, all about as long as each other, cut on the downbeats and on
 * the video's own frames. Following a video they showed, the takes were made to fit one pass each: what's under a
 * cut to the band is never on screen, so it's left out, and every piece ends where a cut was going to be anyway.
 */
export function piecesOf(p: Project, take: Take): Piece[] {
  const range = videoRange(p);
  let parts = [{ start: Math.max(range.start, take.start), end: Math.min(range.end, take.end) }];
  if (p.follow) for (const w of cutawayWindows(p)) parts = parts.flatMap((x) => (w.end <= x.start || w.start >= x.end ? [x] : [{ start: x.start, end: w.start }, { start: w.end, end: x.end }].filter((y) => y.end - y.start > 0.05)));
  return parts.flatMap((x) => cutUp(p, take, x.start, x.end)).map((x, i) => ({ ...x, n: i + 1 }));
}

function cutUp(p: Project, take: Take, from: number, to: number): Piece[] {
  const song = p.song;
  if (!song) return [];
  const range = videoRange(p);
  const onFrame = (t: number) => range.start + Math.round((t - range.start) * PIECE_FPS) / PIECE_FPS;
  const bar = barSec(song.bpm);
  // Two frames under, so rounding never puts one over.
  const most = (MOST_FRAMES - 2) / PIECE_FPS;
  // What a piece holds when it has to end on a downbeat.
  const bars = Math.max(1, Math.floor(most / bar + 1e-6)) * bar;
  const out: Piece[] = [];
  let start = from;
  while (to - start > 0.05) {
    let end = to;
    if (to - start > most) {
      const left = to - start;
      const even = left / Math.max(2, Math.ceil(left / Math.min(most, bars) - 0.02));
      // The downbeat nearest an even share, or the last one this pass reaches.
      const beat = (t: number, round: (n: number) => number) => song.downbeatSec + round((t - song.downbeatSec) / bar) * bar;
      const near = beat(start + even, Math.round);
      end = near > start + most ? beat(start + most, (n) => Math.floor(n + 1e-6)) : near;
      if (end <= start + LEAST_SEC) end = start + Math.min(most, left);
      end = onFrame(end);
    }
    const words = song.lyrics.find((l) => l.words.length && l.words[0].t >= start - 0.1 && l.words[0].t < end)?.words.map((w) => w.text).join(' ');
    const back = p.handSwitches?.find((h) => h.takeId === take.id && Math.abs(h.start - start) < 0.05 && Math.abs(h.end - end) < 0.05);
    out.push({ n: out.length + 1, takeId: take.id, start, end, words, back });
    start = end;
  }
  return out;
}

/** Every piece worth switching, numbered: a stretch of a take the cut never shows is left out. */
export function handPieces(p: Project): Piece[] {
  const shown = (x: Piece) => !p.cut.segments.length || p.cut.segments.some((s) => s.takeId === x.takeId && s.start < x.end - 0.05 && s.end > x.start + 0.05);
  return shotTakes(p)
    .flatMap((t) => piecesOf(p, t))
    .filter(shown)
    .map((x, i) => ({ ...x, n: i + 1 }));
}

let counter = 0;

/** Something about the picture changed: exported already, it opens again for a new version. */
const reopened = (p: Project): Project => (p.exportState.done ? revisit(p, 'export', { quiet: true }) : p);

/** A switched piece is back, and plays where it was shot. */
export function bringBack(p: Project, piece: Pick<Piece, 'takeId' | 'start' | 'end'>, mediaId: string): Project {
  if (p.job || !p.takes.some((t) => t.id === piece.takeId)) return p;
  const rest = (p.handSwitches ?? []).filter((h) => h.takeId !== piece.takeId || h.end <= piece.start + 0.02 || h.start >= piece.end - 0.02);
  const mine: HandSwitch = { id: `hand-${Date.now().toString(36)}${(counter += 1).toString(36)}`, takeId: piece.takeId, start: piece.start, end: piece.end, mediaId };
  return reopened({ ...p, handSwitches: [...rest, mine].sort((a, b) => a.start - b.start) });
}

/** Back to the take as it was shot. */
export function dropBack(p: Project, id: string): Project {
  if (p.job || !p.handSwitches?.some((h) => h.id === id)) return p;
  return reopened({ ...p, handSwitches: p.handSwitches.filter((h) => h.id !== id) });
}

/** A stretch of a take, split where a switched piece plays instead of it. */
export function overHand(all: HandSwitch[] | undefined, takeId: string, start: number, end: number): { start: number; end: number; hand?: HandSwitch }[] {
  const mine = (all ?? []).filter((h) => h.takeId === takeId && h.start < end - 0.01 && h.end > start + 0.01);
  const out: { start: number; end: number; hand?: HandSwitch }[] = [];
  let at = start;
  for (const hand of mine) {
    const from = Math.max(at, hand.start);
    const to = Math.min(end, hand.end);
    if (to - from < 0.01) continue;
    if (from - at > 0.01) out.push({ start: at, end: from });
    out.push({ start: from, end: to, hand });
    at = to;
  }
  if (end - at > 0.01) out.push({ start: at, end });
  return out;
}

// ---------- What changes ----------

export const heldOf = (p: Pick<Project, 'byHand'>): Held => p.byHand?.held ?? 'mic';

/** What was in their hand. A finished frame made for something else no longer fits. */
export function setHeld(p: Project, held: Held): Project {
  if (heldOf(p) === held) return p;
  const { look: _old, more: _more, ...rest } = p.byHand ?? { held };
  return { ...p, byHand: { ...rest, held } };
}

/** The rooms any take can go to, after the shoot: a band's for a band, and every place you'd perform for the rest. */
export function roomsFor(p: Pick<Project, 'format'>): FormatPreset[] {
  const band = presetsFor('band');
  return modeOf(p) === 'band' ? band : modeOf(p) === 'live' ? [...presetsFor('live'), ...band] : [...band, ...presetsFor('live')];
}

export const roomOf = (p: Pick<Project, 'format' | 'byHand'>): FormatPreset | undefined => roomsFor(p).find((x) => x.id === p.byHand?.room) ?? presetOf(p);

/** Another room for the same take: its own words, and a finished frame of its own to make. */
export function setHandRoom(p: Project, room: string): Project {
  return roomOf(p)?.id === room && !p.byHand?.words ? p : { ...p, byHand: { held: heldOf(p), room } };
}

/** The place in their own words. Emptied, it's back to the room's. */
export function setHandWords(p: Project, words: string): Project {
  const { words: _old, ...rest } = p.byHand ?? { held: heldOf(p) };
  const said = words.slice(0, 1200);
  return { ...p, byHand: said.trim() && said !== placeWords({ ...p, byHand: rest }) ? { ...rest, words: said } : rest };
}

/** Whether it's the take the first finished frame is of. Without one named, it is. */
const isFirst = (p: Project, takeId: string | undefined) => !takeId || takeId === shotTakes(p)[0]?.id;

/** The finished frame that goes with a take. */
export const handLook = (p: Project, takeId?: string): HandLook | undefined => (isFirst(p, takeId) ? p.byHand?.look : p.byHand?.more?.[takeId!]);

/** The finished frame every piece of a take gets switched to look like. */
export function setHandLook(p: Project, mediaId: string, takeId?: string): Project {
  const look = { mediaId, tries: (handLook(p, takeId)?.tries ?? 0) + 1 };
  const now = p.byHand ?? { held: heldOf(p) };
  return { ...p, byHand: isFirst(p, takeId) ? { ...now, look } : { ...now, more: { ...now.more, [takeId!]: look } } };
}

/** Every finished frame there is, for letting go of the ones that no longer fit. */
export const handLooks = (p: Pick<Project, 'byHand'>): string[] => [p.byHand?.look, ...Object.values(p.byHand?.more ?? {})].flatMap((x) => (x ? [x.mediaId] : []));

/** The room with the band in it, while it's still a picture of this place and these players. */
export const roomShot = (p: Pick<Project, 'room'> & Placed): Project['room'] => (p.room && p.room.words === placeWords(p) ? p.room : undefined);

/** Another picture of the room. The finished frames were made from the last one, so they go. */
export function setRoomShot(p: Project, mediaId: string): Project {
  const { look: _look, more: _more, ...rest } = p.byHand ?? { held: heldOf(p) };
  return { ...p, room: { mediaId, words: placeWords(p), tries: (p.room?.tries ?? 0) + 1 }, byHand: rest };
}

export interface Change {
  id: 'stays' | 'changes' | 'added' | 'fill';
  title: string;
  detail: string;
}

/**
 * What the switch does to a shot, thing by thing, so nobody is surprised by what happened to the mic or to the
 * people behind them. `byHand`: they pick what stays themselves.
 */
export function whatChanges(p: Pick<Project, 'format' | 'songRead'>, byHand = false): Change[] {
  const band = modeOf(p) === 'band';
  return [
    {
      id: 'stays',
      title: 'You, exactly as shot',
      detail: `Your face, clothes, chain, hands and every move. Only the light on you changes. ${byHand ? 'A real mic stays too, when you pick it along with yourself.' : 'A real mic in your hand stays with you.'}`,
    },
    {
      id: 'changes',
      title: 'The place, and anybody behind you',
      detail: `The walls, the floor and the background get made new. So do people in the back: they come out as somebody else, or gone${byHand ? ', unless you pick them too' : ''}.`,
    },
    ...(band ? [{ id: 'added' as const, title: 'The band', detail: "They get built behind you, a little soft, playing along. They're made, not filmed, so they won't hit every drum exactly." }] : []),
    {
      id: 'fill',
      title: 'The small stuff',
      detail: byHand
        ? 'A brush in your hand becomes a mic, a logo goes away, somebody walks out of the shot. Only the part you paint over changes.'
        : 'The mic came out off, a logo has to go, somebody walked by: tap that part after, say what goes there, and only that part changes.',
    },
  ];
}

/** Shot where they are, there's no switch at all. */
export const NOTHING_CHANGES: Change = { id: 'stays', title: 'Everything', detail: 'No switch. Your mic, the room and everybody in it stay how you shot them. The cut, the color and your words go on top.' };

/** The whole thing in one breath, for before the list is opened. */
export const CHANGES_SUMMARY = 'Where you are, nothing changes. Somewhere new, you and your mic stay, and everything behind you gets made new.';
/** The same for the owner, switching it himself. */
export const BY_HAND_SUMMARY = 'Pick yourself and your mic, and both stay just how you shot them. Everything you leave out gets made new, people in the back too.';

type Placed = Pick<Project, 'format' | 'songRead' | 'looks' | 'backgrounds' | 'byHand' | 'follow' | 'crew' | 'room'>;

/** Where the take goes and who's in it with them: theirs, or the room's. Empty until there is one. */
export function placeWords(p: Placed): string {
  if (p.byHand?.words?.trim()) return p.byHand.words.trim();
  const look = p.backgrounds === 'real' ? undefined : Object.values(p.looks).find((l) => l?.prompt)?.prompt;
  const room = roomOf(p);
  const place = room?.place ?? p.format?.custom?.trim() ?? look;
  if (!place) return '';
  const band = (room?.mode ?? modeOf(p)) === 'band' ? ` ${bandWords(bandOf(p))} Soft focus on the band, the artist sharp in front of them.` : '';
  return `${place.replace(/([^.!?])$/, '$1.')}${band}`;
}

/** The words for the switch: the place, the mic and what has to hold still. */
export function switchWords(p: Placed): string {
  const mic = {
    mic: ' The microphone in their hand stays the same.',
    standIn: ' In their hand is a real handheld wired microphone with a plain white square flag, nothing printed on it.',
    nothing: '',
  }[heldOf(p)];
  // Somebody was holding the phone: told it's on a stand, the switch would fight every step they took. On a stand that
  // turns with them it's the turning that has to be there, and nothing else.
  const turns = standFollows(p);
  const moved = !turns && (p.follow ? needsHands(p.follow) : friendFilms(p));
  const camera = turns
    ? 'The camera stands in one spot. If it turns, it turns only the way it was filmed, and the place turns with it and never by itself.'
    : moved
      ? 'The camera moves exactly the way it was filmed, handheld, and the place moves with it.'
      : 'The camera is locked off.';
  // The words say it, and the pictures show it: the finished frame of this take first, then the room with the band in it.
  const shown = p.room && p.room.words === placeWords(p) ? '@Image1 is how this shot looks finished. @Image2 is the same room and the same band: keep those players, their clothes and their instruments. ' : '';
  return `${shown}${(placeWords(p) || 'A place that fits the song').replace(/([^.!?])$/, '$1.')} The artist stays exactly as filmed, performing to the camera, lit by this place.${mic} ${camera} Real camera footage, natural skin, true colors. No text, no logos.`;
}

/** The words for the fill that turns whatever they held into a microphone. */
export const MIC_WORDS =
  'A real handheld wired vocal microphone with a worn black metal grille and a plain white square mic flag with nothing printed on it, held in the same hand, in the same place, at the same angle and moving with it, its black cable hanging down out of the frame. The same light and the same shadows on the fingers.';

/** What to do with each piece, in order. `beat`: the voice comes out of the song first. */
export function handSteps(p: Placed, beat = false): string[] {
  const pick = {
    mic: 'Pick what stays: use Select, tap yourself, then tap the mic. Anybody behind you that you leave out gets replaced.',
    standIn: "Pick what stays: use Select and tap yourself. Leave what's in your hand out, so it turns into the mic in the finished frame.",
    nothing: 'Pick what stays: use Select and tap yourself. Anybody behind you that you leave out gets replaced.',
  }[heldOf(p)];
  return [
    `Get it ready, save it, and put it in the switch.${beat ? ' It goes out with the beat and no vocals, so nobody behind you starts saying your words.' : ''}`,
    pick,
    `Add ${roomShot(p) ? "that take's finished frame as the first reference and your room as the second" : 'the finished frame as the reference'}, paste the switch words, and run it at 1080p.`,
    'Download the MP4 and bring it back. It drops in right where you shot it, with your song, cuts and words on top.',
  ];
}

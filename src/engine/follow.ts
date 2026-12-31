import { bandOf, closeUpsOn, player } from './band';
import { modeOf, presetOf } from './formats';
import { barSec, BROLL_MODEL, brollShots } from './samples';
import { RECORD_FPS, SWITCHX } from './switchx';
import type { BrollIdea, Project, Section, ShotCall, ShownTake, Song } from './types';

// Shooting theirs like a video they showed. The director breaks it down into takes: how long each one runs, how
// close it starts and ends, and which way whoever's holding the phone walks. Laid over the artist's own song,
// each take of the artist is a scene, and a cut to the band or to a thing keeps its place between two of them.
// It's how it's shot that gets followed, never what's in it: the place, the people, the clothes and the story
// are theirs.

/** The longest take one pass of the switch holds, two frames under so rounding never puts one over. */
export const ONE_PASS_SEC = (SWITCHX.maxFrames - 2) / RECORD_FPS;
/** Less than this many bars left of the part isn't a take of its own: the one before it runs on. */
const LEFT_BARS = 0.9;

const round = (n: number) => Math.round(n * 1000) / 1000;
const isArtist = (t: ShownTake) => t.who === 'artist';

/** A take laid on the song, and the cuts that go with it. */
export interface LaidTake {
  start: number;
  end: number;
  take: ShownTake;
  cuts: { start: number; end: number; take: ShownTake }[];
}

/** Whole bars, and never pushed past what one pass holds when it fit in one. */
function barsFor(seconds: number, bar: number): number {
  const bars = Math.max(1, Math.round(seconds / bar));
  return seconds <= ONE_PASS_SEC + 0.3 && bars * bar > ONE_PASS_SEC ? Math.max(1, Math.floor(ONE_PASS_SEC / bar + 1e-6)) : bars;
}

/** How much of this song all of it takes, once around. */
export const runsFor = (song: Song, takes: ShownTake[]): number => round(takes.reduce((sum, t) => sum + barsFor(t.seconds, barSec(song.bpm)) * barSec(song.bpm), 0));

/**
 * The takes over a part of the song, each one whole bars, one after the other until the part's full. A part that's
 * longer than what they showed goes around again; a shorter one stops where it stops. It ends on the artist.
 */
export function layTakes(song: Song, range: { start: number; end: number }, takes: ShownTake[]): LaidTake[] {
  if (!takes.some(isArtist)) return [];
  const bar = barSec(song.bpm);
  const out: LaidTake[] = [];
  // A video that opens on the band: those cuts belong to the first take of the artist.
  let ahead: LaidTake['cuts'] = [];
  let t = range.start;
  for (let i = 0; t < range.end - 0.05 && i < 200; i++) {
    const take = takes[i % takes.length];
    const last = out[out.length - 1];
    // Once around, and only a little left: the last take runs to the end when it still fits in one pass.
    if (last && i % takes.length === 0 && !last.cuts.length && range.end - last.start <= ONE_PASS_SEC) {
      last.end = round(range.end);
      break;
    }
    let end = Math.min(range.end, t + barsFor(take.seconds, bar) * bar);
    if (range.end - end < LEFT_BARS * bar) end = range.end;
    const piece = { start: round(t), end: round(end), take };
    if (isArtist(take)) {
      out.push({ ...piece, start: ahead[0]?.start ?? piece.start, cuts: ahead });
      ahead = [];
    } else if (last) {
      last.end = piece.end;
      // Nothing comes after it: the video ends on the artist, not on a cut.
      if (end < range.end - 0.05) last.cuts.push(piece);
    } else ahead.push(piece);
    t = end;
  }
  // Too short a part to ever get to the artist: it's all them.
  if (!out.length) return [{ start: round(range.start), end: round(range.end), take: takes.find(isArtist)!, cuts: [] }];
  return out;
}

/** The scenes, one for each take, with the song outside the part kept around them. */
export function takeScenes(song: Song, range: { start: number; end: number } | undefined, takes: ShownTake[]): Section[] {
  const part = { start: range?.start ?? 0, end: Math.min(range?.end ?? song.durationSec, song.durationSec) };
  const scenes = layTakes(song, part, takes).map((x, i): Section => ({ id: `scene-${i + 1}`, kind: 'verse', label: `Scene ${i + 1}`, start: x.start, end: x.end, scene: true }));
  return [
    ...(part.start > 0.05 ? [{ id: 'before', kind: 'intro', label: 'Before', start: 0, end: round(part.start) } satisfies Section] : []),
    ...scenes,
    ...(part.end < song.durationSec - 0.05 ? [{ id: 'after', kind: 'outro', label: 'After', start: round(part.end), end: round(song.durationSec) } satisfies Section] : []),
  ];
}

const FROM_IT = 'The way they shot it in the video you showed me.';

/** Each scene's shot: where the phone starts, what it does, and what's said to whoever's holding it. */
export function takeCalls(song: Song, range: { start: number; end: number } | undefined, takes: ShownTake[]): Record<string, ShotCall> {
  const part = { start: range?.start ?? 0, end: Math.min(range?.end ?? song.durationSec, song.durationSec) };
  return Object.fromEntries(layTakes(song, part, takes).map(({ take }, i) => [`scene-${i + 1}`, { framing: take.from, move: take.move, say: take.say, ...(take.to !== take.from ? { to: take.to } : {}), by: 'director', why: FROM_IT } satisfies ShotCall]));
}

const partOf = (p: Project) => ({ start: p.range?.start ?? 0, end: p.range?.end ?? p.song?.durationSec ?? 0 });

/** Where the cuts away from the artist go. */
export const cutsOf = (p: Project): LaidTake['cuts'] => (p.follow && p.song ? layTakes(p.song, partOf(p), p.follow).flatMap((x) => x.cuts) : []);

/** How much of it the part they picked has room for: their own takes that fit, out of how many, and the seconds of this song all of it runs. */
export function fitOf(p: Project): { takes: number; of: number; seconds: number } | undefined {
  if (!p.follow || !p.song) return undefined;
  const of = p.follow.filter(isArtist).length;
  return { takes: Math.min(of, layTakes(p.song, partOf(p), p.follow).length), of, seconds: runsFor(p.song, p.follow) };
}

/** Theirs is laid out like the one that's up, and not like another they showed before it. */
export const follows = (p: Pick<Project, 'follow' | 'shown'>): boolean => !!p.follow && JSON.stringify(p.follow) === JSON.stringify(p.shown?.takes);

/** A video that lets its takes run isn't one that shakes on every snare. */
export function runsLong(takes: ShownTake[]): boolean {
  const mine = takes.filter(isArtist);
  return mine.length > 0 && mine.reduce((sum, t) => sum + t.seconds, 0) / mine.length >= 6;
}

/** The phone goes somewhere while they perform, so somebody has to be holding it. */
export const needsHands = (takes: ShownTake[]): boolean => takes.some((t) => isArtist(t) && t.move !== 'still');

/**
 * The cuts, as cutaways that stay where the takes put them. In a band it's whoever was playing in that cut, or the
 * next one in the band that hasn't been seen. Anywhere else it's what the artist asked for first, then the director's
 * own ideas, in order. Their own footage goes where it went before.
 */
export function pinCuts(p: Project): Project {
  const cuts = cutsOf(p);
  if (!p.follow || p.broll.approved) return p;
  const band = modeOf(p) === 'band';
  const asked = (i: BrollIdea) => !!(i.fromInbox || i.mine);
  const theirs = p.broll.ideas.filter((i) => i.clipId || (band && asked(i)));
  const rest = p.broll.ideas.filter((i) => !theirs.includes(i) && !i.id.startsWith('band-'));
  const mine = [...rest.filter(asked), ...rest.filter((i) => !asked(i))];
  const place = (c: LaidTake['cuts'][number]) => ({ at: c.start, durationSec: round(c.end - c.start), pin: true, keep: !band || closeUpsOn(p) });
  if (band) {
    const players = bandOf(p);
    const room = presetOf(p)?.room;
    let turn = 0;
    const ideas = cuts.map((c, k): BrollIdea => {
      const id = c.take.player && players.includes(c.take.player) ? c.take.player : players[turn++ % players.length];
      const who = player(id);
      return { id: `band-${id}-${k + 1}`, lyric: `Your band: ${who.name.toLowerCase().replace('dj', 'DJ')}`, shot: `${who.hands}${room ? `, ${room}` : ''}. Hands and instrument only, no faces. Shallow focus, handheld, in time with the beat`, status: 'idea', model: BROLL_MODEL, ...place(c) };
    });
    return { ...p, broll: { ...p.broll, ideas: [...theirs, ...ideas] } };
  }
  const shots = brollShots(p.vibe);
  const ideas = cuts.map((c, k): BrollIdea => ({ ...(mine[k] ?? { id: `cut-${k + 1}`, lyric: 'Between two takes of you', shot: shots[k % shots.length], status: 'idea', model: BROLL_MODEL }), ...place(c), bumped: undefined }));
  // More asked for than it has places: the ones over still get one of their own.
  const over = mine.slice(cuts.length).filter(asked);
  return { ...p, broll: { ...p.broll, ideas: [...theirs, ...ideas, ...over] } };
}

// ---------- In words ----------

const SECONDS = (n: number) => (n < 1.5 ? '1 second' : `${Math.round(n)} seconds`);

/** Said to whoever's holding the phone, turned around for the artist: "their face" is your face. */
export function toYou(say: string): string {
  return say
    .replace(/\b(they|them|the artist) (are|were)\b/gi, (_, __, be: string) => `you ${be}`)
    .replace(/\bthey're\b/gi, "you're")
    .replace(/\btheir\b/gi, 'your')
    .replace(/\bthemselves\b/gi, 'yourself')
    .replace(/\b(they|them|the artist)\b/gi, 'you')
    .replace(/(^|[.!?]\s+)(you|your)/g, (_, before: string, word: string) => `${before}${word[0].toUpperCase()}${word.slice(1)}`);
}

export interface TakeLine {
  /** Counts the takes of the artist. A cut has none. */
  n?: number;
  seconds: string;
  say: string;
}

/** What there is to shoot, a line each, the way the director would hand it over. */
export function takeLines(takes: ShownTake[]): TakeLine[] {
  let n = 0;
  return takes.map((t) =>
    isArtist(t)
      ? { n: ++n, seconds: SECONDS(t.seconds), say: toYou(t.say) }
      : { seconds: SECONDS(t.seconds), say: t.who === 'else' ? 'Cut away from you.' : `Cut to the ${t.player ? player(t.player).name.toLowerCase().replace('dj', 'DJ') : 'people around you'}.` },
  );
}

/** "4 takes of you, 3 cuts to the band." */
export function takesTitle(takes: ShownTake[]): string {
  const you = takes.filter(isArtist).length;
  const people = takes.filter((t) => t.who === 'people').length;
  const things = takes.length - you - people;
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const cuts = [people ? `${n(people, 'cut')} to the ${takes.some((t) => t.player) ? 'band' : 'people around you'}` : '', things ? `${n(things, 'cutaway')}` : ''].filter(Boolean);
  return [`${n(you, 'take')} of you`, ...cuts].join(', ');
}

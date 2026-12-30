import { videoRange } from './actions';
import { linesFromHeard, type HeardLine } from './songread';
import type { LyricLine, LyricWord, Project, Song } from './types';

// The words on the screen, for one part of the song: what's sung in it, a line a line, and fixing them when
// they were heard wrong. A line keeps its place in the song whatever happens to its words.

export interface Stretch {
  start: number;
  end: number;
}

/** What gets sent to be listened to, at the most: the studio takes 36 seconds (`MAX_PART_SEC` in server/src/songread.mjs). */
const MOST_HEARD_SEC = 35;
/** The bars before a hook say more about it than the ones after. */
const BEFORE_SEC = 10;
const AFTER_SEC = 4;

/**
 * The part with some of the song around it, for whoever's listening: a bar's easier to follow after the ones before
 * it, and it takes a few to hear what they rhyme on.
 */
export function around(over: Stretch, durationSec: number): Stretch {
  const room = Math.max(0, MOST_HEARD_SEC - (over.end - over.start));
  const before = Math.min(BEFORE_SEC, over.start, (room * BEFORE_SEC) / (BEFORE_SEC + AFTER_SEC));
  const after = Math.max(0, Math.min(AFTER_SEC, durationSec - over.end, room - before));
  return { start: round(over.start - before), end: round(over.end + after) };
}

/** What's sung in a stretch, one line of it. `or`: what else it could be saying, until the artist's been over it. */
export interface SungLine extends Stretch {
  text: string;
  words: LyricWord[];
  or?: string[];
}

/** A word that starts right on a cut belongs to what comes after it. */
export const EARLY = 0.08;
/** The longest line that fits a phone's screen, and the most of them in one part. */
const LONGEST_LINE = 140;
const MOST_LINES = 40;
/** Typed in with nothing to go by, a word takes about this long to say. */
const WORD_SEC = 0.45;

const round = (n: number) => Math.round(n * 1000) / 1000;
const within = (w: LyricWord, s: Stretch) => w.t >= s.start - EARLY && w.t < s.end - EARLY;

/** A stretch of the song, a line a line. A line that's cut off by where it starts is only what's left of it. */
export function linesOver(song: Song, over: Stretch): SungLine[] {
  return song.lyrics.flatMap((l) => {
    const words = l.words.filter((w) => within(w, over));
    // What else it could be is of all of it.
    const or = words.length === l.words.length && l.or?.length ? { or: l.or } : {};
    return words.length ? [{ words, text: words.map((w) => w.text).join(' '), start: words[0].t, end: words[words.length - 1].t, ...or }] : [];
  });
}

/** The words of this video. */
export const videoLines = (p: Project): SungLine[] => (p.song ? linesOver(p.song, videoRange(p)) : []);

/** Whether the words of this part are right already: listened to up close, or fixed by the artist. */
export const knownOver = (song: Song, over: Stretch): boolean => !!song.known?.some((k) => k.start <= over.start + 0.3 && k.end >= over.end - 0.3);

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, LONGEST_LINE);

/** Puts lines in place of what's sung over a stretch, except the words `keep` says are right. The rest of the song keeps what it had. */
function replaceOver(song: Song, over: Stretch, mine: LyricLine[], keep: (t: number) => boolean = () => false): Song {
  const others = song.lyrics.flatMap((l) => {
    // A line that runs into this part from before it keeps its start.
    const words = l.words.filter((w) => !within(w, over) || keep(w.t));
    return words.length === l.words.length ? [l] : words.length ? [{ sectionId: l.sectionId, words }] : [];
  });
  const lyrics = [...others, ...mine].sort((a, b) => (a.words[0]?.t ?? 0) - (b.words[0]?.t ?? 0));
  const known = [...(song.known ?? []).filter((k) => !(k.start >= over.start - 0.05 && k.end <= over.end + 0.05)), { start: round(over.start), end: round(over.end) }];
  return { ...song, lyrics, known };
}

const sectionAt = (song: Song, t: number) => song.sections.find((s) => t < s.end)?.id ?? song.sections[song.sections.length - 1]?.id ?? '';

/**
 * The words of a stretch, typed or fixed by the artist, one line each. As many lines as were heard: each one stays
 * where it was sung, a fixed word stays on its beat, and an empty one goes away. Any other number of them is spread
 * over the part, which is close enough to read along. Undefined when that's what it says already.
 */
export function rewrite(song: Song, over: Stretch, typed: string[]): Song | undefined {
  const before = linesOver(song, over);
  const said = typed.slice(0, MOST_LINES).map(tidy);
  const same = before.length > 0 && said.length === before.length;
  if (same ? said.every((text, i) => text === before[i].text) : !before.length && !said.some(Boolean)) return undefined;
  if (same) {
    const mine = before.flatMap((l, i): LyricLine[] => {
      const words = said[i].split(' ').filter(Boolean);
      if (!words.length) return [];
      const at = { sectionId: sectionAt(song, l.start) };
      // One word for another: every beat stays where it was.
      if (words.length === l.words.length) return [{ ...at, words: words.map((text, j) => ({ text, t: l.words[j].t })) }];
      const next = before[i + 1]?.start ?? over.end;
      const span = Math.max(0.2, Math.min(next - l.start, Math.max(l.end - l.start + WORD_SEC, words.length * 0.2), words.length * WORD_SEC));
      return [{ ...at, words: words.map((text, j) => ({ text, t: round(l.start + (span * j) / words.length) })) }];
    });
    return replaceOver(song, over, mine);
  }
  const lines = said.map((l) => l.split(' ').filter(Boolean)).filter((l) => l.length);
  const total = lines.reduce((n, l) => n + l.length, 0);
  let along = 0;
  const mine = lines.map((words): LyricLine => {
    const start = over.start + (along / total) * (over.end - over.start);
    const end = over.start + ((along + words.length - 1) / total) * (over.end - over.start);
    along += words.length;
    const step = words.length > 1 ? Math.max(0.05, (end - start) / (words.length - 1)) : 0;
    return { sectionId: sectionAt(song, start), words: words.map((text, j) => ({ text, t: round(start + j * step) })) };
  });
  return replaceOver(song, over, mine);
}

/** The artist's been over the words of a stretch: whatever's on the screen is what they say. */
export function goneOver(song: Song, over: Stretch): Song {
  if (!linesOver(song, over).some((l) => l.or)) return song;
  return { ...song, lyrics: song.lyrics.map((l) => (l.or && l.words.some((w) => within(w, over)) ? { sectionId: l.sectionId, words: l.words } : l)) };
}

const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/ing$/, 'in');

/**
 * What changes when a line is heard another way: only the words that aren't the same, which is all somebody has to read
 * to know whether that's it.
 */
export function swapFor(line: string, other: string): string {
  const [was, is] = [line, other].map((t) => t.split(' ').filter(Boolean));
  const most = Math.min(was.length, is.length);
  let head = 0;
  while (head < most && bare(was[head]) === bare(is[head])) head++;
  let tail = 0;
  while (tail < most - head && bare(was[was.length - 1 - tail]) === bare(is[is.length - 1 - tail])) tail++;
  return is.slice(head, is.length - tail).join(' ') || other;
}

/** The other ways to hear a line that's up as `now`, each as what it'd change. The way it was heard first is one too. */
export function swapsFor(heard: { text: string; or?: string[] }, now: string): { to: string; swap: string }[] {
  const all = [heard.text, ...(heard.or ?? [])];
  // Typed by hand, it's not one of them anymore, and they know better.
  if (!heard.or?.length || !all.includes(now)) return [];
  const swaps = all.filter((to) => to !== now).map((to) => ({ to, swap: swapFor(now, to) }));
  return swaps.filter((s, i) => swaps.findIndex((x) => x.swap.toLowerCase() === s.swap.toLowerCase()) === i);
}

/** Whether what's sung at this moment is right already. */
const sure = (song: Song) => (t: number) => !!song.known?.some((k) => t >= k.start - EARLY && t < k.end - EARLY);

/** What was heard, listening to this one part up close. Where the hook next to it was gone over already, or fixed by the artist, that stays. */
export function heardOver(song: Song, over: Stretch, heard: HeardLine[]): Song {
  const right = sure(song);
  return replaceOver(song, over, linesFromHeard({ ...song, durationSec: over.end }, heard.filter((h) => !right(h.start))), right);
}

/** The whole song was heard: its words, except where they're right already. */
export function heardAll(song: Song, heard: HeardLine[]): LyricLine[] {
  if (!song.known?.length) return song.lyrics.length ? song.lyrics : linesFromHeard(song, heard);
  const right = sure(song);
  const mine = song.lyrics.filter((l) => l.words.some((w) => right(w.t)));
  // Words outside those parts were there before anybody listened: they're the artist's own.
  if (song.lyrics.length > mine.length) return song.lyrics;
  const others = linesFromHeard(song, heard).filter((l) => !l.words.some((w) => right(w.t)));
  return [...mine, ...others].sort((a, b) => a.words[0].t - b.words[0].t);
}

// ---------- On a video ----------

/** Somebody's listening to this video's part right now. */
export function startPartRead(p: Project): Project {
  return p.partRead === 'reading' ? p : { ...p, partRead: 'reading' };
}

/** What was sung in it. A part that's been moved since isn't this one anymore. */
export function setPartWords(p: Project, over: Stretch, heard: HeardLine[]): Project {
  if (!p.song) return p;
  return { ...p, partRead: undefined, song: heardOver(p.song, over, heard) };
}

export function partReadFailed(p: Project): Project {
  return { ...p, partRead: 'failed' };
}

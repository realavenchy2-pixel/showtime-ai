import { videoRange } from './actions';
import { energyIn } from './energy';
import { buildCues } from './fx';
import { cleanPlay } from './game';
import { quickPart } from './quickstart';
import { barSec } from './samples';
import type { AnimePlan, AnimeShot, AnimeStyleId, FxCue, FxPlan, GameActionId, GameCityId, LyricLine, Project, Song } from './types';

// Anime snippets: a part of the song, original action drawn to its words, cut on the beat. No camera. The
// director writes it, the studio draws one hero and a frame for each shot, and each frame moves for as long
// as it's on screen. This is what gets decided here: where the shots cut, whose words go with which, and
// what's still to be made. live/anime.ts does the making.

export const ANIME_SECONDS = [15, 30] as const;

export const ANIME_STYLES: { id: AnimeStyleId; name: string; feel: string }[] = [
  { id: 'gloss', name: 'Big budget', feel: 'Clean lines, glowing light, huge effects' },
  { id: 'game', name: 'Video game', feel: 'Open world city, missions, chases' },
  { id: 'cel', name: 'Hand painted', feel: 'Hard shadows and film grain, like an old tape' },
  { id: 'ink', name: 'Ink', feel: 'Black and white brush with one hit of red' },
  { id: 'neon', name: 'Neon city', feel: 'Rain, reflections, pink and blue light' },
];

/** What it's called and how it gets made, in the words that fit: drawn, or built like a game. */
export interface AnimeTalk {
  name: string;
  short: string;
  make: string;
  making: string;
  made: string;
  picture: string;
}

const DRAWN: AnimeTalk = { name: 'Anime snippet', short: 'anime', make: 'Draw it', making: 'Drawing', made: 'drawn', picture: 'drawing' };
const BUILT: AnimeTalk = { name: 'Video game', short: 'mission', make: 'Build it', making: 'Building', made: 'built', picture: 'scene' };

export const animeTalk = (style: AnimeStyleId | undefined): AnimeTalk => (style === 'game' ? BUILT : DRAWN);

/** Drawn action moves on twos: twelve drawings a second under a camera that moves on every frame. */
export const ANIME_FPS = 12;

/** A shot runs about this long: long enough to read, short enough that the drawing holds. */
const SHOT_SEC = 2.6;
const MOST_SHOTS = 10;
const FEWEST_SHOTS = 4;
/** A word that starts right on a cut belongs to the shot after it. */
const EARLY = 0.08;

const round = (n: number) => Math.round(n * 1000) / 1000;
/** The nearest spot on the song's own grid, `unit` seconds apart from the first downbeat. */
const onGrid = (song: Song, t: number, unit: number) => song.downbeatSec + Math.round((t - song.downbeatSec) / unit) * unit;

/** The part of the song it covers: whole bars, starting right on a downbeat so every cut can land on one. */
export const animePart = (song: Song, seconds: number, from?: number) => quickPart(song, from, seconds);

/**
 * Where the shots cut: always on a downbeat, or on the half bar when the song's slow. The first and the last
 * run longest, to open on something and land on something, and the rest move.
 */
export function animeSlots(song: Song, range: { start: number; end: number }): { start: number; end: number }[] {
  const bar = barSec(song.bpm);
  const length = range.end - range.start;
  const bars = Math.max(1, Math.round(length / bar));
  const want = Math.min(MOST_SHOTS, Math.max(FEWEST_SHOTS, Math.round(length / SHOT_SEC)));
  const [unit, units] = bars >= want ? [bar, bars] : [bar / 2, bars * 2];
  const count = Math.min(want, units);
  const lengths: number[] = Array(count).fill(Math.floor(units / count));
  const inside = Array.from({ length: Math.max(0, count - 2) }, (_, i) => i + 1);
  // What's left over goes to the last one, then the first, then every other one in between.
  const order = [...new Set([count - 1, 0, ...inside.filter((i) => i % 2 === 0), ...inside.filter((i) => i % 2 === 1)])];
  order.slice(0, units % count).forEach((i) => (lengths[i] += 1));
  let along = 0;
  const cuts = [range.start, ...lengths.slice(0, -1).map((n) => onGrid(song, range.start + (along += n) * unit, unit)), range.end].map(round);
  return lengths.map((_, i) => ({ start: cuts[i], end: cuts[i + 1] }));
}

/** The words sung in a stretch of the song. */
export function wordsIn(song: Song, start: number, end: number): string {
  return song.lyrics
    .flatMap((l) => l.words)
    .filter((w) => w.t >= start - EARLY && w.t < end - EARLY)
    .map((w) => w.text)
    .join(' ')
    .trim();
}

// ---------- Setting it up ----------

/** Punches, shakes and flashes on the beat, and the words. No color: the drawing already has its own. */
const ANIME_FX: FxPlan = {
  pack: 'trapHype',
  intensity: 'Hype',
  effects: { punchIn: true, shake: true, flash: true, rgbSplit: false, glitch: false, vhs: false, stutter: false, kineticLyrics: true, textBehind: false, glowOutline: false },
};

let counter = 0;
const uid = () => `anime-${Date.now().toString(36)}${(counter += 1).toString(36)}`;

/** The shots laid out on this part of the song, with nothing in them yet. */
function layOut(p: Project): AnimeShot[] {
  const song = p.song!;
  return animeSlots(song, videoRange(p)).map((slot) => ({ id: uid(), ...slot, line: wordsIn(song, slot.start, slot.end) || undefined, beat: '', frame: '', motion: '', camera: '' }));
}

/** Turns a new project into an anime snippet of the part they picked, or the strongest one. */
export function startAnime(p: Project, input: { from?: number; seconds?: number; style?: AnimeStyleId; city?: GameCityId; ride?: string; action?: GameActionId; radio?: AnimePlan['radio'] } = {}): Project {
  const song = p.song;
  if (!song || p.takes.length || p.clips.length) return p;
  const seconds = input.seconds ?? ANIME_SECONDS[0];
  const range = animePart(song, seconds, input.from);
  const next: Project = {
    ...p,
    job: undefined,
    range,
    partPicked: true,
    length: 'snippet',
    cameraLook: 'natural',
    fx: ANIME_FX,
    broll: { ideas: [], approved: false },
    anime: { style: input.style ?? p.anime?.style ?? 'gloss', city: input.city ?? p.anime?.city, ride: input.ride ?? p.anime?.ride, action: input.action ?? p.anime?.action, radio: input.radio ?? p.anime?.radio, seconds, hero: p.anime?.hero ?? { who: 'made' }, idea: p.anime?.idea, shots: [] },
  };
  return { ...next, anime: { ...next.anime!, shots: layOut(next) } };
}

const edit = (p: Project, patch: Partial<AnimePlan>): Project => (p.anime ? { ...p, anime: { ...p.anime, ...patch } } : p);
const editShot = (p: Project, id: string, change: (s: AnimeShot) => AnimeShot): Project => (p.anime ? edit(p, { shots: p.anime.shots.map((s) => (s.id === id ? change(s) : s)) }) : p);

/** Something's been drawn, so what it's drawn from is settled, and it's paid for. */
export const animeStarted = (a: AnimePlan): boolean => !!a.begun;
/** The storyboard's written. */
export const animeWritten = (a: AnimePlan): boolean => a.shots.length > 0 && a.shots.every((s) => !!s.frame);
/** This one's ready to be seen: it moves, or they kept it still. */
export const shotDone = (s: AnimeShot): boolean => !!s.clip || (!!s.held && !!s.art);

const RIDE_MAX = 160;
/** Style, length, hero and idea: open until something's been drawn from them. `action` is nonstop action of that kind, and `null` goes by the words again. */
export function setAnimeSetup(p: Project, patch: { style?: AnimeStyleId; city?: GameCityId; ride?: string; action?: GameActionId | null; seconds?: number; from?: number; idea?: string; who?: 'made' | 'me'; asked?: string; photoId?: string | null; mine?: boolean }): Project {
  const a = p.anime;
  if (!a || !p.song || a.writing || animeStarted(a)) return p;
  const moved = patch.seconds !== undefined || patch.from !== undefined;
  const next = moved ? startAnime(p, { from: patch.from ?? videoRange(p).start, seconds: patch.seconds ?? a.seconds, style: a.style }) : p;
  const hero = {
    ...a.hero,
    error: undefined,
    who: patch.who ?? a.hero.who,
    asked: patch.asked !== undefined ? patch.asked.slice(0, 400) : a.hero.asked,
    photoId: patch.photoId === null ? undefined : (patch.photoId ?? a.hero.photoId),
    // Another photo is another promise.
    mine: patch.photoId !== undefined ? undefined : (patch.mine ?? a.hero.mine),
  };
  return edit(next, { style: patch.style ?? a.style, city: patch.city ?? a.city, ride: patch.ride !== undefined ? patch.ride.slice(0, RIDE_MAX) : a.ride, action: patch.action === null ? undefined : (patch.action ?? a.action), idea: patch.idea !== undefined ? patch.idea.slice(0, 600) : a.idea, hero });
}

/** What's still missing before it can be written, in their words. The rest is up to the director. */
export function animeNeeds(a: AnimePlan): string | undefined {
  if (a.hero.who !== 'me') return undefined;
  if (!a.hero.photoId) return 'Add your photo first, or let me make up the hero.';
  return a.hero.mine ? undefined : "Check the box under your photo first.";
}

/** Back to the setup from the storyboard, with everything they'd put in still there. */
export function rethinkAnime(p: Project): Project {
  const a = p.anime;
  if (!a || a.writing || animeStarted(a)) return p;
  return edit(p, { title: undefined, world: undefined, note: undefined, error: undefined, hero: { ...a.hero, look: undefined, error: undefined, tries: undefined, second: undefined }, shots: layOut(p) });
}

/** What's sung in this part, a line a line. */
function partLines(p: Project): { text: string; start: number; end: number }[] {
  if (!p.song) return [];
  const range = videoRange(p);
  return p.song.lyrics.flatMap((l) => {
    const words = l.words.filter((w) => w.t >= range.start - EARLY && w.t < range.end - EARLY);
    return words.length ? [{ text: words.map((w) => w.text).join(' '), start: words[0].t, end: words[words.length - 1].t }] : [];
  });
}

export const animeWords = (p: Project): string => partLines(p).map((l) => l.text).join('\n');

/**
 * The words in this part, typed or fixed by the artist, a line a line. Fixing a word in lines that were heard
 * keeps each line where it was sung; new lines are spread over the part evenly, which is close enough to put
 * each one with its shot and on screen.
 */
export function setAnimeWords(p: Project, text: string): Project {
  const song = p.song;
  if (!p.anime || !song || p.anime.writing || animeStarted(p.anime)) return p;
  const typed = text.split('\n').map((l) => l.trim().split(/\s+/).filter(Boolean)).filter((l) => l.length).slice(0, 40);
  if (typed.map((l) => l.join(' ')).join('\n') === animeWords(p)) return p;
  const range = videoRange(p);
  const before = partLines(p);
  const same = before.length === typed.length;
  const total = typed.reduce((n, l) => n + l.length, 0);
  let said = 0;
  const mine: LyricLine[] = typed.map((words, i) => {
    const [start, end] = same ? [before[i].start, before[i].end] : [range.start + (said / total) * (range.end - range.start), range.start + ((said + words.length - 1) / total) * (range.end - range.start)];
    said += words.length;
    const step = words.length > 1 ? Math.max(0.05, (end - start) / (words.length - 1)) : 0;
    return { sectionId: song.sections.find((s) => start < s.end)?.id ?? song.sections[0]?.id ?? '', words: words.map((w, j) => ({ text: w, t: round(start + j * step) })) };
  });
  // The rest of the song keeps the words it had.
  const others = song.lyrics.filter((l) => !l.words.some((w) => w.t >= range.start - EARLY && w.t < range.end - EARLY));
  const lyrics = [...others, ...mine].sort((a, b) => (a.words[0]?.t ?? 0) - (b.words[0]?.t ?? 0));
  return relineAnime({ ...p, song: { ...song, lyrics } });
}

/** The song's words came in, or changed: each shot gets the ones that are sung over it. */
export function relineAnime(p: Project): Project {
  if (!p.anime || !p.song) return p;
  const song = p.song;
  return edit(p, { shots: p.anime.shots.map((s) => ({ ...s, line: wordsIn(song, s.start, s.end) || undefined })) });
}

/** The words on screen, on or off. */
export function setAnimeLyrics(p: Project, on: boolean): Project {
  if (!p.anime || p.job || !!p.fx.effects.kineticLyrics === on) return p;
  // It's a different video now: the next save is the next version.
  return finish({ ...reopen(p), fx: { ...p.fx, effects: { ...p.fx.effects, kineticLyrics: on } } });
}

/** The game's screen over a game snippet, on or off. */
export function setGameScreen(p: Project, on: boolean): Project {
  if (p.anime?.style !== 'game' || p.job || (p.anime.hud !== false) === on) return p;
  return finish(edit(reopen(p), { hud: on }));
}

const RADIO_MAX = 48;
/** How the song reads on the radio in a game. An uploaded file is hardly ever called what the song is. */
export function setGameRadio(p: Project, patch: { song?: string; artist?: string }): Project {
  const a = p.anime;
  if (a?.style !== 'game' || p.job) return p;
  const tidy = (x: string | undefined) => x?.replace(/\s+/g, ' ').trim().slice(0, RADIO_MAX).trim() || undefined;
  const song = 'song' in patch ? tidy(patch.song) : a.radio?.song;
  const artist = 'artist' in patch ? tidy(patch.artist) : a.radio?.artist;
  if (song === a.radio?.song && artist === a.radio?.artist) return p;
  return finish(edit(reopen(p), { radio: { song, artist } }));
}

// ---------- The storyboard ----------

type Written = Pick<AnimeShot, 'beat' | 'frame' | 'motion' | 'camera' | 'play'>;

/** A shot the way the director wrote it. In a game it comes with what's being played. */
const asWritten = (a: AnimePlan, { beat, frame, motion, camera, play }: Written): Written => ({ beat, frame, motion, camera, play: a.style === 'game' ? cleanPlay(play) : undefined });

/** Nonstop action instead of a story from the words. Only a game has it. */
export const actionOf = (a: AnimePlan): GameActionId | undefined => (a.style === 'game' ? a.action : undefined);

/** What the director writes from. */
export function boardAsk(p: Project) {
  const a = p.anime!;
  const song = p.song!;
  const read = p.songRead;
  return {
    style: a.style,
    city: a.style === 'game' ? a.city : undefined,
    ride: (a.style === 'game' && a.ride?.trim()) || undefined,
    action: actionOf(a),
    idea: a.idea?.trim() || undefined,
    heroAsk: a.hero.asked?.trim() || undefined,
    song: {
      title: song.title,
      bpm: Math.round(song.bpm),
      genre: read?.genres?.[0],
      moods: read?.moods?.map((m) => m.name),
      themes: read?.themes,
      words: song.lyrics.map((l) => l.words.map((w) => w.text).join(' ')).join(' / ').slice(0, 2400) || undefined,
    },
    shots: a.shots.map((s) => ({ seconds: Math.round((s.end - s.start) * 10) / 10, energy: energyIn(song, s.start, s.end), line: s.line })),
  };
}

export const animeWriting = (p: Project): Project => edit(p, { writing: true, goal: 'board', error: undefined });
export const animeWriteFailed = (p: Project, why: string): Project => edit(p, { writing: undefined, goal: undefined, error: why });
/** See the pictures first, or have each one move as soon as it's in. */
export const seePicturesFirst = (p: Project, on: boolean): Project => (p.anime && !!p.anime.picturesFirst !== on ? edit(p, { picturesFirst: on || undefined }) : p);
/** What they're waiting on now, or nothing. */
export const animeAims = (p: Project, goal: AnimePlan['goal']): Project => (p.anime && p.anime.goal !== goal ? edit(p, { goal }) : p);

export function setAnimeBoard(p: Project, out: { title: string; hero: string; world: string; note: string; shots: Written[]; photoProblem?: string }): Project {
  const a = p.anime;
  if (!a || out.shots.length < a.shots.length) return p;
  // A photo that can't be used is let go of: the hero on the board is one the director made up.
  const hero = { ...a.hero, look: out.hero, error: out.photoProblem || undefined, ...(out.photoProblem ? { who: 'made' as const, photoId: undefined } : {}) };
  return edit(p, { writing: undefined, goal: undefined, boards: (a.boards ?? 0) + 1, error: undefined, title: out.title, world: out.world, note: out.note, hero, shots: a.shots.map((s, i) => ({ ...s, ...asWritten(a, out.shots[i]), error: undefined })) });
}

// ---------- The drawings and the motion ----------

const cleared = { clip: undefined, held: undefined, remoteId: undefined, making: undefined, error: undefined } as const;

export const heroMaking = (p: Project): Project => (p.anime ? edit(p, { hero: { ...p.anime.hero, making: true, error: undefined } }) : p);
export const heroDrawn = (p: Project, art: { mediaId: string; thumb?: string }): Project => (p.anime ? edit(p, { begun: true, error: undefined, hero: { ...p.anime.hero, art, making: undefined, error: undefined } }) : p);
export const heroFailed = (p: Project, why: string): Project => (p.anime ? edit(p, { hero: { ...p.anime.hero, making: undefined, error: why, tries: (p.anime.hero.tries ?? 0) + 1, second: !p.anime.hero.second } }) : p);

/** A redo that didn't get back to where the shot was: the one it was replacing is still good. */
function fallBack(s: AnimeShot): AnimeShot {
  const { before } = s;
  if (!before || (before.clip || before.held ? s.clip || s.held : s.art)) return s;
  return { ...s, ...before, before: undefined };
}

/** Everything stopped before it was made: no credits, or the studio's done for today. `why` is said once, not on every shot. */
export function animeStopped(p: Project, why?: string): Project {
  const a = p.anime;
  if (!a) return p;
  const waiting = (s: AnimeShot) => !!s.making && !(s.making === 'clip' && s.remoteId);
  return finish(
    edit(p, {
      writing: undefined,
      goal: undefined,
      error: why,
      hero: { ...a.hero, making: undefined },
      shots: a.shots.map((s) => (waiting(s) ? { ...fallBack(s), making: undefined, remoteId: undefined } : s)),
    }),
  );
}

/** A different hero: every drawing had the old one in it, so they all go again. `said`: what should be different. */
export function redoHero(p: Project, said?: string): Project {
  const a = p.anime;
  if (!a) return p;
  const change = said?.replace(/\s+/g, ' ').trim().slice(0, 240);
  const shots = a.shots.map((s) => ({ ...s, ...cleared, art: undefined, before: undefined, second: undefined, tries: (s.tries ?? 0) + 1 }));
  return edit(reopen(p), { error: undefined, hero: { ...a.hero, ...(change ? { look: `${a.hero.look ?? ''} Different this time: ${change}`.trim() } : {}), art: undefined, making: undefined, error: undefined, tries: (a.hero.tries ?? 0) + 1, second: change ? undefined : !a.hero.second }, shots });
}

/** This shot is on its way to being something else. */
export const shotMaking = (p: Project, id: string, making: AnimeShot['making']): Project => editShot(edit(p, { error: undefined }), id, (s) => ({ ...s, making, remoteId: undefined, error: undefined }));

/** What a shot is, to go back to if they liked it better. */
const asItIs = ({ beat, frame, motion, camera, play, art, clip, held }: AnimeShot): NonNullable<AnimeShot['before']> => ({ beat, frame, motion, camera, play, art, clip, held });

/** Makes one shot again from the same words: its drawing (and so its motion), or the motion alone. */
export function redoShotOf(p: Project, id: string, what: 'art' | 'clip'): Project {
  return editShot(reopen(p), id, (s) => ({ ...s, ...(s.art ? { before: asItIs(s) } : {}), ...cleared, ...(what === 'art' ? { art: undefined } : {}), tries: (s.tries ?? 0) + 1, second: s.second === what ? undefined : what }));
}

/** New words for one shot. What was drawn is of the old ones. */
export function shotWritten(p: Project, id: string, written: Written): Project {
  if (!p.anime) return p;
  const now = asWritten(p.anime, written);
  return editShot(reopen(p), id, (s) => ({ ...s, ...(s.art ? { before: asItIs(s) } : {}), ...cleared, art: undefined, ...now, tries: (s.tries ?? 0) + 1, second: undefined }));
}

export const shotDrawn = (p: Project, id: string, art: { mediaId: string; thumb?: string }): Project => editShot(p, id, (s) => ({ ...s, ...cleared, art }));
export const shotStarted = (p: Project, id: string, remoteId: string): Project => editShot(p, id, (s) => ({ ...s, remoteId, making: 'clip', error: undefined }));

/** A shot's moving. With all of them in, it's a finished edit, ready to save. */
export const shotMoved = (p: Project, id: string, clip: { mediaId: string; url?: string }): Project => finish(editShot(p, id, (s) => ({ ...s, ...cleared, clip })));

/** The drawing stays a drawing: it gets a slow push instead of moving. */
export const holdShot = (p: Project, id: string): Project => finish(editShot(p, id, (s) => (s.art && !s.making ? { ...s, ...cleared, held: true } : s)));

/** It came back with nothing. The one from before, if there was one, is still there. */
export const shotFailed = (p: Project, id: string, why: string): Project =>
  finish(editShot(p, id, (s) => ({ ...fallBack(s), making: undefined, remoteId: undefined, error: why, tries: (s.tries ?? 0) + 1, second: s.making === 'art' && s.second !== 'art' ? 'art' : undefined })));

/** Back to the one before the last redo. Doing it again brings the new one back. */
export function swapShot(p: Project, id: string): Project {
  const shot = p.anime?.shots.find((s) => s.id === id);
  if (!shot?.before || shot.making) return p;
  return finish(editShot(reopen(p), id, (s) => ({ ...s, ...cleared, ...s.before!, before: asItIs(s) })));
}

/** It's being changed after it was finished: the next save is the next version. */
function reopen(p: Project): Project {
  return p.final.locked && !p.job ? { ...p, final: { ...p.final, locked: false }, exportState: { ...p.exportState, done: false, files: undefined } } : p;
}

/** Every shot's there: it can be saved. */
function finish(p: Project): Project {
  if (p.final.locked || !p.anime?.shots.length || !p.anime.shots.every((s) => shotDone(s) && !s.making)) return p;
  return { ...p, final: { builds: p.final.builds + 1, locked: true }, exportState: { ...p.exportState, done: false } };
}

/** Nothing's working on these anymore (the page was closed). What they were waiting on is kept, so it carries on. */
export function settleAnime(p: Project): Project {
  const a = p.anime;
  if (!a) return p;
  const loose = (s: AnimeShot) => !!s.making && !(s.making === 'clip' && s.remoteId);
  if (!a.writing && !a.hero.making && !a.shots.some(loose)) return p;
  return edit(p, { writing: undefined, hero: { ...a.hero, making: undefined }, shots: a.shots.map((s) => (loose(s) ? { ...s, making: undefined } : s)) });
}

/** Every file this one uses, so what's been replaced can be cleared off the device. */
export function animeMedia(p: Project | undefined): string[] {
  const a = p?.anime;
  if (!a) return [];
  const of = (x?: { art?: { mediaId: string }; clip?: { mediaId: string } }) => [x?.art?.mediaId, x?.clip?.mediaId];
  return [...of(a.hero), a.hero.photoId, ...a.shots.flatMap((s) => [...of(s), ...of(s.before)])].filter((id): id is string => !!id);
}

// ---------- Where it stands ----------

export type AnimeStep = 'setup' | 'writing' | 'board' | 'drawing' | 'drawn' | 'moving' | 'ready';

/** Where it stands, from what it has. */
export function animeStep(a: AnimePlan): AnimeStep {
  if (a.writing) return 'writing';
  if (!animeWritten(a)) return 'setup';
  const drawing = a.hero.making || a.shots.some((s) => s.making === 'art' || s.making === 'words');
  const moving = a.shots.some((s) => s.making === 'clip');
  // On the way to moving, some are still being drawn while others move already.
  if (moving || (drawing && a.goal === 'clip')) return 'moving';
  if (drawing) return 'drawing';
  if (a.shots.every(shotDone)) return 'ready';
  return a.shots.every((s) => s.art) ? 'drawn' : 'board';
}

/** Something's being made, so the artist can go do something else. */
export const animeBusy = (a: AnimePlan): boolean => ['writing', 'drawing', 'moving'].includes(animeStep(a));

const count = (a: AnimePlan, has: (s: AnimeShot) => boolean) => a.shots.filter(has).length;

/**
 * How far along it is: what's happening, how many are there, and how full the bar is. Every shot is drawn and then
 * moves, so the bar runs through both and never goes back.
 */
export function animeProgress(a: AnimePlan): { label: string; done: number; of: number; share: number } {
  const talk = animeTalk(a.style);
  const of = a.shots.length;
  const drawn = count(a, (s) => !!s.art);
  const moved = count(a, shotDone);
  const moves = a.goal === 'clip' || a.shots.some((s) => s.making === 'clip');
  const share = Math.max(0.03, (drawn + (moves ? moved : 0)) / Math.max(1, moves ? of * 2 : of));
  if (a.hero.making || !a.hero.art) return { label: `${talk.making} the hero`, done: drawn, of, share };
  return drawn < of || !moves ? { label: `${talk.making} it`, done: drawn, of, share } : { label: 'Making it move', done: moved, of, share };
}

/** How much of it's done, for a line on the home screen. */
export function animeLine(p: Project): string {
  const a = p.anime!;
  const n = a.shots.length;
  const drawn = count(a, (s) => !!s.art);
  const talk = animeTalk(a.style);
  switch (animeStep(a)) {
    case 'setup':
      return `${talk.name}. Pick the hero and the ${a.style === 'game' ? 'city' : 'look'}`;
    case 'writing':
      return 'Writing the storyboard';
    case 'board':
      return drawn ? `${drawn} of ${n} shots ${talk.made}` : 'Your storyboard is ready';
    case 'drawing':
      return `${talk.making} it, ${drawn} of ${n}`;
    case 'drawn':
      return `${talk.made.replace(/^./, (c) => c.toUpperCase())}. Make it move`;
    case 'moving':
      return drawn < n ? `${talk.making} it, ${drawn} of ${n}` : `Making it move, ${count(a, shotDone)} of ${n}`;
    default:
      return p.job?.stage === 'export' ? `Saving it, ${Math.round(p.job.progress * 100)}%` : p.exportState.done ? 'Ready to post' : 'Ready to watch';
  }
}

/** What the director says about it from the home screen, or when it's their move again. */
export function animeSays(p: Project): string {
  const a = p.anime!;
  const stuck = a.shots.some((s) => s.error) || !!a.hero.error || !!a.error;
  const talk = animeTalk(a.style);
  switch (animeStep(a)) {
    case 'setup':
      return a.error ? "The storyboard didn't come out. Let's run it again." : "Tell me who's in it and how it looks. I write it from your lyrics.";
    case 'writing':
      return "I'm writing your storyboard now.";
    case 'board':
      return stuck ? "Some of it didn't come out. Come look, and I'll run those again." : `Your storyboard is ready. Read it, and I ${talk.make.toLowerCase()}.`;
    case 'drawing':
      return `I'm ${talk.making.toLowerCase()} it. Go chill, I'll ding you.`;
    case 'drawn':
      return stuck ? "One of them didn't come out right. Come look." : `It's ${talk.made}. Play it with the song, then I make it move.`;
    case 'moving':
      return "Your shots are coming to life. Go chill, I'll ding you.";
    default:
      return p.exportState.done ? `Your ${talk.short} is saved. Post it, or we make another one.` : `Your ${talk.short} is ready. Come watch it.`;
  }
}

/**
 * Effects over the drawings: the punches and shakes this part of the song calls for, as if all of it were the
 * hook, and a flash on each cut, the biggest one on the last.
 */
export function animeCues(p: Pick<Project, 'song' | 'range' | 'fx' | 'anime'>): FxCue[] {
  const song = p.song;
  const shots = p.anime?.shots ?? [];
  if (!song || !shots.length) return [];
  const range = videoRange(p);
  const part: Song = { ...song, sections: [{ id: 'anime', kind: 'hook', label: 'Anime', start: range.start, end: range.end }] };
  const cuts = p.fx.effects.flash ? shots.slice(1).map((s, i): FxCue => ({ t: s.start, dur: 0.16, fx: 'flash', amount: i === shots.length - 2 ? 0.9 : 0.55 })) : [];
  // The beat it ends on belongs to what comes after it.
  return [...buildCues(part, p.fx).filter((c) => c.fx !== 'flash' && c.t < range.end - 0.02), ...cuts].sort((a, b) => a.t - b.t || a.fx.localeCompare(b.fx));
}

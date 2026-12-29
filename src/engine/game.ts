import { energyIn } from './energy';
import { barSec } from './samples';
import type { AnimeShot, GameActionId, GameCityId, GameMode, GamePlay, Project, Song } from './types';

// A game snippet plays like a mission in an open world city, because that's what makes it look like somebody's
// playing it and not like a film about a city: you get a job, you go do it, it goes wrong, they come after you, you
// get out and you get paid. The director writes every shot in those terms (server/src/anime.mjs). This turns them
// into what the game's screen says at every moment: the map and how far it is, the texts that come in, where they
// just got to, the heat, the money and the song on the radio. media/gameHud.ts draws it over the finished shots, so
// it's sharp, on the beat and free to change.
//
// Only the map stays up. Everything else comes in when it has something to say and goes again, because that's what
// a new game looks like: mostly the picture. The screen is Showtime's own. The parts are what every game like this
// has; how they look is nobody else's.

/** What each one's called, whether you're playing in it (a cutscene has no screen), and how many blocks go by in a bar. */
export const GAME_MODES: Record<GameMode, { name: string; played: boolean; blocks: number }> = {
  scene: { name: 'Cutscene', played: false, blocks: 0 },
  sky: { name: 'From the sky', played: true, blocks: 1 },
  foot: { name: 'On foot', played: true, blocks: 1 },
  drive: { name: 'Driving', played: true, blocks: 2 },
  chase: { name: 'Chase', played: true, blocks: 3 },
  stunt: { name: 'Stunt', played: true, blocks: 2 },
  fight: { name: 'Shootout', played: true, blocks: 1 },
};

/** Cities to play in. Made up, all of them: the names say what they feel like, not where they are. */
export const GAME_CITIES: { id: GameCityId; name: string; feel: string }[] = [
  { id: 'song', name: 'Fits the song', feel: 'I pick it' },
  { id: 'lake', name: 'Lakefront', feel: 'Trains, towers' },
  { id: 'beach', name: 'Beach', feel: 'Palms, yachts' },
  { id: 'hills', name: 'Hills', feel: 'Pools, sunsets' },
  { id: 'bridges', name: 'Bridges', feel: 'Rooftops' },
  { id: 'south', name: 'Down south', feel: 'Big cars' },
];

/**
 * Nonstop action, for when it doesn't have to follow the words: one wild scene from the first frame to the last. The
 * song still runs it, so the biggest hits land on the biggest beats.
 */
export const GAME_ACTIONS: { id: GameActionId; name: string; feel: string }[] = [
  { id: 'chase', name: 'Car chase', feel: 'City behind you' },
  { id: 'shootout', name: 'Shootout', feel: 'Sparks, glass' },
  { id: 'rampage', name: 'Rampage', feel: 'You against all' },
  { id: 'getaway', name: 'Getaway', feel: 'Cash flying out' },
  { id: 'race', name: 'Street race', feel: 'No rules' },
  { id: 'roofs', name: 'Rooftop run', feel: 'Jump after jump' },
  { id: 'air', name: 'Helicopter', feel: 'Hanging off it' },
  { id: 'any', name: 'Surprise me', feel: 'I pick it' },
];

export const MOST_HEAT = 5;
/** What a mission pays when nobody said. */
const PAYDAY = 250_000;

// ---------- What's played ----------

/** A shot's play as it came from the director, kept to what the screen can say. */
export function cleanPlay(play: Partial<GamePlay> | undefined): GamePlay | undefined {
  if (!play?.mode || !Object.hasOwn(GAME_MODES, play.mode)) return undefined;
  const whole = (n: unknown, most: number) => Math.max(0, Math.min(most, Math.round(Number(n) || 0)));
  const words = (said: unknown, most: number) => String(said ?? '').replace(/\s+/g, ' ').trim().slice(0, most).trim();
  const task = words(words(play.task, 200).replace(/[.!]+$/, ''), 36);
  const [from, text, area] = [words(play.from, 14), words(play.text, 64), words(play.area, 20)];
  return {
    mode: play.mode,
    task,
    heat: whole(play.heat, MOST_HEAT),
    cash: whole(play.cash, 100_000_000),
    ...(from ? { from } : {}),
    ...(text ? { text } : {}),
    ...(area ? { area } : {}),
  };
}

const SIGNS: [GameMode, RegExp][] = [
  ['chase', /\b(chas(e|es|ing)|cops?|police|sirens?|pursuit|roadblocks?|helicopters?|get ?away|(on|off) (his|her|their|your|my) tail)\b/i],
  ['stunt', /\b(jump(s|ing)?|leap(s|ing)?|ramps?|parachutes?|backflips?|flips?|div(es?|ing)|airborne|mid-?air)\b/i],
  ['drive', /\b(cars?|driv(e|es|ing)|low ?riders?|steering|cruis(e|es|ing)|highway|motorcycles?|bikes?|boats?|trucks?|coupe|drift(s|ing)?|rac(e|es|ing))\b/i],
  ['sky', /\b(drone|skyline|from above|aerial|bird'?s.eye|over the city)\b/i],
  ['scene', /\b(close-?up|stares?|eyes|balcony|penthouse|throne|smiles?|sits?)\b/i],
];
const TASKS: Record<GameMode, string> = { scene: '', sky: '', foot: 'Get across town', drive: 'Get to the spot', chase: 'Lose them', stunt: 'Make the jump', fight: 'Break through' };

/** What a shot looks like it is, from its own words: for a storyboard written before there was a screen to fill in. */
function guess(shot: AnimeShot, energy: number, i: number, n: number): GamePlay {
  if (i === n - 1) return { mode: 'scene', task: '', heat: 0, cash: PAYDAY };
  const words = `${shot.beat} ${shot.motion} ${shot.camera}`;
  const mode = SIGNS.find(([, sign]) => sign.test(words))?.[0] ?? 'foot';
  // It opens on somebody playing: the screen's what makes it a game from the first frame.
  const played = i === 0 && mode === 'scene' ? 'foot' : mode;
  return { mode: played, task: TASKS[played], heat: played === 'chase' ? 2 + Math.round(energy * 3) : played === 'stunt' && energy > 0.7 ? 3 : 0, cash: 0 };
}

/** What's being played in every shot. */
export function playsOf(p: Pick<Project, 'song' | 'anime'>): GamePlay[] {
  const shots = p.anime?.shots ?? [];
  const energy = (s: AnimeShot) => (p.song ? energyIn(p.song, s.start, s.end) : 0.6);
  return shots.map((s, i) => s.play ?? guess(s, energy(s), i, shots.length));
}

/** Money the way it's written on a screen. */
export const dollars = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

// ---------- The game's screen ----------

export interface GameMoment {
  start: number;
  end: number;
  mode: GameMode;
  task: string;
  /** The task just changed: it comes in instead of standing there. */
  fresh: boolean;
  heat: number;
  /** What it was the moment before. */
  heatWas: number;
  /** Money in hand as this starts, and once it's earned what it earns. */
  cashFrom: number;
  cashTo: number;
  /** The corner this task ends at: where the line on the map goes. */
  goal: number;
}

/** A text while they play: a job, a warning, somebody proud. With nobody's name on it, it's the mission talking. */
export interface GameText {
  at: number;
  until: number;
  from?: string;
  says: string;
}

/** Everything the game's screen says, start to finish. */
export interface GameScreen {
  /** What the mission's called. */
  title: string;
  /** What's on the radio, and who, when they said. */
  song: string;
  artist?: string;
  /** Which streets are on the map: the same ones every time this snippet plays. */
  seed: number;
  bar: number;
  moments: GameMoment[];
  /** What comes in on their phone, one at a time. */
  texts: GameText[];
  /** The parts of the city they get to, and how long each one's name is up over the map. */
  areas: { at: number; until: number; name: string }[];
  /** The mission's name is up from the first frame until here. */
  openUntil: number;
  /** The radio comes on: the first time they're in something that has one. */
  radio: { at: number; until: number; car: boolean };
  /** Mission complete, and what it paid. */
  done: { at: number; paid: number };
}

/** How long things are up, about: the mission's name, the radio, a text to read once without hurrying, and where they are. */
const OPEN_SEC = 2.4;
const RADIO_SEC = 4;
const TEXT_SEC = 3.2;
const AREA_SEC = 2.8;
/** The least time a text gets before the next one can take its place. */
const LEAST_TEXT = 1.3;

const seedOf = (id: string) => [...id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);

function momentsOf(song: Song, shots: AnimeShot[], plays: GamePlay[]): GameMoment[] {
  const bar = barSec(song.bpm);
  let [task, heatWas, cash] = ['', 0, 0];
  const moments = shots.map(({ start, end }, i): GameMoment => {
    const { mode, heat, cash: pays, task: asked } = plays[i];
    // A cutscene has no screen. What there was to do is still there when it's over.
    const said = GAME_MODES[mode].played ? asked || task : task;
    const moment = { start, end, mode, task: said, fresh: !!said && said !== task, heat, heatWas, cashFrom: cash, cashTo: cash + pays, goal: 0 };
    [task, heatWas, cash] = [said, heat, moment.cashTo];
    return moment;
  });
  for (let i = moments.length - 1; i >= 0; i--) {
    const [now, next] = [moments[i], moments[i + 1]];
    now.goal = next && next.task === now.task ? next.goal : Math.max(1, Math.round((now.end - moments[0].start) / bar));
  }
  return moments;
}

/** The texts, in turn. A new thing to do comes in as one, in the words of whoever's sending them. */
function textsOf(moments: GameMoment[], plays: GamePlay[], from: number, until: number): GameText[] {
  const texts: GameText[] = [];
  moments.forEach((m, i) => {
    const { text, from: who } = plays[i];
    const says = text || (m.fresh ? m.task : '');
    if (!says || !GAME_MODES[m.mode].played) return;
    const last = texts[texts.length - 1];
    const at = Math.max(m.start, from, last ? last.at + LEAST_TEXT : 0) + 0.12;
    // Nothing comes in that there's no time to read.
    if (at > until - 1) return;
    if (last) last.until = Math.min(last.until, at - 0.06);
    texts.push({ at, until: Math.min(until, at + TEXT_SEC), ...(who ? { from: who } : {}), says });
  });
  return texts;
}

/** Where they get to, each one said once. Somewhere new in a cutscene is said when they're playing again. */
function areasOf(moments: GameMoment[], plays: GamePlay[], city: string): GameScreen['areas'] {
  const areas: GameScreen['areas'] = [];
  let [name, was] = [city, ''];
  moments.forEach((m, i) => {
    name = plays[i].area || name;
    if (!name || name === was || !GAME_MODES[m.mode].played) return;
    const last = areas[areas.length - 1];
    if (last) last.until = Math.min(last.until, m.start);
    areas.push({ at: m.start, until: m.start + AREA_SEC, name });
    was = name;
  });
  return areas;
}

/** What the screen says, or nothing when it isn't a game or it's switched off. */
export function gameScreen(p: Pick<Project, 'song' | 'title' | 'anime'>): GameScreen | undefined {
  const { song, anime: a } = p;
  if (!a || !song || a.style !== 'game' || a.hud === false || !a.shots.length) return undefined;
  const beat = 60 / song.bpm;
  const plays = playsOf(p);
  const moments = momentsOf(song, a.shots, plays);
  const [first, last] = [moments[0], moments[moments.length - 1]];
  const doneAt = last.start + beat / 2;
  // Gone on a beat, or with the first cut.
  const openUntil = Math.min(first.end, first.start + Math.max(3, Math.floor(OPEN_SEC / beat)) * beat);
  const texts = textsOf(moments, plays, openUntil, doneAt);
  const inCar = moments.find((m) => m.mode === 'drive' || m.mode === 'chase');
  const on = inCar ?? moments.find((m) => GAME_MODES[m.mode].played) ?? first;
  // One thing at a time: not over the mission's name, and a text that's up is read first, when there's time after it.
  const ready = Math.max(on.start + beat / 2, openUntil + 0.1);
  const reading = texts.find((x) => ready < x.until && x.at < ready + 1);
  const radioAt = reading && reading.until < doneAt - 2 ? reading.until + 0.1 : ready;
  const city = a.city && a.city !== 'song' ? (GAME_CITIES.find((c) => c.id === a.city)?.name ?? '') : '';
  return {
    title: a.title || p.title,
    song: a.radio?.song ?? song.title,
    ...(a.radio?.artist ? { artist: a.radio.artist } : {}),
    seed: seedOf(a.shots[0].id),
    bar: barSec(song.bpm),
    moments,
    texts,
    areas: areasOf(moments, plays, city),
    openUntil,
    radio: { at: radioAt, until: Math.min(doneAt, radioAt + RADIO_SEC), car: !!inCar },
    done: { at: doneAt, paid: last.cashTo },
  };
}

export function momentAt(game: GameScreen, t: number): GameMoment {
  return game.moments.find((m) => t < m.end) ?? game.moments[game.moments.length - 1];
}

/** Money in hand: what a shot pays counts up in steps, four to a beat, over its second and third beat. */
export function cashAt(m: GameMoment, t: number, beat: number): number {
  return Math.round(m.cashFrom + (m.cashTo - m.cashFrom) * counted(t - m.start - beat, beat));
}

/** How much of a number that lands over two beats is in, in steps of four to a beat. */
export const counted = (since: number, beat: number): number => Math.max(0, Math.min(1, Math.ceil(since / (beat / 4)) / 8));

// ---------- The map ----------

/** A corner on the way: where, in blocks, and which way they leave it, in quarter turns from up. */
export interface Corner {
  x: number;
  y: number;
  turn: number;
}

export interface GameMap {
  way: Corner[];
  /** The blocks they pass, so the street's always there: `h:x:y` goes right from that corner, `v:x:y` down. */
  streets: Set<string>;
  /** The water starts here, past everywhere they go. */
  shore: number;
}

/** A number from 0 to 1 that's always the same for the same three. */
export function chance(seed: number, a: number, b: number): number {
  let n = (seed ^ Math.imul(a + 101, 374761393) ^ Math.imul(b + 57, 668265263)) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const WAYS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const quarter = (turn: number) => ((turn % 4) + 4) % 4;

/**
 * The way they go through the city, a corner a bar: as many blocks as what they're doing covers, then on ahead, left
 * or right, never back. Past the end there are a few more, so the line on the map always leads somewhere.
 */
export function gameMap(game: GameScreen, ahead = 4): GameMap {
  const from = game.moments[0].start;
  const bars = Math.ceil((game.moments[game.moments.length - 1].end - from) / game.bar - 0.01);
  const way: Corner[] = [{ x: 0, y: 0, turn: 0 }];
  const streets = new Set<string>();
  for (let i = 0; i < bars + ahead; i++) {
    const at = way[i];
    const [dx, dy] = WAYS[quarter(at.turn)];
    const { blocks } = GAME_MODES[momentAt(game, from + (i + 0.5) * game.bar).mode];
    for (let n = 0; n < blocks; n++) {
      const [x, y] = [at.x + dx * n, at.y + dy * n];
      streets.add(dx ? `h:${Math.min(x, x + dx)}:${y}` : `v:${x}:${Math.min(y, y + dy)}`);
    }
    const pick = chance(game.seed, i, 3);
    // Standing in a cutscene, they don't turn either.
    way.push({ x: at.x + dx * blocks, y: at.y + dy * blocks, turn: blocks ? at.turn + (pick < 0.36 ? -1 : pick < 0.72 ? 1 : 0) : at.turn });
  }
  return { way, streets, shore: Math.max(...way.map((c) => c.x)) + 1.4 };
}

/** How long a corner takes, in seconds. */
const CORNER_SEC = 0.34;
const ease = (u: number) => u * u * (3 - 2 * u);

/** Where they are and which way they face at song time `t`. `i`: the corner they left last. */
export function whereAt(game: GameScreen, { way }: GameMap, t: number): { x: number; y: number; turn: number; i: number } {
  const along = Math.max(0, (t - game.moments[0].start) / game.bar);
  const i = Math.min(way.length - 2, Math.floor(along));
  const u = Math.min(1, along - i);
  const [a, b] = [way[i], way[i + 1]];
  const before = way[Math.max(0, i - 1)].turn;
  const turned = ease(Math.min(1, (u * game.bar) / CORNER_SEC));
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, turn: before + (a.turn - before) * turned, i };
}

/** Miles to a block. It's a big city. */
const BLOCK_MILES = 0.14;

/** How far it still is to where this one ends, the way they're going, as a map says it. */
export function farTo(game: GameScreen, map: GameMap, t: number): string {
  const here = whereAt(game, map, t);
  const { goal } = momentAt(game, t);
  let blocks = 0;
  for (let [i, x, y] = [here.i + 1, here.x, here.y]; i <= goal && i < map.way.length; i++) {
    blocks += Math.abs(map.way[i].x - x) + Math.abs(map.way[i].y - y);
    [x, y] = [map.way[i].x, map.way[i].y];
  }
  const miles = blocks * BLOCK_MILES;
  return miles < 0.1 ? `${Math.round(miles * 528) * 10} ft` : `${miles.toFixed(2)} mi`;
}

import type { FxPlan, Project } from './types';

// The white room: nothing behind them but white, money on the floor and more of it coming down. The phone's at eye
// height, tipped down until their shoes are in, and it never moves, so everything that's drawn around them can stand in
// the same room they do. Where every bill is at every moment of the song is worked out here, so the preview and the file
// are the same; who's in front and what's the room is `media/cutNet.ts`, and the drawing is `media/bills.web.ts`.
//
// The money's ours: our own bills, with a star on them. Never anybody's real ones.

/** What's behind them: the stage light, the white room, or whatever was really there. */
export type Behind = 'light' | 'white';

/** The three there are, in the order a tap goes through them. */
export const BEHIND: { id: Behind | 'room'; title: string; detail: string }[] = [
  { id: 'light', title: 'Stage light', detail: 'The room goes dark behind you and a light hits on the beat' },
  { id: 'white', title: 'White room', detail: 'Your room comes out, the white goes in, and money comes down' },
  { id: 'room', title: 'Your room', detail: 'Just the way you shot it' },
];

export const behindThem = (fx: Pick<FxPlan, 'spotlight' | 'white'>): Behind | undefined => (fx.white ? 'white' : fx.spotlight ? 'light' : undefined);

/** The effects with this behind them, and nothing else changed. */
export function putBehind(fx: FxPlan, what: Behind | undefined): FxPlan {
  const { white: _, ...rest } = fx;
  return { ...rest, spotlight: what === 'light', ...(what === 'white' ? { white: true } : {}) };
}

/** Changes what's behind them, while the edit's open. */
export function setBehind(p: Project, what: Behind | undefined): Project {
  if (p.final.locked || p.job || behindThem(p.fx) === what) return p;
  return { ...p, fx: putBehind(p.fx, what) };
}

// ---------- The room ----------

/** Meters, from the artist's mark on the floor: across, up, and toward the phone. */
export type Spot = readonly [number, number, number];

/** Where the phone is. It's what the set guide says too, so what's drawn lands on the floor they're standing on. */
export const PHONE = { height: 1.6, away: 1.8 } as const;
/** How far down the picture their shoes are, from the top. */
export const SHOES = 0.83;
/** Half of what a phone's main camera sees up and down, held upright: the tangent of it. */
const HALF_TALL = 34.6 / 2 / 24;
const HALF_WIDE = 19.5 / 2 / 24;
/** How far it's tipped down for their shoes to be right there. */
const TIP = Math.atan(PHONE.height / PHONE.away) - Math.atan((SHOES - 0.5) * 2 * HALF_TALL);
const [COS, SIN] = [Math.cos(TIP), Math.sin(TIP)];

/** Where a spot in the room is in what the phone shot: -1 to 1 across and up, and how far from the lens. */
export function seen([x, y, z]: Spot, upright = true): [number, number, number] {
  const down = PHONE.height - y;
  const ahead = PHONE.away - z;
  const far = down * SIN + ahead * COS;
  const up = -down * COS + ahead * SIN;
  const [tall, wide] = upright ? [HALF_TALL, HALF_WIDE] : [HALF_WIDE, HALF_TALL];
  return [x / far / wide, up / far / tall, far];
}

// ---------- The money ----------

/** A bill, in meters: a little bigger than one, so it reads on a phone. */
export const BILL = { long: 0.178, tall: 0.076 } as const;

export interface Bill {
  /** When it was let go, in song time. One that was on the floor all along has none. */
  at?: number;
  /** Where it ends up. */
  x: number;
  z: number;
  /** Which way it lies. */
  turn: number;
  /** How far up it starts, and how long it takes to get down. */
  from: number;
  fall: number;
  /** From side to side on the way, in meters, and how many times a second. */
  sway: number;
  hz: number;
  phase: number;
  /** Half turns over its long side on the way down. */
  flips: number;
  spin: number;
  /** How bent it is. */
  curl: number;
}

/** When money comes down in a video: from where it starts, and every time more goes up. */
export interface Money {
  start: number;
  throws: number[];
  /** Where their face is in the first take that's up, for putting it on the money. */
  faces?: { t: number; x: number; y: number }[];
}

/** How one lies in the air at a moment: the middle of it, along it, across it, and out of its face. */
export interface BillPose {
  at: Spot;
  along: Spot;
  across: Spot;
  out: Spot;
  curl: number;
  /** It's on the floor. */
  down: boolean;
}

/** The same number for the same bill, every time. */
function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** How many are on the floor before it starts: a pile right in front of their shoes, and the rest all over. */
const PILE = 16;
const AROUND = 34;
/** How many go up in one throw: most of them come down behind, a few right past the lens. */
const DROP_BEHIND = 11;
const DROP_NEAR = 4;
/** A throw doesn't leave the hand all at once. */
const SPREAD_SEC = 0.8;
/** One that's down stays this long. A whole song's worth would bury them. */
export const LIES_SEC = 14;

const TAU = Math.PI * 2;

function thrown(seed: number, at: number, near: boolean): Bill {
  const r = dice(seed);
  for (let i = 0; i < 4; i++) r();
  // Behind them, or between them and the lens. Close to the lens the frame's narrow.
  const z = near ? 0.7 + r() * 0.5 : -0.35 - r() * 1.7;
  const away = PHONE.away - z;
  const x = (r() * 2 - 1) * (near ? away * 0.46 : away * 0.55);
  // Just over the top of the frame, there.
  const from = PHONE.height + away * Math.tan(Math.atan(HALF_TALL) - TIP) + 0.08;
  const fall = from / (near ? 1.15 + r() * 0.45 : 0.95 + r() * 0.5);
  return { at: at + r() * SPREAD_SEC, x, z, turn: r() * TAU, from, fall, sway: 0.08 + r() * 0.16, hz: 0.45 + r() * 0.5, phase: r() * TAU, flips: 1 + Math.floor(r() * 5), spin: (r() * 2 - 1) * 2.2, curl: 0.12 + r() * 0.3 };
}

/** All of it, for this stretch of the song: what's on the floor, and what comes down after each throw. */
export function money(start: number, throws: number[]): Bill[] {
  const lying = Array.from({ length: PILE + AROUND }, (_, i): Bill => {
    const r = dice(i + 7);
    for (let k = 0; k < 4; k++) r();
    const pile = i < PILE;
    const out = pile ? Math.sqrt(r()) * 0.24 : 0;
    const way = r() * TAU;
    const x = pile ? Math.cos(way) * out : (r() * 2 - 1) * 1.1;
    const z = pile ? 0.34 + Math.sin(way) * out * 0.62 : -0.9 + r() * 1.75;
    return { x, z, turn: r() * TAU, from: 0, fall: 0, sway: 0, hz: 0, phase: 0, flips: 0, spin: 0, curl: 0.02 + r() * 0.14 };
  });
  // The first throw's in the air already when it starts: that's the picture somebody scrolling sees.
  const first = start - 1.25;
  const all = [first, ...throws.filter((t) => t > start + 0.5)];
  const falling = all.flatMap((at, n) => Array.from({ length: DROP_BEHIND + DROP_NEAR }, (_, i) => thrown(1000 + n * 97 + i * 13, at, i >= DROP_BEHIND)));
  return [...lying, ...falling];
}

/** How the last bit of a fall flattens out. */
const settle = (left: number) => Math.min(1, left / 0.28);

/** Where a bill is at this moment of the song. Undefined before it's let go, and once it's been there long enough. */
export function billAt(b: Bill, t: number): BillPose | undefined {
  const gone = b.at === undefined ? Infinity : t - b.at;
  if (gone < 0) return undefined;
  const down = gone >= b.fall;
  if (down && b.at !== undefined && gone > b.fall + LIES_SEC) return undefined;
  const left = down ? 0 : b.fall - gone;
  const loose = settle(left);
  const swing = Math.sin(TAU * b.hz * left + b.phase) - Math.sin(b.phase);
  const yaw = b.turn + b.spin * left;
  // It lands flat, whichever side that is.
  const roll = (Math.PI * b.flips * left) / Math.max(0.01, b.fall);
  const dip = Math.cos(TAU * b.hz * left + b.phase) * 0.42 * loose;
  const [cy, sy, cr, sr, cd, sd] = [Math.cos(yaw), Math.sin(yaw), Math.cos(roll), Math.sin(roll), Math.cos(dip), Math.sin(dip)];
  // Turned on the floor, tipped at one end, then rolled over its long side.
  const along: Spot = [cy * cd, sd, sy * cd];
  const up: Spot = [-cy * sd, cd, -sy * sd];
  const flat: Spot = [-sy, 0, cy];
  const mix = (a: number, c: number): Spot => [flat[0] * a + up[0] * c, flat[1] * a + up[1] * c, flat[2] * a + up[2] * c];
  const y = down ? 0.004 : 0.004 + (b.from * left) / b.fall;
  return {
    at: [b.x + b.sway * swing, y, b.z + b.sway * 0.35 * swing],
    along,
    across: mix(cr, sr),
    out: mix(-sr, cr),
    curl: down ? Math.min(b.curl, 0.12) : b.curl * (0.35 + 0.65 * Math.sin(TAU * b.hz * 1.7 * left + b.phase) * loose),
    down,
  };
}

/** How often money goes up when nothing says when: every other bar, on the one. */
const THROW_BARS = 2;

/** When it goes up: on the one of every other bar, all the way through. */
export function throwsOver(song: { bpm: number; downbeatSec: number }, start: number, end: number): number[] {
  // Two bars of a song that counts double are over before the last throw's down.
  const bar = (240 / song.bpm) * (song.bpm >= 120 ? 2 : 1);
  const every = bar * THROW_BARS;
  const first = song.downbeatSec + Math.ceil((start + 1 - song.downbeatSec) / every - 1e-6) * every;
  const out: number[] = [];
  for (let t = first; t < end - 0.8; t += every) out.push(Math.round(t * 1000) / 1000);
  return out;
}

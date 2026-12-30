import { isRealLook, nothingToSwitch, scenesOf } from './production';
import type { Project, Resolution } from './types';

// What a video costs, in dollars, in one place. No plan to be on and no credits to work out: an artist pays
// for what they make, as they make it. The studio server charges by the same numbers (server/src/prices.mjs,
// and a test there keeps the two in step):
//
// - The first hook is free.
// - A hook, one take of the part that hits: $9. A whole video shot where you are, any length: $17. A hook
//   that grows into the whole song pays the $8 between them, or all of it when the hook was the free one.
// - An anime or a video game snippet, a couple of redos included: $6 for 15 seconds, $10 for 30. Never the free one.
// - In new places: $39 a minute, the video itself included. One shot at home that goes somewhere new pays the difference.
// - Touch-ups are free, and so is shooting a scene again. New footage in new places counts toward its minutes.
// - 1440p and 4K are finished by a service that bills every second it makes, in every shape: $5 for each half
//   minute of finished video, and $10 more for max detail.

export const PRICE = { hook: 9, video: 17, anime: 6, anime30: 10, minute: 39, size: 5, detail: 10 } as const;

/** More at once, with extra on top. The first one is three hooks. */
export const LOADS = [
  { item: 'add24', pay: 24, gives: 27 },
  { item: 'add50', pay: 50, gives: 55 },
  { item: 'add100', pay: 100, gives: 120 },
] as const;
/** The least one payment can be, in dollars. */
export const ADD_LEAST = 5;

/** Minutes on camera with their director: what comes with an account, once, and with every dollar added. */
export const FACE_MINUTES = { start: 3, perUsd: 1 } as const;

/** A part of a song is whole bars, so a "minute" and a "half minute" have a few seconds to spare. */
export const MINUTE_SEC = 65;
export const SIZE_SEC = 35;

/** What a video is charged as. */
export type VideoKind = 'hook' | 'video' | 'anime' | 'anime30' | 'switched';

/** A snippet with no camera, by how long it is: 15 seconds or 30. */
export const drawnKind = (seconds: number): 'anime' | 'anime30' => (seconds > 20 ? 'anime30' : 'anime');
/** Nothing was filmed for it. */
export const isDrawn = (kind: VideoKind): boolean => kind === 'anime' || kind === 'anime30';

/** Seconds of the video that go through the switch: every scene not kept as shot. */
export function switchedSeconds(p: Project): number {
  if (p.anime || p.backgrounds === 'real') return 0;
  let total = 0;
  for (const scene of scenesOf(p)) if (!isRealLook(p, scene.look)) total += Math.max(0, scene.section.end - scene.section.start);
  return Math.round(total * 10) / 10;
}

/** Minutes in new places, at least one. */
export function minutesOf(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / MINUTE_SEC - 1e-6));
}

/** Nothing goes through the switch: shot where you are, or every scene kept as shot. */
export function isAsShot(p: Project): boolean {
  return p.backgrounds === 'real' || nothingToSwitch(p);
}

export function kindOf(p: Project): VideoKind {
  if (p.anime) return drawnKind(p.anime.seconds);
  if (!isAsShot(p)) return 'switched';
  return p.hook ? 'hook' : 'video';
}

/** The video's own price, before extras and before the free first one. */
export function videoPrice(p: Project): number {
  const kind = kindOf(p);
  return kind === 'switched' ? PRICE.minute * minutesOf(switchedSeconds(p)) : PRICE[kind];
}

/** True when the picked size is bigger than any device renders, so the studio server upscales it. */
export function needsUpscale(resolution: Resolution): boolean {
  return resolution === '1440p' || resolution === '4K';
}

/** Seconds of finished video in an export: how long it runs, once for every shape. */
function finished(range: { start: number; end: number }, shapes: number): number {
  return Math.round(Math.max(5, range.end - range.start) * Math.max(1, shapes));
}

/** Seconds of finished video this export makes. */
export function finishedSeconds(p: Project): number {
  return finished(p.range ?? { start: 0, end: p.song?.durationSec ?? 0 }, p.exportState.formats.length);
}

/** What a bigger size, and max detail on top of it, add to this export. */
export interface SizePrice {
  size: number;
  detail: number;
}

/** The same count the server keeps, from what this video has already made. */
export function sizePrice(p: Project): SizePrice {
  const more = finishedSeconds(p);
  let made = 0;
  let detailed = 0;
  for (const v of p.versions ?? []) {
    if (!needsUpscale(v.resolution)) continue;
    const seconds = finished(v.range, v.formats.length);
    made += seconds;
    if (v.upscaler === 'detail') detailed += seconds;
  }
  const started = (seconds: number) => Math.ceil(seconds / SIZE_SEC - 1e-6);
  const added = (before: number) => started(before + more) - started(before);
  return { size: added(made) * PRICE.size, detail: added(detailed) * PRICE.detail };
}

/** "$9", "$97.50". */
export function usd(n: number): string {
  const cents = Math.round(n * 100) / 100;
  return `$${Number.isInteger(cents) ? cents : cents.toFixed(2)}`;
}

/** A video's price in a few words. Say it where they decide, before anything is charged. */
export function priceLine(p: Project, opts: { free?: boolean } = {}): string {
  const kind = kindOf(p);
  if (isDrawn(kind)) return `${usd(videoPrice(p))}: ${p.anime!.seconds} seconds of ${p.anime!.style === 'game' ? 'game' : 'anime'}, a couple of redos included`;
  if (kind === 'switched') {
    const n = minutesOf(switchedSeconds(p));
    return `${usd(videoPrice(p))}: ${n === 1 ? 'a minute' : `${n} minutes`} in new places`;
  }
  if (opts.free && kind === 'hook') return 'Free: your first hook';
  return kind === 'hook' ? `${usd(PRICE.hook)}: a hook` : `${usd(PRICE.video)}: a video shot where you are, any length`;
}

/** What an export costs right now, by part. */
export interface ExportPrice {
  /** Still due for the video itself. */
  video: number;
  /** A bigger size, and max detail. */
  extras: number;
  /** The video itself is the free first one. */
  free: boolean;
  /** The video itself was paid for already. */
  paid: boolean;
}

export const exportTotal = (price: ExportPrice): number => price.video + price.extras;

/**
 * An export's price in words, from one total, so the button, the line above it and the director can't
 * say different things. `picked`: the size and detail the extras are for ("4K with max detail").
 */
export function exportWords(price: ExportPrice, opts: { version?: number; picked?: string } = {}): { button: string; due: string; note: string } {
  const total = exportTotal(price);
  const again = (opts.version ?? 1) > 1;
  const what = again ? `Export v${opts.version}` : 'Export';
  const itself =
    price.video > 0
      ? again
        ? `${usd(price.video)} for what this version adds.`
        : ''
      : again
        ? 'Touch-ups are free.'
        : price.free
          ? 'Your first hook is on us.'
          : price.paid
            ? 'This video is paid for.'
            : '';
  const extras = price.extras > 0 ? `${opts.picked ?? 'The size you picked'} adds ${usd(price.extras)}.` : '';
  return {
    button: `${what}, ${total > 0 ? usd(total) : 'free'}`,
    due: total > 0 ? `${usd(total)} due` : 'nothing due',
    note: [itself, extras].filter(Boolean).join(' '),
  };
}

/** What this much buys, for somebody deciding how much to add: "6 hooks or 3 videos". */
export function buys(dollars: number): string {
  const [hooks, videos] = [Math.floor(dollars / PRICE.hook), Math.floor(dollars / PRICE.video)];
  const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
  return videos ? `${n(hooks, 'hook')}, or ${n(videos, 'full video')}` : n(hooks, 'hook');
}

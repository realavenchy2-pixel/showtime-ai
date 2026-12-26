import { formatTime } from './director';
import { isRealLook, nothingToSwitch, scenesOf } from './production';
import type { PlanId, Project, Resolution } from './types';

// What a video costs, in one place. The studio server charges by the same rules (accounts.mjs):
//
// - Shot where you are, or every scene kept as shot: half a credit, and the first one is free.
// - An anime snippet, up to 30 seconds: half a credit, redos included. Never the free one.
// - Switched: 1 credit for each started minute of switched footage, so a 30-second snippet is 1
//   credit and a full 3-minute song is 3. The switch is billed per frame by the provider, so a
//   flat price per video lost money on long songs.
// - Touch-ups are free. A touch-up that switches new footage counts toward the video's switched
//   minutes; renders that still fit are reused and count nothing. Redoing a shot doesn't count again.
// - 1440p and 4K are finished by a service that bills every second it makes, in every shape. So 1 credit
//   covers ten finished minutes of a video at either size, every shape and touch-up counted (Premium
//   comes with ten a month). Max detail costs three times as much to make: on top of that, 1 credit
//   covers three finished minutes of it.

export const SWITCH_SECONDS_PER_CREDIT = 60;
export const REAL_CREDITS = 0.5;
export const ANIME_CREDITS = 0.5;
export const SIZE_SECONDS_PER_CREDIT = 600;
export const DETAIL_SECONDS_PER_CREDIT = 180;

/** Seconds of the video that go through the switch: every scene not kept as shot. */
export function switchedSeconds(p: Project): number {
  if (p.anime || p.backgrounds === 'real') return 0;
  let total = 0;
  for (const scene of scenesOf(p)) if (!isRealLook(p, scene.look)) total += Math.max(0, scene.section.end - scene.section.start);
  return Math.round(total * 10) / 10;
}

/** Started minutes of switched footage, at least one. */
export function switchCredits(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / SWITCH_SECONDS_PER_CREDIT - 1e-6));
}

/** Nothing goes through the switch: shot where you are, or every scene kept as shot. */
export function isAsShot(p: Project): boolean {
  return p.backgrounds === 'real' || nothingToSwitch(p);
}

/** The video's own price, before extras and before the free first video. */
export function videoCredits(p: Project): number {
  if (p.anime) return ANIME_CREDITS;
  return isAsShot(p) ? REAL_CREDITS : switchCredits(switchedSeconds(p));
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
export function sizeCredits(p: Project, plan?: PlanId): SizePrice {
  const more = finishedSeconds(p);
  let made = 0;
  let detailed = 0;
  for (const v of p.versions ?? []) {
    if (!needsUpscale(v.resolution)) continue;
    const seconds = finished(v.range, v.formats.length);
    made += seconds;
    if (v.upscaler === 'detail') detailed += seconds;
  }
  const started = (seconds: number, per: number) => Math.ceil(seconds / per - 1e-6);
  const added = (before: number, per: number) => started(before + more, per) - started(before, per);
  return { size: plan === 'Premium' ? 0 : added(made, SIZE_SECONDS_PER_CREDIT), detail: added(detailed, DETAIL_SECONDS_PER_CREDIT) };
}

/** The price in a few words, for the button that starts the paid work: "2 credits: 1:30 switched". */
export function priceLine(p: Project, opts: { free?: boolean } = {}): string {
  if (p.anime) return 'Half a credit: an anime snippet, redos included';
  if (isAsShot(p)) return opts.free ? 'Free: your first video shot where you are' : 'Half a credit: shot where you are, no switch';
  const secs = switchedSeconds(p);
  const n = switchCredits(secs);
  return `${n} ${n === 1 ? 'credit' : 'credits'}: ${formatTime(secs)} switched, 1 credit a started minute`;
}

/** "½ credit", "1 credit", "1½ credits". */
export function formatCredits(n: number): string {
  const whole = Math.floor(n);
  const half = n - whole >= 0.5;
  const shown = half ? (whole ? `${whole}½` : '½') : String(whole);
  return `${shown} ${n > 0 && n <= 1 ? 'credit' : 'credits'}`;
}

/** What an export costs right now, by part. */
export interface ExportPrice {
  /** Still due for the video itself. */
  video: number;
  /** A bigger size it hasn't been to yet, and max detail. */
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
        ? `${formatCredits(price.video)} for the new minutes this version switches.`
        : ''
      : again
        ? 'Touch-ups are free.'
        : price.free
          ? 'Your first video is on us.'
          : price.paid
            ? 'This video is paid for.'
            : '';
  const extras = price.extras > 0 ? `${opts.picked ?? 'The size you picked'} adds ${formatCredits(price.extras)}.` : '';
  return {
    button: `${what}, ${total > 0 ? formatCredits(total) : 'free'}`,
    due: total > 0 ? `${formatCredits(total)} due` : 'nothing due',
    note: [itself, extras].filter(Boolean).join(' '),
  };
}

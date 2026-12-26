import { formatTime } from './director';
import { isRealLook, nothingToSwitch, scenesOf } from './production';
import type { Project } from './types';

// What a video costs, in one place. The studio server charges by the same rules (accounts.mjs):
//
// - Shot where you are, or every scene kept as shot: half a credit, and the first one is free.
// - Switched: 1 credit for each started minute of switched footage, so a 30-second snippet is 1
//   credit and a full 3-minute song is 3. The switch is billed per frame by the provider, so a
//   flat price per video lost money on long songs.
// - Touch-ups are free. A touch-up that switches new footage counts toward the video's switched
//   minutes; renders that still fit are reused and count nothing. Redoing a shot doesn't count again.
// - 1440p and 4K: 1 credit the first time a video goes that big (free on Premium), and a bigger size
//   covers the smaller ones. Max detail: 1 credit per export.

export const SWITCH_SECONDS_PER_CREDIT = 60;
export const REAL_CREDITS = 0.5;

/** Seconds of the video that go through the switch: every scene not kept as shot. */
export function switchedSeconds(p: Project): number {
  if (p.backgrounds === 'real') return 0;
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
  return isAsShot(p) ? REAL_CREDITS : switchCredits(switchedSeconds(p));
}

/** The price in a few words, for the button that starts the paid work: "2 credits: 1:30 switched". */
export function priceLine(p: Project, opts: { free?: boolean } = {}): string {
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

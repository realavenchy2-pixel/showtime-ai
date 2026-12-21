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
// - 1440p and 4K: 1 credit the first time a video goes to each size (free on Premium). Max detail:
//   1 credit per export.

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

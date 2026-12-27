import { router } from 'expo-router';

import { ADD_LEAST } from '@/engine/pricing';

// Going off to pay and coming back to the same spot. Checkout leaves the app, so where the artist was
// and what they were doing is kept on this tab until they're back.

/** What they were in the middle of, for the button that takes them back to it. */
const DOING = { export: 'Save my video', plan: 'Back to my plan', anime: 'Make my snippet', cutaways: 'Make my cutaways' } as const;
export type Doing = keyof typeof DOING;

export interface WayBack {
  back?: string;
  doing?: Doing;
  /** What that costs, in dollars: the exact amount is one of the ways to pay. */
  due?: number;
}

/** Only a page of this app: never a link to somewhere else that came in on the address. */
export function inApp(path: unknown): string | undefined {
  return typeof path === 'string' && /^\/(?![/\\])/.test(path) ? path : undefined;
}

export function readWayBack(input: { back?: unknown; doing?: unknown; due?: unknown } | undefined): WayBack {
  const back = inApp(input?.back);
  if (!back) return {};
  const doing = typeof input?.doing === 'string' && Object.hasOwn(DOING, input.doing) ? (input.doing as Doing) : undefined;
  const due = Math.min(5000, Number(input?.due));
  return { back, ...(doing ? { doing } : {}), ...(due > 0 ? { due } : {}) };
}

/** The button after paying: back to what they were doing, by name. */
export function wayBackLabel({ back, doing }: WayBack): string {
  if (!back) return 'Make a video';
  return doing ? DOING[doing] : 'Back to your video';
}

/** What one payment has to be to cover `due`: what the balance is short of, in whole dollars, and never under the least there is. */
export function amountToPay(due: number, balance: number): number {
  return Math.max(ADD_LEAST, Math.ceil(due - balance - 1e-6));
}

/** The pay page, knowing what it's for and where to go after. */
export function paywallPath({ back, doing, due }: WayBack = {}): string {
  const query = [back ? `back=${encodeURIComponent(back)}` : '', back && doing ? `doing=${doing}` : '', back && due ? `due=${due}` : ''].filter(Boolean).join('&');
  return `/paywall${query ? `?${query}` : ''}`;
}

export function openPaywall(way: WayBack = {}): void {
  router.push(paywallPath(way) as never);
}

const KEY = 'showtime:way-back';

/** Keeps the way back for when Stripe brings them home, paid or not. */
export function keepWayBack(way: WayBack): void {
  try {
    if (way.back) sessionStorage.setItem(KEY, JSON.stringify(way));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Then it's the home page they come back to.
  }
}

export function keptWayBack(): WayBack {
  try {
    return readWayBack(JSON.parse(sessionStorage.getItem(KEY) ?? 'null') ?? undefined);
  } catch {
    return {};
  }
}

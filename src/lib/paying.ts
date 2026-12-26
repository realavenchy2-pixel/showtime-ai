import { router } from 'expo-router';

// Going off to pay and coming back to the same spot. Checkout leaves the app, so where the artist was
// and what they were doing is kept on this tab until they're back.

/** What they were in the middle of, for the button that takes them back to it. */
export type Doing = 'export' | 'plan' | 'anime';

export interface WayBack {
  back?: string;
  doing?: Doing;
}

/** Only a page of this app: never a link to somewhere else that came in on the address. */
export function inApp(path: unknown): string | undefined {
  return typeof path === 'string' && /^\/(?![/\\])/.test(path) ? path : undefined;
}

export function readWayBack(input: { back?: unknown; doing?: unknown } | undefined): WayBack {
  const back = inApp(input?.back);
  return back ? { back, ...(input?.doing === 'export' || input?.doing === 'plan' || input?.doing === 'anime' ? { doing: input.doing } : {}) } : {};
}

/** "Continue export", "Continue plan", "Draw my anime": the button after paying. */
export function wayBackLabel({ back, doing }: WayBack): string {
  if (!back) return 'Make a video';
  return doing === 'export' ? 'Continue export' : doing === 'plan' ? 'Continue plan' : doing === 'anime' ? 'Draw my anime' : 'Back to your video';
}

/** The paywall, knowing where to go after. */
export function paywallPath({ back, doing }: WayBack = {}): string {
  const query = [back ? `back=${encodeURIComponent(back)}` : '', back && doing ? `doing=${doing}` : ''].filter(Boolean).join('&');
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

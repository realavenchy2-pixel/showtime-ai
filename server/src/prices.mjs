// What things cost, in dollars, and nothing else: there's no plan to be on and no credits to work out. An
// artist pays for what they make as they make it, out of a balance that's in dollars too. The app shows the
// same numbers (src/engine/pricing.ts); a server test keeps the two in step.
//
// What each one costs us, 2026-12: a hook under $1 to make, a whole video where they are $1.50 to $6, an anime
// snippet $4.50 to $7.50, a minute in new places $6 at 720p, half a minute of 1440p or 4K $2.40 and with max
// detail $7.80. A minute on a call with the director is about $0.21, the thinking behind it included.

export const PRICES = {
  /** One take of the part that hits, up to 30 seconds, shot where they are. */
  hook: 9,
  /** A whole video shot where they are, any length. */
  video: 19,
  /** An anime snippet, up to 30 seconds, redos included. Never the free one: every second of it is made. */
  anime: 19,
  /** A minute of a video in new places. */
  minute: 39,
  /** 1440p or 4K, for each half minute of finished video. */
  size: 5,
  /** Max detail on top of it, the same. */
  detail: 10,
};

/**
 * Hooks are on the house until paying opens, so nobody's stopped at a door that isn't open yet. One costs us about seven
 * cents: the listening. It ends by itself the day the live payment key goes in. The app has the same switch
 * (src/engine/pricing.ts), and it's Avery's to turn.
 */
export const HOOKS_FREE_TILL_PAYING = true;

/** What can be put on a balance: the exact amount (`add`, whole dollars), or more at once with extra on top. */
export const LOADS = { add50: { pay: 50, gives: 60 }, add100: { pay: 100, gives: 130 } };
export const ADD_LEAST = 5;
export const ADD_MOST = 500;

/**
 * Seconds a "minute" in new places and a "half minute" of a bigger size really cover. A part of a song is
 * whole bars, so half a minute of it can run 32 seconds, and nobody should pay twice for that.
 */
export const MINUTE_SEC = 65;
export const SIZE_SEC = 35;

/** How much of a video's price can go into making it, redos and all: shot where they are or drawn, and in new places (where the switch itself is on top). */
export const MAKING_SHARE = { home: 0.6, places: 0.3 };
/** How much of what somebody pays in can go to their director's time: calls, chat, looks at takes. */
export const TALKING_SHARE = 0.3;

/** Minutes of footage in new places, at least one. */
export const minutesOf = (seconds) => Math.max(1, Math.ceil(Number(seconds || 0) / MINUTE_SEC - 1e-6));

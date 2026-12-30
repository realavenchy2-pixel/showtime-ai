// What things cost, in dollars, and nothing else: there's no plan to be on and no credits to work out. An
// artist pays for what they make as they make it, out of a balance that's in dollars too. The app shows the
// same numbers (src/engine/pricing.ts); a server test keeps the two in step.
//
// What each one costs us, 2026-12: a hook about 10 cents to make and under $1 with cutaways in it, a whole video
// where they are $1.50 to $6, an anime or a game about $2.40 for 15 seconds and $4 for 30, a minute in new places $6 at 720p, half a minute
// of 1440p or 4K $2.40 and with max detail $7.80. A minute on a call with the director is about $0.21, the
// thinking behind it included. The card fee is 2.9% and 30 cents.
//
// Every sale has to make money, the worst one too: somebody who uses up everything their video and their
// director's time come with, and paid out of the load with the most extra on it. That's what MAKING and
// TALKING_SHARE are set by, and prices.test.mjs does the sum.

export const PRICES = {
  /** One take of the part that hits, up to 30 seconds, shot where they are. The first one's free. */
  hook: 9,
  /** A whole video shot where they are, any length. */
  video: 17,
  /** An anime or a video game snippet, 15 seconds of it, a couple of redos included. Never the free one: every second of it is made. */
  anime: 6,
  /** The same, 30 seconds. */
  anime30: 10,
  /** A minute of a video in new places. */
  minute: 39,
  /** 1440p or 4K, for each half minute of finished video. */
  size: 5,
  /** Max detail on top of it, the same. */
  detail: 10,
};

/** What can be put on a balance: the exact amount (`add`, whole dollars), or more at once with extra on top. The first one is three hooks. */
export const LOADS = { add24: { pay: 24, gives: 27 }, add50: { pay: 50, gives: 55 }, add100: { pay: 100, gives: 120 } };
export const ADD_LEAST = 5;
export const ADD_MOST = 500;

/**
 * Seconds a "minute" in new places and a "half minute" of a bigger size really cover. A part of a song is
 * whole bars, so half a minute of it can run 32 seconds, and nobody should pay twice for that.
 */
export const MINUTE_SEC = 65;
export const SIZE_SEC = 35;

/** The most that can go into making each one, redos and all, in dollars. For a `minute` in new places it's on top of the switch itself. */
export const MAKING = { hook: 3, video: 7.25, anime: 3.6, anime30: 6.2, minute: 9.5 };
/** The same for the free first one, and what a free account's director can cost in all: calls, chat, looks at takes. */
export const FREE_MAKING = 1.5;
export const FREE_TALKING = 1.5;
/** How much of every dollar somebody pays in can go to their director's time. */
export const TALKING_SHARE = 0.22;
/** Minutes face to face with their director: what comes with an account, once, and with every dollar paid in. */
export const FACE_MINUTES = { start: 3, perUsd: 1 };

/** Minutes of footage in new places, at least one. */
export const minutesOf = (seconds) => Math.max(1, Math.ceil(Number(seconds || 0) / MINUTE_SEC - 1e-6));

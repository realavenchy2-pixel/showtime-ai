import { describe, expect, it } from 'vitest';

import { ANIME_SECONDS, animeSlots } from '../../src/engine/anime.ts';
import { ADD_LEAST, buys, FACE_MINUTES as FACE, LOADS as SHOWN, MINUTE_SEC as APP_MINUTE, minutesOf as appMinutes, PRICE, SIZE_SEC as APP_SIZE } from '../../src/engine/pricing.ts';
import { drawUsd, moveUsd } from '../src/anime.mjs';
import * as server from '../src/prices.mjs';

describe('the price on the screen and the price taken', () => {
  it('are the same numbers', () => {
    expect({ ...PRICE }).toEqual(server.PRICES);
    expect(Object.fromEntries(SHOWN.map((l) => [l.item, { pay: l.pay, gives: l.gives }]))).toEqual(server.LOADS);
    expect([ADD_LEAST, APP_MINUTE, APP_SIZE]).toEqual([server.ADD_LEAST, server.MINUTE_SEC, server.SIZE_SEC]);
    for (const s of [0, 30, 65, 66, 200, 600]) expect(appMinutes(s)).toBe(server.minutesOf(s));
  });

  const stripe = (usd) => usd * 0.029 + 0.3;
  /** What a minute in a new place costs to switch at 720p, before anything else. */
  const SWITCHED = 6.5;
  /**
   * What's left of one sale at its very worst: everything a video can use up, all the director's time the money
   * brings, and the card. `real` is how much of the price was real money, when it came out of a bigger load.
   */
  const left = (kind, real = 1) => {
    const got = server.PRICES[kind] * real;
    return got - server.MAKING[kind] - (kind === 'minute' ? SWITCHED : 0) - got * server.TALKING_SHARE - (real < 1 ? got * 0.029 : stripe(got));
  };

  /** What a dollar on a balance was worth in real money, out of the load with the most extra on it. */
  const best = Math.min(...Object.values(server.LOADS).map((l) => l.pay / l.gives));

  it('leave money on the table for us, whatever gets made', () => {
    // Paid as they go, somebody who uses up every bit of it still leaves us a third of a hook and a whole video.
    for (const kind of ['hook', 'video', 'minute']) expect(left(kind) / server.PRICES[kind]).toBeGreaterThan(0.3);
    for (const kind of ['anime', 'anime30']) expect(left(kind) / server.PRICES[kind]).toBeGreaterThan(0.1);
    // And out of the load with the most extra on it, nothing's ever sold at a loss.
    for (const kind of Object.keys(server.MAKING)) expect(left(kind, best)).toBeGreaterThan(0);
    // The least there is to pay is never eaten by the card fee.
    expect(stripe(server.ADD_LEAST) / server.ADD_LEAST).toBeLessThan(0.1);
    expect(buys(server.LOADS.add50.gives)).toMatch(/6 hooks/);
  });

  it('and so does a bigger size', () => {
    // All 35 seconds a half minute covers, at what each one costs us, with the director's time the money brings.
    for (const [price, second] of [[server.PRICES.size, 0.08], [server.PRICES.size + server.PRICES.detail, 0.26]]) {
      expect(price - server.SIZE_SEC * second - price * server.TALKING_SHARE - stripe(price)).toBeGreaterThan(0.5);
      const real = price * best;
      expect(real - server.SIZE_SEC * second - real * server.TALKING_SHARE - real * 0.029).toBeGreaterThan(0);
    }
  });

  it('leave room to make it: the usual one never comes near its limit', () => {
    // Cutaways are 40 cents for five seconds, and at most a quarter of a video: two in a hook, nine in three minutes.
    expect(server.MAKING.hook).toBeGreaterThan(2 * 0.4 * 3);
    expect(server.MAKING.video).toBeGreaterThan(9 * 0.4 * 2);
  });

  it.each(ANIME_SECONDS)('and a snippet of %i seconds has its story, its hero and every shot in it, and a couple of redos on the dearer engine', (seconds) => {
    // Songs run at every speed, so the cuts do too.
    for (const bpm of [70, 95, 140, 168])
      for (const style of ['cel', 'game']) {
        const shots = animeSlots({ bpm, downbeatSec: 0 }, { start: 0, end: seconds }).map((s) => s.end - s.start + 0.2);
        const all = 0.05 + drawUsd(style, true) + shots.reduce((sum, s) => sum + drawUsd(style, false) + moveUsd({ style }, s), 0);
        const redo = moveUsd({ style, backup: true }, seconds / shots.length + 0.2);
        expect(server.MAKING[seconds > 20 ? 'anime30' : 'anime'] - all, `${bpm} bpm ${style}: ${all.toFixed(2)} to make, ${redo.toFixed(2)} a redo`).toBeGreaterThan(2 * redo);
      }
  });

  it('and somebody who never pays can only cost so much', () => {
    // A minute with the director is about 21 cents, so their minutes fit in what a free account gets, with chat to spare.
    expect(server.FACE_MINUTES.start * 0.21).toBeLessThan(server.FREE_TALKING / 2);
    expect(server.FREE_TALKING + server.FREE_MAKING).toBeLessThanOrEqual(3);
    // A minute for every dollar is what the dollar's share pays for, and the app says the same minutes.
    expect(server.FACE_MINUTES.perUsd * 0.21).toBeLessThanOrEqual(server.TALKING_SHARE);
    expect(FACE).toEqual(server.FACE_MINUTES);
  });
});

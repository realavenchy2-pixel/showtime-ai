import { describe, expect, it } from 'vitest';

import { ADD_LEAST, buys, HOOKS_FREE_TILL_PAYING, LOADS as SHOWN, MINUTE_SEC as APP_MINUTE, minutesOf as appMinutes, PRICE, SIZE_SEC as APP_SIZE } from '../../src/engine/pricing.ts';
import * as server from '../src/prices.mjs';

describe('the price on the screen and the price taken', () => {
  it('are the same numbers', () => {
    expect({ ...PRICE }).toEqual(server.PRICES);
    expect(HOOKS_FREE_TILL_PAYING).toBe(server.HOOKS_FREE_TILL_PAYING);
    expect(Object.fromEntries(SHOWN.map((l) => [l.item, { pay: l.pay, gives: l.gives }]))).toEqual(server.LOADS);
    expect([ADD_LEAST, APP_MINUTE, APP_SIZE]).toEqual([server.ADD_LEAST, server.MINUTE_SEC, server.SIZE_SEC]);
    for (const s of [0, 30, 65, 66, 200, 600]) expect(appMinutes(s)).toBe(server.minutesOf(s));
  });

  it('leave money on the table for us, whatever gets made', () => {
    const stripe = (usd) => usd * 0.029 + 0.3;
    // At its very worst: everything a video can use up, all the director's time it brings, and the card.
    for (const kind of ['hook', 'video', 'anime']) expect(server.PRICES[kind] - server.PRICES[kind] * (server.MAKING_SHARE.home + server.TALKING_SHARE) - stripe(server.PRICES[kind])).toBeGreaterThan(0);
    // A minute in a new place costs $6 to switch at 720p before anything else.
    expect(server.PRICES.minute - 6.5 - server.PRICES.minute * (server.MAKING_SHARE.places + server.TALKING_SHARE) - stripe(server.PRICES.minute)).toBeGreaterThan(5);
    // The least there is to pay is never eaten by the card fee.
    expect(stripe(server.ADD_LEAST) / server.ADD_LEAST).toBeLessThan(0.1);
    expect(buys(server.LOADS.add50.gives)).toMatch(/6 hooks/);
  });
});

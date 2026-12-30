import { describe, expect, it } from 'vitest';

import { keepUp } from '../keepUp';

/** Plays a picture that starts this far off the song, on a 60 Hz screen, until it's on it. */
function chase(from: number): { seconds: number; told: number; end: number } {
  let [drift, told, was] = [from, 0, 1];
  for (let i = 0; i < 600; i++) {
    const rate = keepUp(drift);
    if (rate !== was) told += 1;
    was = rate;
    if (rate === 1) return { seconds: i / 60, told, end: drift };
    drift += (rate - 1) / 60;
  }
  return { seconds: 10, told, end: drift };
}

describe('keeping the picture on the song', () => {
  it('leaves it alone when it is within a frame', () => {
    for (const drift of [0, 0.02, -0.029]) expect(keepUp(drift)).toBe(1);
  });

  it('is back on it in about a second, and only ever tells the player a few speeds', () => {
    for (const from of [-0.3, -0.15, -0.05, 0.05, 0.15, 0.3]) {
      const { seconds, told, end } = chase(from);
      expect(Math.abs(end)).toBeLessThan(0.03);
      expect(seconds).toBeLessThan(2);
      expect(told).toBeLessThan(6);
    }
  });

  it('never goes so fast or so slow that anybody sees it', () => {
    for (const drift of [-5, -0.3, 0.3, 5]) {
      expect(keepUp(drift)).toBeGreaterThanOrEqual(0.82);
      expect(keepUp(drift)).toBeLessThanOrEqual(1.2);
    }
  });
});

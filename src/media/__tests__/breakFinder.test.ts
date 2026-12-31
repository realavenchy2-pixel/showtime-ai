import { describe, expect, it } from 'vitest';

import { breaksIn, GLANCE, GLANCES, type Glance } from '../breakFinder';

// Where a video cuts, on pictures made up here: rooms with their own shapes in them, a camera that never holds still,
// lights that go off, and a hit on the beat.

/** A place: a few soft shapes in fixed spots, looked at from wherever the camera's gone. */
const place = (seed: number) => {
  const spots = Array.from({ length: 7 }, (_, i) => {
    const at = (k: number) => (Math.abs(Math.sin(seed * 97.3 + i * 31.7 + k * 11.1)) * 1000) % 1;
    return { x: at(1), y: at(2), r: 0.08 + at(3) * 0.2, c: [at(4), at(5), at(6)] };
  });
  return (dx: number, dy: number, zoom = 1, light = 1): Uint8Array => {
    const px = new Uint8Array(GLANCE * GLANCE * 3);
    for (let y = 0; y < GLANCE; y++)
      for (let x = 0; x < GLANCE; x++) {
        const u = ((x + 0.5) / GLANCE - 0.5) / zoom + 0.5 + dx;
        const v = ((y + 0.5) / GLANCE - 0.5) / zoom + 0.5 + dy;
        for (let c = 0; c < 3; c++) {
          const sum = spots.reduce((n, s) => n + s.c[c] * Math.exp(-((u - s.x) ** 2 + (v - s.y) ** 2) / (2 * s.r * s.r)), 0.05);
          px[(y * GLANCE + x) * 3 + c] = Math.min(255, sum * 90 * light);
        }
      }
    return px;
  };
};

/** A handheld camera: it walks in, drifts and shakes the whole way through. */
const shoot = (shots: { seed: number; sec: number; light?: number }[], change?: (px: Uint8Array, t: number) => Uint8Array): Glance[] => {
  const out: Glance[] = [];
  let begun = 0;
  for (const { seed, sec, light } of shots) {
    const look = place(seed);
    for (let i = Math.ceil(begun * GLANCES); i / GLANCES < begun + sec - 1e-6; i++) {
      const t = i / GLANCES;
      const px = look(0.05 * Math.sin(t * 1.3) + 0.008 * Math.sin(t * 19), 0.04 * Math.cos(t * 0.9) + 0.006 * Math.sin(t * 23), 1 + (t - begun) * 0.03, light);
      out.push({ t, px: change ? change(px, t) : px });
    }
    begun += sec;
  }
  return out;
};
const near = (found: number[], real: number[]) => {
  expect(found).toHaveLength(real.length);
  found.forEach((t, i) => expect(Math.abs(t - real[i])).toBeLessThan(0.1));
};

describe('where a video cuts', () => {
  it('is found with a camera that never stops moving, in a dark room as well', () => {
    const session = [1, 2, 1, 3, 1, 4, 1];
    const secs = [7.55, 2.92, 14.8, 2.9, 10.95, 3.43, 8.6];
    const real = secs.slice(0, -1).map((_, i) => secs.slice(0, i + 1).reduce((a, b) => a + b, 0));
    near(breaksIn(shoot(session.map((seed, i) => ({ seed, sec: secs[i] })))), real);
    near(breaksIn(shoot(session.map((seed, i) => ({ seed, sec: secs[i], light: 0.25 })))), real);
  });

  it("isn't a light going off, a hit on the beat, or the lights going down", () => {
    const flash = (px: Uint8Array, t: number) => (t > 2 && t < 2.2 ? px.map((v) => Math.min(255, v + 200)) : px);
    expect(breaksIn(shoot([{ seed: 1, sec: 6 }], flash))).toEqual([]);
    const down = (px: Uint8Array, t: number) => (t > 3 ? px.map((v) => v * 0.35) : px);
    expect(breaksIn(shoot([{ seed: 2, sec: 6 }], down))).toEqual([]);
    const other = place(9);
    const blip = (px: Uint8Array, t: number) => (t > 4 && t < 4.15 ? other(0, 0) : px);
    expect(breaksIn(shoot([{ seed: 1, sec: 6 }], blip))).toEqual([]);
    // A flash that hides a cut is still a cut, and only one.
    near(breaksIn(shoot([{ seed: 1, sec: 3 }, { seed: 4, sec: 3 }], (px, t) => (t >= 3 && t < 3.15 ? px.map((v) => Math.min(255, v + 220)) : px))), [3]);
  });

  it('has nothing to say about nothing', () => {
    expect(breaksIn([])).toEqual([]);
    expect(breaksIn(shoot([{ seed: 1, sec: 0.05 }]))).toEqual([]);
    const black = Array.from({ length: 30 }, (_, i) => ({ t: i / GLANCES, px: new Uint8Array(GLANCE * GLANCE * 3).map(() => (i * 7) % 3) }));
    expect(breaksIn(black)).toEqual([]);
  });
});

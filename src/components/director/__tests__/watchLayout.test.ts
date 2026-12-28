import { describe, expect, it } from 'vitest';

import { watchLayout } from '../watchLayout';

const phone = { desk: false, tall: false, edge: 16, gap: 12 };
const wide = (x: { width: number; height: number }) => x.width / x.height;

describe('watching a video together on a call', () => {
  it('gives a wide video the whole width, with the director under it', () => {
    const at = watchLayout({ width: 390, height: 350 }, phone);
    expect(at.video.width).toBe(390);
    expect(wide(at.video)).toBeCloseTo(16 / 9, 2);
    expect(at.beside).toBe(false);
    expect(at.video.height + 12 + at.face.height).toBeLessThanOrEqual(350);
    expect(at.face.height).toBeGreaterThan(100);
  });

  it('never loses the director on a small phone, and says less around them', () => {
    const at = watchLayout({ width: 375, height: 236 }, phone);
    expect(at.face.height).toBeGreaterThanOrEqual(64);
    expect(at.video.height + 12 + at.face.height).toBeLessThanOrEqual(236);
    expect(at.tight).toBe(true);
  });

  it('stands an upright video next to the director', () => {
    for (const height of [280, 350, 520]) {
      const at = watchLayout({ width: 390, height }, { ...phone, tall: true });
      expect(wide(at.video)).toBeCloseTo(9 / 16, 2);
      expect(at.beside).toBe(true);
      expect(at.video.height).toBeLessThanOrEqual(height);
      expect(at.video.width + at.face.width + 12 + 32).toBeLessThanOrEqual(390.01);
      expect(at.face.width).toBeGreaterThan(130);
    }
  });

  it('puts them side by side on a computer, both of them inside the room', () => {
    for (const tall of [false, true]) {
      const at = watchLayout({ width: 1440, height: 600 }, { ...phone, desk: true, tall });
      expect(at.video.height).toBeLessThanOrEqual(600);
      expect(at.video.width + at.face.width + 12 + 32).toBeLessThanOrEqual(1440);
      expect(at.beside).toBe(true);
    }
  });
});

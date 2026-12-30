import { describe, expect, it } from 'vitest';

import { onPhone } from '../onPhone';

const POST = 9 / 16;

describe('the picture on a phone', () => {
  it("goes edge to edge on an iPhone with its browser's bars up, a sliver off each end", () => {
    // 12 to 14, 15 and 16, 16 Pro, the big ones, the mini.
    for (const [width, height] of [[390, 664], [393, 659], [402, 681], [430, 739], [440, 763], [375, 629]]) {
      const at = onPhone({ width, height }, POST);
      expect(at.width).toBe(width);
      expect(at.top).toBeLessThan(0);
      // What's lost is never more than a twentieth at either end.
      expect(-at.top / at.height).toBeLessThan(0.05);
      expect(at.height + 2 * at.top).toBeGreaterThanOrEqual(height - 1);
    }
  });

  it('is all there on a taller phone, from the top, with the room left under it', () => {
    expect(onPhone({ width: 390, height: 844 }, POST)).toEqual({ width: 390, height: 693, top: 0 });
  });

  it('is all there on a small phone and on a computer, where filling it would cut the hat off', () => {
    expect(onPhone({ width: 375, height: 553 }, POST)).toEqual({ width: 311, height: 553, top: 0 });
    expect(onPhone({ width: 1280, height: 720 }, POST)).toEqual({ width: 405, height: 720, top: 0 });
  });
});

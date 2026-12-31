import { describe, expect, it } from 'vitest';

import { BILL, billAt, LIES_SEC, money, PHONE, seen, SHOES, throwsOver, type Spot } from '../whiteRoom';

const SONG = { bpm: 79, downbeatSec: 0.02 };
/** Where it is down the picture, 0 at the top. */
const down = (p: Spot) => 0.5 - seen(p)[1] / 2;

describe('the white room', () => {
  it('has their shoes where the recorder says they go, and their head in the picture', () => {
    expect(down([0, 0, 0])).toBeCloseTo(SHOES, 3);
    expect(down([0, 1.75, 0])).toBeGreaterThan(0.12);
    expect(down([0, 1.75, 0])).toBeLessThan(0.3);
    // Straight ahead at eye height is above the middle: the phone's tipped down.
    expect(down([0, PHONE.height, -3])).toBeLessThan(0.5);
    expect(seen([0.3, 1, 0])[0]).toBeGreaterThan(0);
  });

  it('is bigger the closer it gets', () => {
    const wide = (z: number) => seen([0.1, 1.4, z])[0] - seen([-0.1, 1.4, z])[0];
    expect(wide(1)).toBeGreaterThan(wide(0) * 1.8);
  });

  it('works for a phone on its side too', () => {
    const [x, y] = seen([0.4, 1.2, 0], false);
    expect(Math.abs(x)).toBeLessThan(1);
    expect(Math.abs(y)).toBeLessThan(1);
    expect(seen([0.4, 1.2, 0])[0]).toBeGreaterThan(x);
  });
});

describe('the money', () => {
  const start = 10;
  const throws = throwsOver(SONG, start, start + 15);
  const bills = money(start, throws);

  it('goes up on the one, and never so late nobody sees it', () => {
    expect(throws.length).toBeGreaterThan(1);
    for (const t of throws) {
      const bars = (t - SONG.downbeatSec) / (240 / SONG.bpm);
      expect(bars).toBeCloseTo(Math.round(bars), 2);
      expect(t).toBeGreaterThan(start);
      expect(t).toBeLessThan(start + 14.3);
    }
    // A song that counts double gets it just as often.
    expect(throwsOver({ bpm: 158, downbeatSec: 0.02 }, start, start + 15)).toEqual(throws);
  });

  it('is the same every time, so the file has the money the preview had', () => {
    expect(money(start, throws)).toEqual(bills);
    expect(bills.slice(-4).map((b) => billAt(b, start + 9))).toEqual(money(start, throws).slice(-4).map((b) => billAt(b, start + 9)));
  });

  it('is on the floor and in the air from the first frame', () => {
    const poses = bills.flatMap((b) => billAt(b, start) ?? []);
    expect(poses.filter((p) => p.down).length).toBeGreaterThan(30);
    const inPicture = poses.filter((p) => !p.down && Math.abs(seen(p.at)[0]) < 1 && Math.abs(seen(p.at)[1]) < 1);
    expect(inPicture.length).toBeGreaterThan(2);
  });

  it('comes from over the picture and lands flat on the floor', () => {
    for (const b of bills.filter((x) => x.at !== undefined)) {
      expect(billAt(b, b.at! - 0.01)).toBeUndefined();
      expect(seen(billAt(b, b.at! + 0.001)!.at)[1]).toBeGreaterThan(0.95);
      const landed = billAt(b, b.at! + b.fall + 0.01)!;
      expect(landed.down).toBe(true);
      expect(landed.at[1]).toBeLessThan(0.02);
      expect(Math.abs(landed.out[1])).toBeCloseTo(1, 5);
      // Right before it lands it's nearly there: it doesn't jump.
      const before = billAt(b, b.at! + b.fall - 0.004)!;
      expect(Math.hypot(before.at[0] - landed.at[0], before.at[1] - landed.at[1], before.at[2] - landed.at[2])).toBeLessThan(0.03);
      expect(billAt(b, b.at! + b.fall + LIES_SEC + 0.1)).toBeUndefined();
    }
  });

  it('keeps its shape however it turns', () => {
    const size = ([x, y, z]: Spot) => Math.hypot(x, y, z);
    const dot = (a: Spot, b: Spot) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (let t = start; t < start + 15; t += 0.37)
      for (const p of bills.flatMap((b) => billAt(b, t) ?? [])) {
        for (const v of [p.along, p.across, p.out]) expect(size(v)).toBeCloseTo(1, 6);
        expect(dot(p.along, p.across)).toBeCloseTo(0, 6);
        expect(dot(p.along, p.out)).toBeCloseTo(0, 6);
      }
    expect(BILL.long).toBeGreaterThan(BILL.tall * 2);
  });
});

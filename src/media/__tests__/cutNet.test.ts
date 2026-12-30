import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { canCut, CUTOUT, Cutter, pack, pictureSize, TOO_UNSURE, unpack } from '../cutNet';

// A real frame of a take, small: sunglasses, a hat the color of the wall, a flag behind him.

const buffer = (path: string): ArrayBuffer => {
  const file = readFileSync(path);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;
};
const file = () => buffer(join(__dirname, '../../../public/cut.bin'));
const [SW, SH] = [96, 160];
const small = new Uint8Array(buffer(join(__dirname, 'face.rgb')));

/** The frame as big as it's looked at, moved this far to the side of the room it's in. */
function frame(w: number, h: number, aside = 0): Uint8Array {
  const out = new Uint8Array(w * h * 4).fill(255);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const from = (Math.floor((y / h) * SH) * SW + Math.max(0, Math.min(SW - 1, Math.floor((x / w) * SW) - aside))) * 3;
      out.set(small.subarray(from, from + 3), (y * w + x) * 4);
    }
  return out;
}

describe('cutting somebody out of the room', () => {
  const { w, h } = pictureSize(1080, 1920);

  it('tells him from the room behind him, hat and all, in every frame', async () => {
    expect(canCut()).toBe(true);
    const cutter = (await Cutter.open(file(), w, h))!;
    const picture = frame(w, h);
    const out = [0, 1, 2, 3].flatMap((i) => cutter.push(i / 24, picture)).concat(cutter.end());
    expect(out.map((o) => Math.round(o.t * 24))).toEqual([0, 1, 2, 3]);
    for (const { pixels, unsure } of out) {
      expect(pixels).toHaveLength((w / 2) * (h / 2));
      const at = (x: number, y: number) => pixels[Math.floor(y * (h / 2)) * (w / 2) + Math.floor(x * (w / 2))];
      // His face, his chest and the front of his hat.
      for (const [x, y] of [[0.44, 0.33], [0.45, 0.6], [0.44, 0.22]]) expect(at(x, y)).toBeGreaterThan(220);
      // The ceiling, and the corner over his shoulder.
      for (const [x, y] of [[0.5, 0.03], [0.95, 0.05], [0.05, 0.04]]) expect(at(x, y)).toBeLessThan(30);
      expect(unsure).toBeLessThan(TOO_UNSURE);
    }
  });

  it('says so when nobody is there', async () => {
    const cutter = (await Cutter.open(file(), w, h))!;
    const wall = new Uint8Array(w * h * 4).fill(120);
    for (const o of [...cutter.push(0, wall), ...cutter.end()]) expect(o.pixels.every((v) => v < 60)).toBe(true);
    expect(cutter.end()).toBeDefined();
  });

  it('learns the room from pictures of any size first', async () => {
    const cutter = (await Cutter.open(file(), w, h))!;
    for (const aside of [-20, 0, 20]) cutter.study(frame(192, 320, aside), 192, 320);
    const [first] = [...cutter.push(0, frame(w, h)), ...cutter.end()];
    expect(first.t).toBe(0);
    expect(first.pixels[Math.floor(0.33 * (h / 2)) * (w / 2) + Math.floor(0.44 * (w / 2))]).toBeGreaterThan(220);
  });

  it("won't run on a file that isn't it", async () => {
    expect(await Cutter.open(new ArrayBuffer(8), w, h)).toBeUndefined();
    expect(await Cutter.open(new ArrayBuffer(4096), w, h)).toBeUndefined();
  });

  it('looks at any shape of video, never bigger than it needs', () => {
    for (const [a, b] of [[1080, 1920], [1920, 1080], [720, 1280], [1080, 1080], [1080, 1350], [640, 480]]) {
      const size = pictureSize(a, b);
      expect(Math.max(size.w, size.h)).toBeLessThanOrEqual(CUTOUT * 2);
      expect(size.w % 32).toBe(0);
      expect(size.h % 4).toBe(0);
      expect(size.w / size.h).toBeCloseTo(a / b, 0);
    }
  });
});

describe('keeping one for every frame', () => {
  it('packs down to almost nothing and comes back the same, to a sixteenth', () => {
    const page = new Uint8Array(176 * 320);
    for (let i = 0; i < page.length; i++) page[i] = Math.max(0, Math.min(255, (60 - Math.abs((i % 176) - 88)) * 32));
    const small = pack(page);
    expect(small.length).toBeLessThan(page.length / 8);
    const back = unpack(small, new Uint8Array(page.length));
    expect(back.every((v, i) => Math.abs(v - page[i]) <= 16)).toBe(true);
    expect([back[88], back[0]]).toEqual([255, 0]);
    // One long stretch, longer than a run can say at once.
    const all = new Uint8Array(200_000).fill(255);
    expect(unpack(pack(all), new Uint8Array(all.length)).every((v) => v === 255)).toBe(true);
  });
});

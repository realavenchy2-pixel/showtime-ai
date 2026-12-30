import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { finder, findFaces, mainFace, openNet, type Face } from '../faceNet';

// A real frame of a take, sunglasses, hat and all, next to what the original net says about the same picture.

const buffer = (path: string): ArrayBuffer => {
  const file = readFileSync(path);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;
};
const net = openNet(buffer(join(__dirname, '../../../public/face.bin')));

function frame(): Uint8ClampedArray {
  const rgb = new Uint8Array(buffer(join(__dirname, 'face.rgb')));
  const out = new Uint8ClampedArray((rgb.length / 3) * 4).fill(255);
  for (let i = 0; i < rgb.length / 3; i++) out.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  return out;
}

describe('finding a face on the device', () => {
  it('finds the artist, right where the original does', async () => {
    let turns = 0;
    const faces = await findFaces(net!, frame(), 96, 160, () => {
      turns++;
    });
    expect(faces).toHaveLength(1);
    const [face] = faces;
    expect(face.x).toBeCloseTo(0.4434, 3);
    expect(face.y).toBeCloseTo(0.3138, 3);
    expect(face.w).toBeCloseTo(0.1805, 3);
    expect(face.h).toBeCloseTo(0.1289, 3);
    expect(face.score).toBeCloseTo(0.8477, 3);
    // The rest of the page gets its turn while it looks.
    expect(turns).toBeGreaterThan(10);
  });

  it('says nobody is there when nobody is', async () => {
    expect(await findFaces(net!, new Uint8ClampedArray(96 * 160 * 4).fill(40), 96, 160)).toEqual([]);
    expect(mainFace([])).toBeUndefined();
  });

  it("won't run on a file that isn't it", () => {
    expect(openNet(new ArrayBuffer(12))).toBeUndefined();
  });

  it('follows whoever is up front, not somebody behind them', () => {
    const face = (over: Partial<Face>): Face => ({ x: 0.5, y: 0.3, w: 0.2, h: 0.14, score: 0.9, ...over });
    const behind = face({ x: 0.9, w: 0.06, h: 0.04, score: 0.95 });
    expect(mainFace([behind, face({})])!.x).toBe(0.5);
    // A big blur it's barely sure of doesn't win over them either.
    expect(mainFace([face({}), face({ x: 0.1, w: 0.22, h: 0.15, score: 0.61 })])!.x).toBe(0.5);
  });
});

describe('going through a take', () => {
  /** The same frame twice as big: what the recorder keeps. */
  const big = (): Uint8ClampedArray => {
    const small = frame();
    const out = new Uint8ClampedArray(192 * 320 * 4);
    for (let y = 0; y < 320; y++) for (let x = 0; x < 192; x++) out.set(small.subarray(((y >> 1) * 96 + (x >> 1)) * 4, ((y >> 1) * 96 + (x >> 1)) * 4 + 4), (y * 192 + x) * 4);
    return out;
  };

  it('looks at a small picture first, and that is enough up close', async () => {
    let turns = 0;
    const find = finder(net!, () => {
      turns++;
    });
    const face = await find(big(), 192, 320);
    expect(face!.x).toBeCloseTo(0.4434, 3);
    const once = turns;
    // Nobody there: it has another go at the full size before it says so.
    turns = 0;
    expect(await find(new Uint8ClampedArray(192 * 320 * 4).fill(40), 192, 320)).toBeUndefined();
    expect(turns).toBe(once * 2);
  });

  it('stays with the bigger picture once somebody is that far away', async () => {
    // The artist at a third of the size, in the middle of a plain room.
    const small = frame();
    const room = new Uint8ClampedArray(192 * 320 * 4).fill(90);
    for (let y = 0; y < 106; y++)
      for (let x = 0; x < 64; x++) {
        const from = (Math.floor(y * 1.5) * 96 + Math.floor(x * 1.5)) * 4;
        room.set(small.subarray(from, from + 4), ((y + 100) * 192 + x + 64) * 4);
      }
    let turns = 0;
    const find = finder(net!, () => {
      turns++;
    });
    const face = await find(room, 192, 320);
    expect(face!.x).toBeCloseTo((64 + 0.4434 * 64) / 192, 1);
    expect(face!.y).toBeCloseTo((100 + 0.3138 * 106) / 320, 1);
    const twice = turns;
    turns = 0;
    await find(room, 192, 320);
    expect(turns).toBe(twice / 2);
  });
});

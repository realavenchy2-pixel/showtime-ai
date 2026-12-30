// Where a face is in a small picture, worked out on the device: no picture leaves the phone, there's nothing to pay
// for, and it works before anybody signs in. It's YuNet, a face finder of 51 thousand numbers, small enough to run
// with plain arithmetic in every browser.
//
// YuNet, Copyright (c) 2020 Shiqi Yu, MIT License: https://github.com/ShiqiYu/libfacedetection. The numbers are
// face_detection_yunet_2023mar from OpenCV Zoo, without the part that finds eyes and mouths, at half precision
// (public/face.bin, made and checked against the original on 2026-12-29).

export interface Face {
  /** The middle of it, and how big it is, 0 to 1 of the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** How sure it is, 0 to 1. */
  score: number;
}

/** What it looks at. Every side is a multiple of 64, so half of it works too. */
export const LOOKS_AT = { tall: { w: 192, h: 320 }, wide: { w: 320, h: 192 } };
/** How many numbers it's made of. */
const SIZE = 50_854;
/** Less sure than this and it's a lamp, or a fist. */
const SURE = 0.6;

/** What the net knows, out of its file. Undefined when that isn't it. */
export function openNet(file: ArrayBuffer): Float32Array | undefined {
  if (file.byteLength !== SIZE * 2) return undefined;
  const half = new DataView(file);
  const net = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    const v = half.getUint16(i * 2, true);
    const e = (v >> 10) & 31;
    const m = v & 1023;
    const size = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
    net[i] = v & 0x8000 ? -size : size;
  }
  return net;
}

/** A stack of sheets the same size: `n` of them, `w` by `h`. */
interface Sheets {
  n: number;
  w: number;
  h: number;
  v: Float32Array;
}

/** Takes its numbers off the front of the net, one layer after the other. */
class Reader {
  private at = 0;
  constructor(private readonly net: Float32Array) {}
  take(n: number): Float32Array {
    this.at += n;
    return this.net.subarray(this.at - n, this.at);
  }
}

/** The first look: every other pixel, with the ones around it. */
function first(x: Sheets, n: number, r: Reader): Sheets {
  const k = r.take(n * x.n * 9);
  const b = r.take(n);
  const w = x.w / 2;
  const h = x.h / 2;
  const v = new Float32Array(n * w * h);
  for (let o = 0; o < n; o++)
    for (let y = 0; y < h; y++)
      for (let c = 0; c < w; c++) {
        let sum = b[o];
        for (let i = 0; i < x.n; i++)
          for (let dy = 0; dy < 3; dy++) {
            const sy = y * 2 + dy - 1;
            if (sy < 0 || sy >= x.h) continue;
            for (let dx = 0; dx < 3; dx++) {
              const sx = c * 2 + dx - 1;
              if (sx >= 0 && sx < x.w) sum += k[(o * x.n + i) * 9 + dy * 3 + dx] * x.v[(i * x.h + sy) * x.w + sx];
            }
          }
        v[(o * h + y) * w + c] = sum > 0 ? sum : 0;
      }
  return { n, w, h, v };
}

/** Mixes the sheets, pixel by pixel, then looks around in each one of them. */
function block(x: Sheets, n: number, r: Reader, cut = true): Sheets {
  const size = x.w * x.h;
  const mix = r.take(n * x.n);
  const mb = r.take(n);
  const look = r.take(n * 9);
  const lb = r.take(n);
  const { w, h } = x;
  const v = new Float32Array(n * size);
  const sheet = new Float32Array(size);
  for (let o = 0; o < n; o++) {
    sheet.fill(mb[o]);
    // Four sheets at a time: a third of the trips to memory.
    let i = 0;
    for (; i + 4 <= x.n; i += 4) {
      const [k0, k1, k2, k3] = [mix[o * x.n + i], mix[o * x.n + i + 1], mix[o * x.n + i + 2], mix[o * x.n + i + 3]];
      const a = i * size;
      for (let p = 0; p < size; p++) sheet[p] += k0 * x.v[a + p] + k1 * x.v[a + size + p] + k2 * x.v[a + 2 * size + p] + k3 * x.v[a + 3 * size + p];
    }
    for (; i < x.n; i++) {
      const k = mix[o * x.n + i];
      for (let p = 0; p < size; p++) sheet[p] += k * x.v[i * size + p];
    }
    const q = o * 9;
    const [a0, a1, a2, b0, b1, b2, c0, c1, c2] = look.subarray(q, q + 9);
    const to = o * size;
    for (let y = 0; y < h; y++) {
      const up = y > 0;
      const down = y < h - 1;
      for (let c = 0; c < w; c++) {
        const p = y * w + c;
        const left = c > 0;
        const right = c < w - 1;
        let sum = lb[o] + b1 * sheet[p];
        if (left) sum += b0 * sheet[p - 1];
        if (right) sum += b2 * sheet[p + 1];
        if (up) {
          sum += a1 * sheet[p - w];
          if (left) sum += a0 * sheet[p - w - 1];
          if (right) sum += a2 * sheet[p - w + 1];
        }
        if (down) {
          sum += c1 * sheet[p + w];
          if (left) sum += c0 * sheet[p + w - 1];
          if (right) sum += c2 * sheet[p + w + 1];
        }
        v[to + p] = cut && sum < 0 ? 0 : sum;
      }
    }
  }
  return { n, w, h, v };
}

/** The strongest of every four. */
function half(x: Sheets): Sheets {
  const w = x.w / 2;
  const h = x.h / 2;
  const v = new Float32Array(x.n * w * h);
  for (let i = 0; i < x.n; i++)
    for (let y = 0; y < h; y++)
      for (let c = 0; c < w; c++) {
        const p = (i * x.h + y * 2) * x.w + c * 2;
        v[(i * h + y) * w + c] = Math.max(x.v[p], x.v[p + 1], x.v[p + x.w], x.v[p + x.w + 1]);
      }
  return { n: x.n, w, h, v };
}

/** A smaller stack, spread out over a bigger one. */
function onto(small: Sheets, big: Sheets): Sheets {
  const v = new Float32Array(big.v.length);
  for (let i = 0; i < big.n; i++)
    for (let y = 0; y < big.h; y++)
      for (let c = 0; c < big.w; c++) {
        const p = (i * big.h + y) * big.w + c;
        v[p] = big.v[p] + small.v[(i * small.h + (y >> 1)) * small.w + (c >> 1)];
      }
  return { ...big, v };
}

const chance = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * The faces in a picture, the surest first. `pixels` is what a canvas gives, four numbers a pixel, at one of the
 * sizes it looks at. `rest` is waited on between layers, so a page that's busy with something else stays smooth.
 */
export async function findFaces(net: Float32Array, pixels: ArrayLike<number>, w: number, h: number, rest?: () => Promise<void> | void): Promise<Face[]> {
  const size = w * h;
  const v = new Float32Array(3 * size);
  // Blue first: it was taught that way.
  for (let p = 0; p < size; p++) {
    v[p] = pixels[p * 4 + 2];
    v[size + p] = pixels[p * 4 + 1];
    v[2 * size + p] = pixels[p * 4];
  }
  const r = new Reader(net);
  const go = async (x: Sheets, n: number, cut = true) => {
    const out = block(x, n, r, cut);
    await rest?.();
    return out;
  };
  let x = first({ n: 3, w, h, v }, 16, r);
  await rest?.();
  x = half(await go(x, 16));
  x = await go(await go(x, 16), 32);
  x = half(await go(await go(x, 32), 64));
  const near = await go(await go(x, 64), 64);
  const mid = await go(await go(half(near), 64), 64);
  const far = await go(await go(half(mid), 64), 64);
  const c = await go(far, 64);
  const b = await go(onto(c, mid), 64);
  const a = await go(onto(b, near), 64);

  const levels = [a, b, c];
  const kind = levels.map((l) => block(l, 1, r, false));
  const box = levels.map((l) => block(l, 4, r, false));
  const there = levels.map((l) => block(l, 1, r, false));
  const found: Face[] = [];
  levels.forEach((l, i) => {
    const step = 8 << i;
    const n = l.w * l.h;
    for (let p = 0; p < n; p++) {
      const score = Math.sqrt(chance(kind[i].v[p]) * chance(there[i].v[p]));
      if (score < SURE) continue;
      const at = (k: number) => box[i].v[k * n + p];
      found.push({ x: (((p % l.w) + at(0)) * step) / w, y: ((Math.floor(p / l.w) + at(1)) * step) / h, w: (Math.exp(at(2)) * step) / w, h: (Math.exp(at(3)) * step) / h, score });
    }
  });
  found.sort((p, q) => q.score - p.score);
  // The same face is found a few times over: the surest one of them stays.
  const faces: Face[] = [];
  for (const f of found) if (!faces.some((o) => Math.abs(o.x - f.x) < (o.w + f.w) / 3 && Math.abs(o.y - f.y) < (o.h + f.h) / 3)) faces.push(f);
  return faces;
}

/** The same picture at half the size. */
function smaller(pixels: ArrayLike<number>, w: number, h: number): Float32Array {
  const [hw, hh] = [w / 2, h / 2];
  const out = new Float32Array(hw * hh * 4);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      const p = (y * 2 * w + x * 2) * 4;
      for (let c = 0; c < 3; c++) out[(y * hw + x) * 4 + c] = (pixels[p + c] + pixels[p + 4 + c] + pixels[p + w * 4 + c] + pixels[p + w * 4 + 4 + c]) / 4;
    }
  return out;
}

/**
 * Goes through a take's moments. Somebody close enough is found in a quarter of the time in a small picture, so it
 * starts there, and stays with the bigger one once that's what it took.
 */
export function finder(net: Float32Array, rest?: () => Promise<void> | void) {
  let far = false;
  return async (pixels: ArrayLike<number>, w: number, h: number): Promise<Face | undefined> => {
    const near = far ? undefined : mainFace(await findFaces(net, smaller(pixels, w, h), w / 2, h / 2, rest));
    if (near) return near;
    const face = mainFace(await findFaces(net, pixels, w, h, rest));
    if (face) far = true;
    return face;
  };
}

/** Whose video it is: the biggest face, unless it's one it's a lot less sure of. */
export function mainFace(faces: Face[]): Face | undefined {
  return faces.reduce<Face | undefined>((best, f) => (!best || f.w * f.h * f.score ** 2 > best.w * best.h * best.score ** 2 ? f : best), undefined);
}

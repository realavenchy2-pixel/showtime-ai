// Cuts a person out of a video, worked out on the device: no picture leaves the phone and there's nothing to pay for.
// The net is MediaPipe's selfie segmentation, 106 thousand numbers, and the code that runs it is ours
// (scripts/cutout/cut.c), both in public/cut.bin.
//
// Selfie segmentation, Copyright Google, Apache License 2.0. Made with scripts/cutout/make.py and checked against the
// original on 2026-12-29.

/** The whole picture is looked at this tall or this wide, and a closer piece of it, square, at this size. */
const WHOLE = 256;
const CLOSE = 192;
/** Every side the net looks at divides by this. */
const GRID = 16;
/** The longest side of a picture going in, and of a cutout coming out. */
export const PICTURE = 640;
export const CUTOUT = PICTURE / 2;

/** The steps of the net, in the order make.py numbers them. */
const FIRST = 0;
const PW = 1;
const DW = 2;
const GAP = 3;
const SCALE = 4;
const ADD = 5;
const UP = 6;
const LAST = 7;

type Sum = (...n: number[]) => void;
interface Code extends Record<'first' | 'pw' | 'dw' | 'gap' | 'scale' | 'add' | 'up' | 'last' | 'shrink' | 'colors' | 'clear' | 'lay' | 'steady' | 'tight', Sum> {
  __heap_base: { value: number };
}

/** A picture this shape, no bigger than it's looked at: every side divides by 4, so half of it is whole too. */
export function pictureSize(width: number, height: number): { w: number; h: number } {
  const side = (of: number) => Math.max(64, Math.min(PICTURE, Math.round((of / Math.max(width, height)) * (PICTURE / 4)) * 4));
  // Sixteen pixels are worked on at a time, so a cutout is that wide or twice that, or any number of them.
  const even = (n: number) => Math.round(n / 32) * 32;
  return { w: even(side(width)), h: side(height) };
}

/** Whether this browser can do it at all: eight numbers at a time, or it takes too long to be worth it. */
export function canCut(): boolean {
  try {
    // The smallest program there is with one of those instructions in it.
    return typeof WebAssembly !== 'undefined' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

/** One frame cut out: how much of every spot is them, 0 to 255, from the top. */
export interface Cutout {
  /** Seconds into the file. */
  t: number;
  pixels: Uint8Array;
  /** How much of it could be them or the room, next to how much of them there is. */
  unsure: number;
}

/** Past this on average, a take's cutouts come and go: somebody in gray in front of a gray wall. */
export const TOO_UNSURE = 0.24;

/**
 * A cutout, small enough to keep one for every frame of a song: how sure, in sixteen steps, and for how many pixels.
 * Most of it is long stretches of all or nothing.
 */
export function pack(pixels: Uint8Array): Uint8Array {
  const out = new Uint8Array(pixels.length + (pixels.length >> 4) + 8);
  let n = 0;
  for (let i = 0; i < pixels.length; ) {
    const is = pixels[i] >> 4;
    let to = i + 1;
    while (to < pixels.length && pixels[to] >> 4 === is && to - i < 65535) to += 1;
    const run = to - i;
    if (run < 16) out[n++] = (is << 4) | run;
    else {
      out[n++] = is << 4;
      out[n++] = run >> 8;
      out[n++] = run & 255;
    }
    i = to;
  }
  return out.slice(0, n);
}

export function unpack(packed: Uint8Array, into: Uint8Array): Uint8Array {
  let at = 0;
  for (let i = 0; i < packed.length; i++) {
    const is = (packed[i] >> 4) * 17;
    let run = packed[i] & 15;
    if (!run) {
      run = (packed[i + 1] << 8) | packed[i + 2];
      i += 2;
    }
    into.fill(is, at, at + run);
    at += run;
  }
  return into;
}

const align = (n: number, to: number) => Math.ceil(n / to) * to;

/** The five moments around the one that's being finished. */
const AROUND = 2;

/**
 * Goes through a take in order, and hands back every frame cut out, two frames after it went in: what's there in most
 * of the frames around it is there in this one, so nothing blinks.
 */
export class Cutter {
  private readonly bytes: Uint8Array;
  private readonly cw: number;
  private readonly ch: number;
  private readonly whole: { w: number; h: number };
  private readonly at: { numbers: number; room: number; picture: number; small: number; said: number; pages: number; light: number; tones: number; empty: number; out: number };
  /** Where a closer look is worth it: around the top of them, from the frame before. In pixels of the cutout. */
  private close: { x: number; y: number; size: number };
  private readonly waiting: { t: number; page: number }[] = [];
  private turn = 0;
  /** Where their head is across the closer look, 0 to 1. */
  private head = 0.5;

  private constructor(
    private readonly code: Code,
    memory: WebAssembly.Memory,
    private readonly plan: { steps: number[][]; at: number[]; room: number },
    at: Cutter['at'],
    readonly w: number,
    readonly h: number,
  ) {
    this.bytes = new Uint8Array(memory.buffer);
    this.at = at;
    this.cw = w / 2;
    this.ch = h / 2;
    const side = (of: number) => Math.max(GRID, Math.round((of / Math.max(w, h)) * (WHOLE / GRID)) * GRID);
    this.whole = { w: side(w), h: side(h) };
    const size = Math.min(this.cw, this.ch);
    this.close = { x: (this.cw - size) / 2, y: 0, size };
  }

  /** Undefined when it isn't the file, or this browser can't run it. `w` and `h` are `pictureSize`. */
  static async open(file: ArrayBuffer, w: number, h: number): Promise<Cutter | undefined> {
    const head = new DataView(file);
    if (file.byteLength < 16 || head.getUint32(0, true) !== 0x31545543) return undefined;
    const [codeSize, planSize, count] = [4, 8, 12].map((at) => head.getUint32(at, true));
    const planAt = 16 + align(codeSize, 4);
    const plan = JSON.parse(new TextDecoder().decode(new Uint8Array(file, planAt, planSize))) as Cutter['plan'];
    const module = await WebAssembly.compile(new Uint8Array(file, 16, codeSize));
    const page = (w / 2) * (h / 2);
    // Two pages of four numbers a pixel is what the last step needs, and the net's done with its room by then.
    const room = Math.max(plan.room * 4, page * 32);
    const build = (base: number) => {
      const numbers = align(base, 64);
      const roomAt = align(numbers + count * 4, 64);
      const picture = align(roomAt + room, 64);
      const small = align(picture + w * h * 4, 64);
      const said = align(small + WHOLE * WHOLE * 4, 64);
      const pages = align(said + WHOLE * WHOLE, 64);
      const light = align(pages + page * (AROUND * 2 + 1), 64);
      const tones = align(light + page * (AROUND * 2 + 1), 64);
      const empty = align(tones + page * 2, 64);
      const out = align(empty + page * 7, 64);
      return { at: { numbers, room: roomAt, picture, small, said, pages, light, tones, empty, out }, size: out + page * 2 };
    };
    // The code's own room comes first, and it says how big that is once it's running. It's well under this.
    const { at, size } = build(1 << 18);
    const memory = new WebAssembly.Memory({ initial: Math.ceil(size / 65536) + 1 });
    const code = (await WebAssembly.instantiate(module, { env: { memory } })).exports as unknown as Code;
    if (code.__heap_base.value > at.numbers) return undefined;
    const numbers = new Float32Array(memory.buffer, at.numbers, count);
    const half = new DataView(file, planAt + planSize);
    for (let i = 0; i < count; i++) {
      const v = half.getUint16(i * 2, true);
      const e = (v >> 10) & 31;
      const m = v & 1023;
      const is = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
      numbers[i] = v & 0x8000 ? -is : is;
    }
    return new Cutter(code, memory, plan, at, w, h);
  }

  /** The net, on what's in `small`. What it says ends up in `said`. */
  private think(w: number, h: number): void {
    const { code: c, plan } = this;
    const n = (i: number) => this.at.numbers + i * 4;
    const r = (i: number) => this.at.room + plan.at[i] * 4;
    for (const s of plan.steps) {
      const by = s[0] === FIRST ? s[2] : s[0] === SCALE || s[0] === ADD ? s[4] : s[0] === LAST ? s[2] : s[3];
      const H = by ? h / by : 1;
      const W = by ? w / by : 1;
      switch (s[0]) {
        case FIRST:
          c.first(this.at.small, r(s[1]), H, W, s[3], n(s[4]), n(s[5]), s[6]);
          break;
        case PW:
          c.pw(r(s[1]), r(s[2]), H * W, s[4], s[5], n(s[6]), n(s[7]), s[8]);
          break;
        case DW:
          c.dw(r(s[1]), r(s[2]), H, W, s[4], s[5], s[6], s[7], n(s[8]), n(s[9]), s[10]);
          break;
        case GAP:
          c.gap(r(s[1]), r(s[2]), H * W, s[4]);
          break;
        case SCALE:
          c.scale(r(s[1]), r(s[2]), r(s[3]), H * W, s[5]);
          break;
        case ADD:
          c.add(r(s[1]), r(s[2]), r(s[3]), H * W * s[5]);
          break;
        case UP:
          c.up(r(s[1]), r(s[2]), H, W, s[4]);
          break;
        case LAST:
          c.last(r(s[1]), this.at.said, H, W, s[3], n(s[4]), s[5]);
          break;
      }
    }
  }

  /** A frame from anywhere in the take, any size, looked at before the rest of it: what the room looks like where they aren't. */
  study(picture: Uint8Array | Uint8ClampedArray, gw: number, gh: number): void {
    const { w, h } = this;
    const from = new Uint32Array(picture.buffer, picture.byteOffset, gw * gh);
    const same = new Uint32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) {
      const row = Math.floor(((y + 0.5) * gh) / h) * gw;
      for (let x = 0; x < w; x++) same[i++] = from[row + Math.floor(((x + 0.5) * gw) / w)];
    }
    this.look(new Uint8Array(same.buffer), this.turn % (AROUND * 2 + 1));
  }

  /** The next frame, `w` by `h`, four bytes a pixel. */
  push(t: number, picture: Uint8Array | Uint8ClampedArray): Cutout[] {
    const page = this.turn++ % (AROUND * 2 + 1);
    this.look(picture, page);
    this.waiting.push({ t, page });
    if (this.waiting.length <= AROUND) return [];
    return [this.finish(this.waiting.length - 1 - AROUND)];
  }

  /** What the net makes of one frame, on its page. */
  private look(picture: Uint8Array | Uint8ClampedArray, page: number): void {
    const { code: c, at, cw, ch, whole, close, w, h } = this;
    const size = cw * ch;
    const pageAt = at.pages + page * size;
    this.bytes.set(picture, at.picture);
    this.bytes.fill(0, pageAt, pageAt + size);
    const light = at.light + page * size;
    c.colors(at.picture, w, h, light, at.tones, at.tones + size);
    c.shrink(at.picture, w, h, 0, 0, w / whole.w, h / whole.h, at.small, whole.w, whole.h);
    this.think(whole.w, whole.h);
    c.lay(at.said, whole.w, whole.h, 0, 0, cw, ch, pageAt, cw, ch, 0.01);
    this.close = this.closer(pageAt, close);
    // Every other frame it's a tighter look. What one of them wavers on the other's mostly sure of, and the frames around
    // each one fill it in.
    const tight = this.turn % 2 ? this.close.size : Math.round(this.close.size * 0.8);
    const { x, y, size: side } = { ...this.close, x: this.close.x + Math.round((this.close.size - tight) * this.head), size: tight };
    c.shrink(at.picture, w, h, x * 2, y * 2, (side * 2) / CLOSE, (side * 2) / CLOSE, at.small, CLOSE, CLOSE);
    this.think(CLOSE, CLOSE);
    c.lay(at.said, CLOSE, CLOSE, x, y, side, side, pageAt, cw, ch, 0.12);
    this.hat(pageAt, this.close.size);
    c.clear(pageAt, light, at.tones, at.tones + size, at.empty, cw, ch);
  }

  /** How wide they are in this row of a page, counting what's at least this sure. */
  private across(pageAt: number, y: number, sure: number): { n: number; from: number; to: number } {
    const { cw, bytes } = this;
    let [n, from, to] = [0, cw, 0];
    for (let x = 0; x < cw; x += 2)
      if (bytes[pageAt + y * cw + x] > sure) {
        n += 2;
        from = Math.min(from, x);
        to = x + 2;
      }
    return { n, from, to };
  }

  /** It knows a face when it sees one and wavers on what's over it. A maybe right on top of a head is a hat, or hair. */
  private hat(pageAt: number, size: number): void {
    const { cw, ch, bytes } = this;
    let top = 0;
    while (top < ch && this.across(pageAt, top, 200).n < 8) top += 2;
    if (top >= ch) return;
    const brow = Math.min(ch - 1, top + Math.round(size * 0.07));
    const sure = (x: number) => bytes[pageAt + brow * cw + x] > 200;
    // Down from the top of them, and out to both sides from there: a hand up next to their head isn't part of it.
    const { from: left, to: right } = this.across(pageAt, top, 200);
    let from = Math.round((left + right) / 2);
    let to = from;
    while (from > 0 && sure(from - 1)) from -= 1;
    while (to < cw && sure(to)) to += 1;
    // Wider than a head is, and it's a shoulder.
    if (to - from < 4 || to - from > size * 0.5) return;
    this.head = Math.max(0, Math.min(1, ((from + to) / 2 - this.close.x) / this.close.size));
    const room = Math.round(size * 0.05);
    for (let y = Math.max(0, top - Math.round(size * 0.3)); y < Math.min(ch, top + size * 0.22); y++)
      for (let p = pageAt + y * cw + Math.max(0, from - room), end = pageAt + y * cw + Math.min(cw, to + room); p < end; p++) {
        const maybe = Math.max(0, Math.min(1, (bytes[p] - 26) / 50));
        bytes[p] = Math.max(bytes[p], maybe * maybe * (3 - 2 * maybe) * 255);
      }
  }

  /** The last two, once there's nothing after them. */
  end(): Cutout[] {
    const n = this.waiting.length;
    return Array.from({ length: Math.min(AROUND, n) }, (_, i) => this.finish(n - Math.min(AROUND, n) + i));
  }

  private finish(i: number): Cutout {
    const { code: c, at, cw, ch, bytes } = this;
    const size = cw * ch;
    const last = this.waiting.length - 1;
    const pages = [-2, -1, 0, 1, 2].map((d) => at.pages + this.waiting[Math.max(0, Math.min(last, i + d))].page * size);
    const { t, page } = this.waiting[i];
    c.steady(...pages, at.out, size);
    let [maybe, all] = [0, 0];
    for (let p = at.out; p < at.out + size; p += 3) {
      if (bytes[p] > 38 && bytes[p] < 217) maybe += 1;
      if (bytes[p] > 127) all += 1;
    }
    c.tight(at.out, at.light + page * size, at.out + size, cw, ch, 4, 0.001, at.room);
    const done = { t, pixels: bytes.slice(at.out + size, at.out + size * 2), unsure: maybe / Math.max(size * 0.01, all) };
    // Only the ones still needed for a frame to come stay.
    if (this.waiting.length > AROUND * 2 && i === last - AROUND) this.waiting.shift();
    return done;
  }

  /** Where the closer look goes: around their head and hands. It stays put until they've really moved. */
  private closer(pageAt: number, was: Cutter['close']): Cutter['close'] {
    const { cw, ch } = this;
    let top = 0;
    while (top < ch && this.across(pageAt, top, 127).n < 6) top += 2;
    if (top >= ch) return was;
    let [from, to] = [cw, 0];
    for (let y = top; y < Math.min(ch, top + cw * 0.6); y += 4) {
      const row = this.across(pageAt, y, 127);
      if (row.n >= 6) [from, to] = [Math.min(from, row.from), Math.max(to, row.to)];
    }
    const most = Math.min(cw, ch);
    const size = Math.round(Math.max(most * 0.5, Math.min(most, (to - from) * 1.35)));
    const next = {
      size,
      x: Math.round(Math.max(0, Math.min(cw - size, (from + to) / 2 - size / 2))),
      // A hat is what the first look misses, so there's room for one.
      y: Math.round(Math.max(0, Math.min(ch - size, top - size * 0.26))),
    };
    const moved = Math.max(Math.abs(next.x - was.x), Math.abs(next.y - was.y), Math.abs(next.size - was.size));
    return moved > was.size * 0.08 ? next : was;
  }
}

// Cuts a person out of a video, worked out on the device: no picture leaves the phone and there's nothing to pay for.
// Two nets look at it. The first is quick and good at edges: MediaPipe's selfie segmentation, 106 thousand numbers. The
// second knows a body when it sees one, with whatever's on its head: PP-HumanSeg v2 Lite, three million. The code that
// runs them is ours (scripts/cutout/cut.c), in public/cut.bin with the first one. The second's in public/body.bin.
//
// Selfie segmentation, Copyright Google, Apache License 2.0. PP-HumanSeg, Copyright PaddlePaddle Authors, Apache License
// 2.0. Both made with scripts/cutout/make.py, and checked against the originals on 2026-12-30.

/** The whole picture is looked at this tall or this wide, and a closer piece of it, square, at this size. */
const WHOLE = 256;
const CLOSE = 192;
/** Every side the net looks at divides by this. */
const GRID = 16;
/** The longest side of a picture going in, and of a cutout coming out. */
export const PICTURE = 640;
export const CUTOUT = PICTURE / 2;

/** The steps of a net, in the order make.py numbers them. */
const FIRST = 0;
const PW = 1;
const DW = 2;
const GAP = 3;
const SCALE = 4;
const ADD = 5;
const GROW = 6;
const LAST = 7;
const POOL = 8;
const CAT = 9;

type Sum = (...n: number[]) => void;
interface Code
  extends Record<'first' | 'pw' | 'dw' | 'gap' | 'scale' | 'add' | 'grow' | 'last' | 'pool' | 'cat' | 'shrink' | 'colors' | 'both' | 'found' | 'whole' | 'plug' | 'specks' | 'strange' | 'clear' | 'lay' | 'steady' | 'tight', Sum> {
  __heap_base: { value: number };
}

type Step = (number | number[])[];
interface Plan {
  steps: Step[];
  /** Where everything that's worked out goes, and how much room that takes, in numbers. */
  at: number[];
  room: number;
}
/** The second net says how sure it is in a small grid, and always looks at the same size. */
interface BodyPlan extends Plan {
  says: number;
  side: number;
  /** How its numbers are written, one run after the other: [0, how many] or [1, rows, columns]. */
  runs: number[][];
}

/** A no from either net counts for less than a yes: what they get wrong is mostly a piece of somebody they missed. */
const FIRST_SAYS = { no: -1.5, yes: 4 };
const BODY_SAYS = { no: -3, yes: 5 };
const LEAN = 0.3;
/** How far `both` in cut.c goes, from no to yes, and in how many steps. */
const [SURE_NO, SURE_YES, STEPS] = [-5, 6, 1024];

/** The second net looks at every frame, or at one in this many, going by how long it takes on this device. */
const MOST_APART = 4;
const everyFor = (ms: number) => (ms < 12 ? 1 : ms < 40 ? 2 : ms < 75 ? 3 : MOST_APART);
/** A phone it takes longer than this on, twice in a row, does it with the first one alone. The first look's always slow. */
const TOO_SLOW_MS = 160;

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
/** The frames that can be on the way at once: those five, and what's waiting for the second net's next look. */
const PAGES = AROUND * 2 + MOST_APART;

/** One frame on its way. */
interface Moment {
  t: number;
  page: number;
  /** What the second net said about it, when it had a look. */
  sure?: Float32Array;
  /** Both of them have had their say. */
  whole: boolean;
}

/** Their head, in pixels of the cutout: where it starts, and from side to side. */
interface Head {
  top: number;
  from: number;
  to: number;
}

/** Bytes that are half a number each, the way they're kept in a file. */
function halves(from: DataView, at: number, into: Float32Array): void {
  for (let i = 0; i < into.length; i++) {
    const v = from.getUint16(at + i * 2, true);
    const e = (v >> 10) & 31;
    const m = v & 1023;
    const is = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
    into[i] = v & 0x8000 ? -is : is;
  }
}

/** The second net's file, opened up. Undefined when it isn't one. */
function openBody(file: ArrayBuffer | undefined): { plan: BodyPlan; count: number; from: number } | undefined {
  if (!file || file.byteLength < 16) return undefined;
  const head = new DataView(file);
  if (head.getUint32(0, true) !== 0x31444f42) return undefined;
  const size = head.getUint32(4, true);
  return { plan: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 16, size))) as BodyPlan, count: head.getUint32(8, true), from: 16 + size };
}

function bodyNumbers(file: ArrayBuffer, from: number, runs: number[][], into: Float32Array): void {
  const view = new DataView(file);
  let [at, n] = [from, 0];
  for (const [kind, rows, columns = 1] of runs) {
    if (kind === 0) {
      halves(view, at, into.subarray(n, n + rows));
      at += align(rows * 2, 4);
      n += rows;
      continue;
    }
    const most = Float32Array.from({ length: columns }, (_, i) => view.getFloat32(at + i * 4, true));
    const small = new Int8Array(file, at + columns * 4, rows * columns);
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < columns; c++, i++) into[n + i] = small[i] * most[c];
    at += columns * 4 + align(rows * columns, 4);
    n += rows * columns;
  }
}

/** A hole in the middle of them that nobody's sure about is them, up to this much of the picture. */
const PLUG = 0.012;

/** The second net's grid, this many each way. */
const SAYS = 48;
const mix = (a: Float32Array, b: Float32Array, t: number) => a.map((v, i) => v + (b[i] - v) * t);

/** Where everything is in the memory it's all done in. */
type Spots = Record<'numbers' | 'body' | 'room' | 'picture' | 'small' | 'said' | 'pages' | 'empty' | 'bins' | 'out' | 'sure' | 'of' | 'back', number>;

function spots(base: number, w: number, h: number, room: number, count: number, bodyCount: number): { at: Spots; size: number } {
  const page = (w / 2) * (h / 2);
  let next = base;
  const take = (bytes: number) => {
    const at = align(next, 64);
    next = at + bytes;
    return at;
  };
  const at: Spots = {
    numbers: take(count * 4),
    body: take(bodyCount * 4),
    // Two pages of four numbers a pixel is what the last step needs, and the nets are done with their room by then.
    room: take(Math.max(room, page * 32)),
    picture: take(w * h * 4),
    small: take(WHOLE * WHOLE * 4),
    said: take(WHOLE * WHOLE),
    // Who's there, how bright it is, how blue and how red.
    pages: take(page * 4 * PAGES),
    empty: take(page * 7),
    bins: take(32 * 32 * 2 * 4),
    out: take(page * 2),
    sure: take(SAYS * SAYS * 4),
    of: take(256 * 4),
    back: take(STEPS),
  };
  return { at, size: next };
}

/**
 * Goes through a take in order, and hands back every frame cut out, a few frames after it went in: what's there in most
 * of the frames around it is there in this one, so nothing blinks.
 */
export class Cutter {
  private readonly bytes: Uint8Array;
  private readonly cw: number;
  private readonly ch: number;
  private readonly whole: { w: number; h: number };
  /** Where a closer look is worth it: around the top of them, from the frame before. In pixels of the cutout. */
  private close: { x: number; y: number; size: number };
  private waiting: Moment[] = [];
  /** How many of those have been handed back already. */
  private given = 0;
  private turn = 0;
  /** Where their head is across the closer look, 0 to 1. */
  private head = 0.5;
  /** The second net has a look at one frame in this many, and how many it's been. */
  private every = 1;
  private since = 0;
  /** Looks in a row that took too long. */
  private slow = 0;
  /** What it said last, and how many frames ago that was from the first one that's waiting. */
  private before?: { sure: Float32Array; at: number };
  private count = 0;

  private constructor(
    private readonly code: Code,
    memory: WebAssembly.Memory,
    private readonly plan: Plan,
    private readonly body: BodyPlan | undefined,
    private readonly at: Spots,
    readonly w: number,
    readonly h: number,
    /** How often the second net looks. Undefined, and it's as often as this device can. */
    private readonly fixed?: number,
  ) {
    this.bytes = new Uint8Array(memory.buffer);
    this.cw = w / 2;
    this.ch = h / 2;
    const side = (of: number) => Math.max(GRID, Math.round((of / Math.max(w, h)) * (WHOLE / GRID)) * GRID);
    this.whole = { w: side(w), h: side(h) };
    const size = Math.min(this.cw, this.ch);
    this.close = { x: (this.cw - size) / 2, y: 0, size };
  }

  /**
   * Undefined when it isn't the file, or this browser can't run it. `w` and `h` are `pictureSize`. Without the second
   * net's file the first one does it by itself.
   */
  static async open(file: ArrayBuffer, w: number, h: number, bodyFile?: ArrayBuffer, every?: number): Promise<Cutter | undefined> {
    const head = new DataView(file);
    if (file.byteLength < 16 || head.getUint32(0, true) !== 0x32545543) return undefined;
    const [codeSize, planSize, count] = [4, 8, 12].map((at) => head.getUint32(at, true));
    const planAt = 16 + align(codeSize, 4);
    const plan = JSON.parse(new TextDecoder().decode(new Uint8Array(file, planAt, planSize))) as Plan;
    const module = await WebAssembly.compile(new Uint8Array(file, 16, codeSize));
    const body = openBody(bodyFile);
    // The code's own room comes first, and it says how big that is once it's running. It's well under this.
    const { at, size } = spots(1 << 18, w, h, Math.max(plan.room, body?.plan.room ?? 0) * 4, count, body?.count ?? 0);
    const memory = new WebAssembly.Memory({ initial: Math.ceil(size / 65536) + 1 });
    const code = (await WebAssembly.instantiate(module, { env: { memory } })).exports as unknown as Code;
    if (code.__heap_base.value > at.numbers) return undefined;
    halves(head, planAt + planSize, new Float32Array(memory.buffer, at.numbers, count));
    if (body) {
      bodyNumbers(bodyFile!, body.from, body.plan.runs, new Float32Array(memory.buffer, at.body, body.count));
      const of = new Float32Array(memory.buffer, at.of, 256);
      for (let i = 0; i < 256; i++) {
        const p = Math.max(0.001, Math.min(0.999, i / 255));
        of[i] = Math.max(FIRST_SAYS.no, Math.min(FIRST_SAYS.yes, Math.log(p / (1 - p)))) + LEAN;
      }
      const back = new Uint8Array(memory.buffer, at.back, STEPS);
      for (let i = 0; i < STEPS; i++) back[i] = Math.round(255 / (1 + Math.exp(-(SURE_NO + ((i + 0.5) * (SURE_YES - SURE_NO)) / STEPS))));
    }
    return new Cutter(code, memory, plan, body?.plan, at, w, h, every);
  }

  /** One of the nets, on what's in `small`. What the first says ends up in `said`. */
  private think({ steps, at }: Plan, numbers: number, w: number, h: number): void {
    const { code: c } = this;
    const n = (i: Step[number]) => numbers + (i as number) * 4;
    const r = (i: Step[number]) => this.at.room + at[i as number] * 4;
    const over = (of: number, by: number) => (by ? of / by : 1);
    for (const step of steps) {
      const s = step as number[];
      const by = s[0] === FIRST || s[0] === LAST ? s[2] : s[0] === SCALE || s[0] === ADD ? s[4] : s[3];
      const [H, W] = [over(h, by), over(w, by)];
      switch (s[0]) {
        case FIRST:
          c.first(this.at.small, r(s[1]), H, W, s[3], n(s[4]), n(s[5]), s[6], s[7], s[8], s[9]);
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
        case GROW:
          c.grow(r(s[1]), r(s[2]), H, W, over(h, s[4]), over(w, s[4]), s[5]);
          break;
        case LAST:
          c.last(r(s[1]), this.at.said, H, W, s[3], n(s[4]), s[5]);
          break;
        case POOL:
          c.pool(r(s[1]), r(s[2]), H, W, s[4], s[5]);
          break;
        case CAT: {
          const [from, each] = [step[1] as number[], step[4] as number[]];
          const all = each.reduce((a, b) => a + b, 0);
          for (let i = 0, to = 0; i < from.length; to += each[i++]) c.cat(r(from[i]), r(s[2]), H * W, each[i], all, to);
          break;
        }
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
    const page = this.turn % PAGES;
    this.look(new Uint8Array(same.buffer), page);
    this.settle(page, this.two ? this.bodyLook() : undefined);
  }

  /** The next frame, `w` by `h`, four bytes a pixel. */
  push(t: number, picture: Uint8Array | Uint8ClampedArray): Cutout[] {
    const page = this.turn++ % PAGES;
    this.look(picture, page);
    const moment: Moment = { t, page, whole: false };
    if (this.two && (this.since -= 1) <= 0) {
      const begun = performance.now();
      moment.sure = this.bodyLook();
      const took = performance.now() - begun;
      this.slow = took > TOO_SLOW_MS ? this.slow + 1 : 0;
      this.since = this.every = this.fixed ?? everyFor(took);
    }
    this.waiting.push(moment);
    return this.hand(false);
  }

  /** Whether there are two of them looking. */
  private get two(): boolean {
    return !!this.body && (this.fixed !== undefined || this.slow < 2);
  }

  /** What's left, once there's nothing after it. */
  end(): Cutout[] {
    return this.hand(true);
  }

  /** Every frame that's got what it needs around it, in order. */
  private hand(over: boolean): Cutout[] {
    const { waiting } = this;
    for (let i = 0; i < waiting.length; i++) {
      const m = waiting[i];
      if (m.whole) continue;
      if (this.two) {
        // In between two of the second net's looks, it's in between what they said.
        const next = waiting.findIndex((o, k) => k >= i && !!o.sure);
        if (next < 0 && !over) break;
        const after = waiting[next]?.sure;
        const was = this.before;
        const sure = m.sure ?? (after && was ? mix(was.sure, after, (this.count - was.at) / (this.count - was.at + next - i)) : (after ?? was?.sure));
        if (m.sure) this.before = { sure: m.sure, at: this.count };
        this.settle(m.page, sure);
      } else this.settle(m.page);
      this.count += 1;
      m.whole = true;
    }
    const out: Cutout[] = [];
    while (this.given < waiting.length && (over || waiting[this.given + AROUND]?.whole)) {
      out.push(this.finish(this.given));
      this.given += 1;
      // Only the ones still needed for a frame to come stay.
      if (this.given > AROUND) {
        waiting.shift();
        this.given -= 1;
      }
    }
    return out;
  }

  /** What the first net makes of a frame, on its page. */
  private look(picture: Uint8Array | Uint8ClampedArray, page: number): void {
    const { code: c, at, cw, ch, whole, close, w, h } = this;
    const size = cw * ch;
    const pageAt = at.pages + page * size * 4;
    this.bytes.set(picture, at.picture);
    this.bytes.fill(0, pageAt, pageAt + size);
    c.colors(at.picture, w, h, pageAt + size, pageAt + size * 2, pageAt + size * 3);
    c.shrink(at.picture, w, h, 0, 0, w / whole.w, h / whole.h, at.small, whole.w, whole.h);
    this.think(this.plan, at.numbers, whole.w, whole.h);
    c.lay(at.said, whole.w, whole.h, 0, 0, cw, ch, pageAt, cw, ch, 0.01);
    this.close = this.closer(pageAt, close);
    // Every other frame it's a tighter look. What one of them wavers on the other's mostly sure of, and the frames around
    // each one fill it in.
    const tight = this.turn % 2 ? this.close.size : Math.round(this.close.size * 0.8);
    const { x, y, size: side } = { ...this.close, x: this.close.x + Math.round((this.close.size - tight) * this.head), size: tight };
    c.shrink(at.picture, w, h, x * 2, y * 2, (side * 2) / CLOSE, (side * 2) / CLOSE, at.small, CLOSE, CLOSE);
    this.think(this.plan, at.numbers, CLOSE, CLOSE);
    c.lay(at.said, CLOSE, CLOSE, x, y, side, side, pageAt, cw, ch, 0.12);
  }

  /** What the second one makes of the picture that's there: all of it at once, in a square. */
  private bodyLook(): Float32Array {
    const { code: c, at, body, w, h } = this;
    const { side, says, at: where } = body!;
    c.shrink(at.picture, w, h, 0, 0, w / side, h / side, at.small, side, side);
    this.think(body!, at.body, side, side);
    const grid = new Float32Array(this.bytes.buffer, at.room + where[says] * 4, SAYS * SAYS * 8);
    return Float32Array.from({ length: SAYS * SAYS }, (_, i) => Math.max(BODY_SAYS.no, Math.min(BODY_SAYS.yes, grid[i * 8])));
  }

  /** Everything that's known about one frame goes on its page. */
  private settle(page: number, sure?: Float32Array): void {
    const { code: c, at, cw, ch } = this;
    const size = cw * ch;
    const pageAt = at.pages + page * size * 4;
    if (sure) {
      new Float32Array(this.bytes.buffer, at.sure, SAYS * SAYS).set(sure);
      this.bytes.copyWithin(at.out, pageAt, pageAt + size);
      c.both(pageAt, at.sure, SAYS, SAYS, cw, ch, at.of, at.back);
      c.found(pageAt, at.out, at.room, cw, ch);
      c.whole(pageAt, at.out, at.room, cw, ch);
    }
    c.strange(pageAt, pageAt + size * 2, pageAt + size * 3, at.bins, at.room, cw, ch);
    const head = this.headIn(pageAt);
    if (head) this.hat(pageAt, head);
    // Around a head there's room for the hair and the hat that go with it.
    const wide = head ? head.to - head.from : 0;
    const beside = Math.round(wide * 0.35);
    c.clear(pageAt, pageAt + size, pageAt + size * 2, pageAt + size * 3, at.empty, cw, ch, head ? Math.max(0, head.from - beside) : 0, head ? Math.min(cw, head.to + beside) : 0, head ? Math.min(ch, Math.round(head.top + wide * 1.1)) : 0);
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

  /** Down from the top of them, and out to both sides from there: a hand up next to their head isn't part of it. */
  private headIn(pageAt: number): Head | undefined {
    const { cw, ch, bytes } = this;
    const { size } = this.close;
    let top = 0;
    while (top < ch && this.across(pageAt, top, 200).n < 8) top += 2;
    if (top >= ch) return undefined;
    const { from: left, to: right } = this.across(pageAt, top, 200);
    const middle = Math.round((left + right) / 2);
    let [from, to] = [middle, middle];
    // As wide as it gets on the way down to their eyes. Wider than a head is, and it's a shoulder.
    for (const down of [0.07, 0.1, 0.13, 0.16]) {
      const row = pageAt + Math.min(ch - 1, top + Math.round(size * down)) * cw;
      let [a, b] = [middle, middle];
      while (a > 0 && bytes[row + a - 1] > 200) a -= 1;
      while (b < cw && bytes[row + b] > 200) b += 1;
      if (b - a > size * 0.5) break;
      [from, to] = [Math.min(from, a), Math.max(to, b)];
    }
    if (to - from < 4 || to - from > size * 0.5) return undefined;
    this.head = Math.max(0, Math.min(1, ((from + to) / 2 - this.close.x) / size));
    return { top, from, to };
  }

  /** It knows a face when it sees one and wavers on what's over it. A maybe right on top of a head is a hat, or hair. */
  private hat(pageAt: number, { top, from, to }: Head): void {
    const { cw, ch, bytes } = this;
    const { size } = this.close;
    const room = Math.round(size * 0.05);
    for (let y = Math.max(0, top - Math.round(size * 0.3)); y < Math.min(ch, top + size * 0.22); y++)
      for (let p = pageAt + y * cw + Math.max(0, from - room), end = pageAt + y * cw + Math.min(cw, to + room); p < end; p++) {
        const maybe = Math.max(0, Math.min(1, (bytes[p] - 26) / 50));
        bytes[p] = Math.max(bytes[p], maybe * maybe * (3 - 2 * maybe) * 255);
      }
  }

  private finish(i: number): Cutout {
    const { code: c, at, cw, ch, bytes } = this;
    const size = cw * ch;
    const last = this.waiting.length - 1;
    const pages = [-2, -1, 0, 1, 2].map((d) => at.pages + this.waiting[Math.max(0, Math.min(last, i + d))].page * size * 4);
    const { t } = this.waiting[i];
    c.steady(...pages, at.out, size);
    c.plug(at.out, at.room, cw, ch, Math.round(size * PLUG));
    c.specks(at.out, at.room, cw, ch);
    let [maybe, all] = [0, 0];
    for (let p = at.out; p < at.out + size; p += 3) {
      if (bytes[p] > 38 && bytes[p] < 217) maybe += 1;
      if (bytes[p] > 127) all += 1;
    }
    c.tight(at.out, pages[2] + size, at.out + size, cw, ch, 4, 0.001, at.room);
    return { t, pixels: bytes.slice(at.out + size, at.out + size * 2), unsure: maybe / Math.max(size * 0.01, all) };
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

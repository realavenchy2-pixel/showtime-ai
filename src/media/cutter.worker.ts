import { Cutter, pack, type Cutout } from './cutNet';

// Off the page's own thread, so what's playing keeps playing while a take gets cut out. It's sent small pictures, one
// after the other, and sends back who's in them.

/** One thing to do. Every one gets an answer with the same number on it. */
export type CutterAsk = { n: number } & (
  | { do: 'open'; file: ArrayBuffer; body?: ArrayBuffer; w: number; h: number }
  | { do: 'study'; pixels: ArrayBuffer; w: number; h: number }
  | { do: 'push'; t: number; pixels: ArrayBuffer }
  | { do: 'end' }
);

/** A cutout, packed small. */
export interface CutFrame {
  t: number;
  packed: Uint8Array;
  unsure: number;
}

export interface CutterAnswer {
  n: number;
  ok: boolean;
  frames: CutFrame[];
}

const page = self as unknown as { onmessage: ((e: MessageEvent<CutterAsk>) => void) | null; postMessage: (what: CutterAnswer, hand: Transferable[]) => void };

let cutter: Cutter | undefined;

async function answer(ask: CutterAsk): Promise<Cutout[]> {
  if (ask.do === 'open') {
    cutter = await Cutter.open(ask.file, ask.w, ask.h, ask.body);
    if (!cutter) throw new Error('This browser cannot run it.');
    return [];
  }
  if (!cutter) throw new Error('Nothing is open.');
  if (ask.do === 'end') return cutter.end();
  const pixels = new Uint8Array(ask.pixels);
  if (ask.do === 'push') return cutter.push(ask.t, pixels);
  cutter.study(pixels, ask.w, ask.h);
  return [];
}

// One at a time, in the order they came.
let last: Promise<void> = Promise.resolve();
page.onmessage = (e) => {
  const ask = e.data;
  last = last.then(async () => {
    try {
      const frames = (await answer(ask)).map(({ t, pixels, unsure }) => ({ t, unsure, packed: pack(pixels) }));
      page.postMessage(
        { n: ask.n, ok: true, frames },
        frames.map((f) => f.packed.buffer as ArrayBuffer),
      );
    } catch {
      page.postMessage({ n: ask.n, ok: false, frames: [] }, []);
    }
  });
};

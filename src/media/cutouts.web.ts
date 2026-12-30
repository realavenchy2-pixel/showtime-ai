import { create } from 'zustand';

import { canCut, pictureSize, TOO_UNSURE } from './cutNet';
import { packCuts, unpackCuts } from './cutPack';
import type { CutFrame, CutterAnswer, CutterAsk } from './cutter.worker';
import type { CutPage, Cuts, Stretch } from './cutouts';
import type { Glance } from './faces';
import { keepBeside, keptBeside, mediaBlob } from './library.web';

// Who's in front and what's the room, in every frame of a take, found on this device while the artist's still watching
// it. No picture of them goes anywhere for it, and there's nothing to pay. It's worked through in order from the part
// that's needed first, and what's found is kept until the page is closed, so nothing's looked at twice.

export type { CutPage, Cuts, Stretch };

/** One stretch of one file, cut out from the front. */
interface Run extends Stretch {
  w: number;
  h: number;
  /** When every frame of it starts, in order, and them in it. */
  t: number[];
  packed: Uint8Array[];
  unsure: number;
  /** How many seconds of footage it's getting through in one. */
  speed: number;
  state: 'waiting' | 'working' | 'done' | 'failed';
  /** How many are waiting on it, and since when nobody is. */
  wanted: number;
  left: number;
}

const runs: Run[] = [];
/** What the recorder saw of the room, for the last few takes. */
const rooms = new Map<string, Glance[]>();
/** What's known about each file, for a screen that has to say so. */
const useKnown = create<{ sure: Record<string, boolean>; busy: Record<string, boolean> }>(() => ({ sure: {}, busy: {} }));
const busy = (mediaId: string, on: boolean) => useKnown.getState().busy[mediaId] !== on && useKnown.setState((s) => ({ busy: { ...s.busy, [mediaId]: on } }));

/** How many frames are kept at most, across everything. A song's four thousand. */
const KEEP_FRAMES = 9000;
/** Somebody going from one screen to the next isn't somebody who's done with it. */
const LINGER_MS = 4000;
/** This far ahead of what's playing is far enough to start. */
const LEAD_SEC = 1.2;
/** How many pictures are out with the worker at once. */
const OUT = 3;
/** The most pictures looked at before the rest, to learn what the room looks like without them in it. */
const STUDY = 14;
/** Frames before anything's said about how sure it is. */
const FEW = 12;
/** On a slow line the second net can be a while. It goes on without it then. */
const BODY_WAIT_MS = 5000;

let able: boolean | undefined;
/** Whether this device can do it: it reads the footage a frame at a time, and does sums fast enough. */
export const canCutOut = (): boolean => (able ??= typeof VideoDecoder !== 'undefined' && typeof Worker !== 'undefined' && canCut());

const files = new Map<string, Promise<ArrayBuffer | undefined>>();
function fileAt(path: string): Promise<ArrayBuffer | undefined> {
  const had = files.get(path);
  if (had) return had;
  const file = fetch(path)
    .then((res) => (res.ok ? res.arrayBuffer() : undefined))
    .catch(() => undefined)
    .then((got) => {
      // Not this time. The next take asks again.
      if (!got) files.delete(path);
      return got;
    });
  files.set(path, file);
  return file;
}
const cutFile = () => fileAt('/cut.bin');
/** The net that knows a body: three megabytes, so it's asked for while the camera's opening. */
const bodyFile = () => fileAt('/body.bin');

export function readyToCut(): void {
  if (!canCutOut()) return;
  void cutFile();
  void bodyFile();
}

/** The recorder keeps small pictures while it rolls. They show what's behind the artist, bit by bit, as they move. */
export function roomOf(mediaId: string, glances: Glance[]): void {
  rooms.set(mediaId, glances);
  for (const id of [...rooms.keys()].slice(0, -3)) rooms.delete(id);
}

let resting = false;
export function restCuts(rest: boolean): void {
  resting = rest;
  if (!rest) void work();
}

/** The worker, and what it's been asked. */
class Hand {
  private readonly worker = new Worker(new URL('./cutter.worker', import.meta.url));
  private n = 0;
  private readonly waiting = new Map<number, { done: (frames: CutFrame[]) => void; failed: (why: Error) => void }>();
  /** How many haven't been answered. */
  get out(): number {
    return this.waiting.size;
  }

  constructor() {
    this.worker.onmessage = (e: MessageEvent<CutterAnswer>) => {
      const { n, ok, frames } = e.data;
      const who = this.waiting.get(n);
      this.waiting.delete(n);
      if (ok) who?.done(frames);
      else who?.failed(new Error('It could not be cut out.'));
    };
    this.worker.onerror = () => {
      for (const who of this.waiting.values()) who.failed(new Error('The worker stopped.'));
      this.waiting.clear();
    };
  }

  ask(what: CutterAsk extends infer A ? (A extends { n: number } ? Omit<A, 'n'> : never) : never, hand: Transferable[] = []): Promise<CutFrame[]> {
    const n = ++this.n;
    return new Promise((done, failed) => {
      this.waiting.set(n, { done, failed });
      this.worker.postMessage({ ...what, n }, hand);
    });
  }

  close(): void {
    this.worker.terminate();
  }
}

const settled = (run: Run) => run.state === 'done' || run.state === 'failed';
/** The last second of the file it's cut out up to. */
const upTo = (run: Run) => (run.state === 'done' ? run.to : (run.t[run.t.length - 1] ?? run.from));
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());

/** Nobody's wanted it for a while, or the camera has the phone. */
const called = (run: Run) => resting || (run.wanted <= 0 && performance.now() - run.left > LINGER_MS);

/** Whether they can be told from the room, going by what's been looked at so far. */
function sureOf(mediaId: string): boolean | undefined {
  const mine = runs.filter((r) => r.mediaId === mediaId);
  const frames = mine.reduce((n, r) => n + r.t.length, 0);
  return frames < FEW ? undefined : mine.reduce((n, r) => n + r.unsure, 0) / frames < TOO_UNSURE;
}

/** Says what's known about a file by now. */
function learn(mediaId: string): void {
  const sure = sureOf(mediaId);
  if (sure !== undefined && useKnown.getState().sure[mediaId] !== sure) useKnown.setState((s) => ({ sure: { ...s.sure, [mediaId]: sure } }));
  tell();
}

/**
 * All of it was cut out before this page opened: signing in and paying take them off it and back, and the post they come
 * back to is the one they left, light and all.
 */
async function fromBefore(run: Run): Promise<boolean> {
  if (run.t.length) return false;
  const had = await keptBeside(run.mediaId).then((bytes) => bytes && unpackCuts(bytes), () => undefined);
  if (!had || had.from > run.from + 0.05 || had.to < run.to - 0.05) return false;
  Object.assign(run, had, { state: 'done' });
  learn(run.mediaId);
  return true;
}

/** Goes through one stretch. What's there already stays, and it goes on from the end of it. */
async function cut(run: Run): Promise<void> {
  if (await fromBefore(run)) return;
  const { to } = run;
  const [blob, code, body] = await Promise.all([mediaBlob(run.mediaId), cutFile(), Promise.race([bodyFile(), new Promise<undefined>((r) => setTimeout(r, BODY_WAIT_MS))])]);
  if (!blob || !code) throw new Error('Nothing to cut out.');
  const { ALL_FORMATS, BlobSource, CanvasSink, Input } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const hand = new Hand();
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('It could not be read.');
    const { w, h } = pictureSize(await track.getDisplayWidth(), await track.getDisplayHeight());
    Object.assign(run, { w: w / 2, h: h / 2 });
    await hand.ask({ do: 'open', file: code, body, w, h });
    const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const pixels = (canvas: HTMLCanvasElement | OffscreenCanvas) => (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, w, h).data.buffer;
    const first = await track.getFirstTimestamp();
    const seen = rooms.get(run.mediaId) ?? [];
    for (const g of seen.filter((_, i) => i % Math.ceil(seen.length / STUDY) === 0)) void hand.ask({ do: 'study', pixels: g.pixels.slice().buffer, w: g.w, h: g.h }).catch(() => undefined);
    let broke: Error | undefined;
    const begun = performance.now();
    const had = run.t.length;
    const keep = (frames: CutFrame[]) => {
      for (const f of frames) {
        if (f.t <= (run.t[run.t.length - 1] ?? -1)) continue;
        run.t.push(f.t);
        run.packed.push(f.packed);
        run.unsure += f.unsure;
      }
      const made = run.t.length - had;
      if (made > 1) run.speed = (run.t[run.t.length - 1] - run.t[had]) / ((performance.now() - begun) / 1000);
      learn(run.mediaId);
    };
    const jobs: Promise<void>[] = [];
    // It starts a few frames before the first one that's needed, or before where it left off: by then it knows where to
    // look, and that one has its neighbors.
    const from = Math.max(first, had ? run.t[had - 1] - 0.25 : run.from - 0.25);
    for await (const { canvas, timestamp } of sink.canvases(from, to + 0.1)) {
      if (called(run) || broke) break;
      const of = pixels(canvas);
      const job = hand.ask({ do: 'push', t: timestamp, pixels: of }, [of]).then(keep, (why: Error) => void (broke ??= why));
      jobs.push(job);
      if (hand.out >= OUT) await jobs[jobs.length - OUT];
    }
    await Promise.all(jobs);
    if (broke) throw broke;
    if (called(run)) return;
    keep(await hand.ask({ do: 'end' }));
    // Unless somebody wants more of it by now.
    if (run.to < to + 0.05) {
      run.state = 'done';
      void keepBeside(run.mediaId, packCuts(run)).catch(() => false);
    }
  } finally {
    hand.close();
    input.dispose();
  }
}

let working = false;
/** One stretch after the other, whatever somebody's waiting on first. */
async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    for (;;) {
      const run = resting ? undefined : [...runs].reverse().find((r) => r.state === 'waiting' && r.wanted > 0);
      if (!run) return;
      run.state = 'working';
      busy(run.mediaId, true);
      try {
        await cut(run);
        // Called off partway: what's there is kept, and the next one who wants it gets the rest.
        if (run.state === 'working') run.state = 'waiting';
        if (called(run)) continue;
      } catch (err) {
        console.warn('cutouts', err);
        run.state = 'failed';
      } finally {
        busy(run.mediaId, false);
      }
      tell();
      makeRoom();
    }
  } finally {
    working = false;
    tell();
  }
}

/** The oldest nobody's looking at go when there's too much. */
function makeRoom(): void {
  let frames = runs.reduce((n, r) => n + r.t.length, 0);
  for (const run of [...runs]) {
    if (frames <= KEEP_FRAMES) return;
    if (run.wanted > 0) continue;
    frames -= run.t.length;
    runs.splice(runs.indexOf(run), 1);
  }
}

export function followCuts(stretches: Stretch[]): Cuts | undefined {
  if (!canCutOut() || !stretches.length) return undefined;
  const mine = [...stretches].reverse().map((s) => {
    let run = runs.find((r) => r.mediaId === s.mediaId && r.from <= s.from + 0.05 && r.to >= s.from - 0.05);
    if (!run) runs.push((run = { ...s, w: 0, h: 0, t: [], packed: [], unsure: 0, speed: 0, state: 'waiting', wanted: 0, left: 0 }));
    // The same take, and more of it: it goes on from where it is.
    const more = run.to < s.to - 0.05;
    if (more) run.to = s.to;
    if ((more && run.state === 'done') || (run.state === 'failed' && run.wanted <= 0)) run.state = 'waiting';
    run.wanted += 1;
    return run;
  });
  void work();
  let stopped = false;
  const runAt = (mediaId: string, t: number) => mine.find((r) => r.mediaId === mediaId && t >= r.from - 0.1 && t <= r.to + 0.1);
  return {
    at(mediaId, t) {
      const run = runAt(mediaId, t);
      if (!run || !run.t.length) return undefined;
      // The last frame that starts at or before this moment, give or take how files round it.
      let [lo, hi] = [0, run.t.length - 1];
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (run.t[mid] <= t + 0.004) lo = mid;
        else hi = mid - 1;
      }
      // Not come this far yet, or it's from before the first one. The last one there is only good for its own frame,
      // until it's known there's nothing after it.
      const last = lo === run.t.length - 1;
      if (last && run.state !== 'done' ? Math.abs(t - run.t[lo]) > 0.02 : Math.abs(t - run.t[lo]) > 0.12 && !last) return undefined;
      return { w: run.w, h: run.h, packed: run.packed[lo] };
    },
    ready(mediaId, t) {
      const run = runAt(mediaId, t);
      if (!run) return false;
      if (run.state === 'done') return true;
      const ahead = upTo(run) - t;
      return run.state === 'working' && ahead > LEAD_SEC && (run.speed > 1.3 || ahead + run.speed * (run.to - t) > run.to - t + 0.5);
    },
    sure: (mediaId) => sureOf(mediaId) !== false && !mine.some((r) => r.mediaId === mediaId && r.state === 'failed'),
    all(onProgress, signal) {
      return new Promise((resolve) => {
        const check = () => {
          const span = mine.reduce((n, r) => n + (r.to - r.from), 0);
          onProgress?.(Math.min(1, mine.reduce((n, r) => n + (settled(r) ? r.to - r.from : Math.max(0, upTo(r) - r.from)), 0) / Math.max(0.01, span)));
          if (!signal?.aborted && !stopped && !mine.every(settled)) return;
          listeners.delete(check);
          signal?.removeEventListener('abort', check);
          resolve();
        };
        listeners.add(check);
        signal?.addEventListener('abort', check);
        check();
      });
    },
    stop() {
      if (stopped) return;
      stopped = true;
      for (const run of mine) {
        run.wanted -= 1;
        run.left = performance.now();
      }
      tell();
    },
  };
}

/** Whether they can be told from the room in any of these. Undefined until it's looked. */
export function useSure(mediaIds: (string | undefined)[]): boolean | undefined {
  return useKnown((s) => {
    const known = mediaIds.flatMap((id) => (id && s.sure[id] !== undefined ? [s.sure[id]] : []));
    return known.length ? known.some(Boolean) : undefined;
  });
}

/** Whether any of these is being cut out right now. */
export const useCutting = (mediaIds: (string | undefined)[]): boolean => useKnown((s) => mediaIds.some((id) => !!id && s.busy[id]));

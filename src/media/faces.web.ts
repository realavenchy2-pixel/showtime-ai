import type { FaceSeen } from '@/engine/types';

import { finder, LOOKS_AT, openNet, type Face } from './faceNet';
import type { Glance } from './faces';
import { goTo, opened } from './frames.web';

// Where their face is all through a take, found on this device, so a close-up lands on it. The recorder keeps a small
// picture every second or so while it rolls, and they're looked through the moment it stops.

export type { Glance };

/** How far apart the moments are, and the most of them in one take. */
const EVERY_SEC = 0.75;
const MOST = 28;
/** A page that's playing something gets its turn this often. */
const TURN_MS = 8;

/** How far apart to look, in a take this long. */
export const glanceEvery = (seconds: number): number => Math.max(EVERY_SEC, seconds / MOST);

let net: Promise<Float32Array | undefined> | undefined;

/** Gets what it needs while the camera's opening, so it's there when the take lands. */
export function readyToLook(): Promise<Float32Array | undefined> {
  net ??= fetch('/face.bin')
    .then((res) => (res.ok ? res.arrayBuffer() : undefined))
    .then((file) => file && openNet(file))
    .catch(() => undefined)
    .then((ready) => {
      // Not this time. The next take asks again.
      if (!ready) net = undefined;
      return ready;
    });
  return net;
}

/** Lets everything else on the page have a go, when it's been a while. */
function turns() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN_MS) return;
    await new Promise((r) => setTimeout(r, 0));
    since = performance.now();
  };
}

const round = (n: number, to: number) => Math.round(n * to) / to;
const seenAt = (t: number, face: Face): FaceSeen => ({ t: round(t, 100), x: round(face.x, 1000), y: round(face.y, 1000) });

let pad: CanvasRenderingContext2D | null | undefined;

/** What a video shows right now, small. */
export function glance(el: HTMLVideoElement, t: number): Glance | undefined {
  if (!el.videoWidth || !el.videoHeight) return undefined;
  const { w, h } = el.videoWidth > el.videoHeight ? LOOKS_AT.wide : LOOKS_AT.tall;
  try {
    pad ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!pad) return undefined;
    if (pad.canvas.width !== w || pad.canvas.height !== h) [pad.canvas.width, pad.canvas.height] = [w, h];
    pad.drawImage(el, 0, 0, w, h);
    return { t, w, h, pixels: pad.getImageData(0, 0, w, h).data };
  } catch {
    return undefined;
  }
}

/** Where they are in each of them. Undefined when it couldn't look, empty when nobody was there. */
export async function facesFrom(glances: Glance[]): Promise<FaceSeen[] | undefined> {
  const ready = glances.length ? await readyToLook() : undefined;
  if (!ready) return undefined;
  const find = finder(ready, turns());
  const seen: FaceSeen[] = [];
  for (const g of glances) {
    const face = await find(g.pixels, g.w, g.h);
    if (face) seen.push(seenAt(g.t, face));
  }
  return seen;
}

/** The same for footage that wasn't just shot here, from one second of the file to another. */
export async function facesIn(blob: Blob, from: number, to: number): Promise<FaceSeen[] | undefined> {
  const ready = await readyToLook();
  if (!ready) return undefined;
  return opened(blob, async (el, duration) => {
    const start = Math.max(0, from);
    const end = Math.min(duration - 0.05, to);
    const looks = Math.max(1, Math.round((end - start) / glanceEvery(end - start)));
    const find = finder(ready, turns());
    const seen: FaceSeen[] = [];
    for (let i = 0; i < looks; i++) {
      const t = start + ((end - start) * (i + 0.5)) / looks;
      const g = (await goTo(el, t)) ? glance(el, t) : undefined;
      const face = g && (await find(g.pixels, g.w, g.h));
      if (face) seen.push(seenAt(t, face));
    }
    return seen;
  });
}

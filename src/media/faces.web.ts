import type { FaceSeen } from '@/engine/types';

import { findFaces, LOOKS_AT, mainFace, openNet } from './faceNet';
import { opened, goTo } from './frames.web';

// Goes through a take on this device and finds where their face is, about once a second, so a close-up lands on it.

/** How often it looks, and the most times in one take. */
const EVERY_SEC = 0.75;
const MOST_LOOKS = 28;
/** A page that's playing something gets its turn this often. */
const TURN_MS = 8;

let net: Promise<Float32Array | undefined> | undefined;

/** Gets what it needs while the camera's still open, so it's there when the take lands. */
export function readyToLook(): void {
  net ??= fetch('/face.bin')
    .then((res) => (res.ok ? res.arrayBuffer() : undefined))
    .then((file) => file && openNet(file))
    .catch(() => undefined)
    .then((ready) => {
      // Not this time. The next take asks again.
      if (!ready) net = undefined;
      return ready;
    });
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

/** Where they are, from one second of the file to another. Undefined when it couldn't look, empty when nobody was there. */
export async function facesIn(blob: Blob, from: number, to: number): Promise<FaceSeen[] | undefined> {
  readyToLook();
  const ready = await net;
  if (!ready) return undefined;
  return opened(blob, async (el, duration) => {
    const wide = el.videoWidth > el.videoHeight;
    const { w, h } = wide ? LOOKS_AT.wide : LOOKS_AT.tall;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return undefined;
    const start = Math.max(0, from);
    const end = Math.min(duration - 0.05, to);
    const looks = Math.max(1, Math.min(MOST_LOOKS, Math.ceil((end - start) / EVERY_SEC)));
    const seen: FaceSeen[] = [];
    const turn = turns();
    for (let i = 0; i < looks; i++) {
      const t = start + ((end - start) * (i + 0.5)) / looks;
      if (!(await goTo(el, t))) continue;
      g.drawImage(el, 0, 0, w, h);
      const face = mainFace(await findFaces(ready, g.getImageData(0, 0, w, h).data, w, h, turn));
      if (face) seen.push({ t: Math.round(t * 100) / 100, x: Math.round(face.x * 1000) / 1000, y: Math.round(face.y * 1000) / 1000 });
    }
    return seen;
  });
}

import { breaksIn, GLANCE, GLANCES, type Glance } from './breakFinder';
import type { Breaks } from './breaks';

// Where a clip somebody shows cuts, measured right here while it goes up: every frame's read off the file at the size
// of a stamp, and nothing of it is kept.

/** Longer than this and nobody watches all of it. Mirrors `WATCH_SEC` in server/src/watch.mjs. */
const LONGEST_SEC = 240;
/** A phone that needs longer than this doesn't hold up the watching. */
const GIVE_UP_MS = 45_000;
/** It's drawn at a few times the size and averaged down, or a brick wall would flicker. */
const FINE = 4;

export type { Breaks };

/** The seconds it cuts at, and how long all of it is. Nothing when it can't be read here, or there's more of it than gets watched. */
export async function breaksOf(blob: Blob): Promise<Breaks | undefined> {
  if (typeof document === 'undefined' || typeof VideoDecoder === 'undefined') return undefined;
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return undefined;
    const first = await track.getFirstTimestamp();
    const seconds = (await track.computeDuration()) - first;
    if (seconds > LONGEST_SEC) return undefined;
    const size = GLANCE * FINE;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = 'medium';
    const stop = performance.now() + GIVE_UP_MS;
    const glances: Glance[] = [];
    let next = first;
    for await (const sample of new VideoSampleSink(track).samples()) {
      const t = sample.timestamp;
      if (t < next - 0.004) {
        sample.close();
        continue;
      }
      next = t + 1 / GLANCES;
      sample.draw(ctx, 0, 0, size, size);
      sample.close();
      glances.push({ t: t - first, px: small(ctx.getImageData(0, 0, size, size).data) });
      if (performance.now() > stop) return undefined;
    }
    return glances.length > 1 ? { cuts: breaksIn(glances), seconds } : undefined;
  } finally {
    input.dispose();
  }
}

function small(data: Uint8ClampedArray): Uint8Array {
  const size = GLANCE * FINE;
  const sums = new Float32Array(GLANCE * GLANCE * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = (Math.floor(y / FINE) * GLANCE + Math.floor(x / FINE)) * 3;
      for (let c = 0; c < 3; c++) sums[to + c] += data[from + c];
    }
  }
  return Uint8Array.from(sums, (v) => v / (FINE * FINE));
}

import type { ClipLook } from './frames';
import { doneWith, playerFor } from './offstage.web';

// Stills for the director's eyes: frames from the live camera during the walkaround, frames spread over a
// take after it lands, and moments of a clip the artist shows them. Small JPEGs, so all of it fits in one request.

export type { ClipLook };

/** A JPEG of what a video element shows right now, at most `width` wide. Undefined before the first frame. */
export function frameOf(el: HTMLVideoElement, width = 768, quality = 0.7): string | undefined {
  const w = el.videoWidth;
  const h = el.videoHeight;
  if (!w || !h) return undefined;
  try {
    const scale = Math.min(1, width / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const g = canvas.getContext('2d');
    if (!g) return undefined;
    g.drawImage(el, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return undefined;
  }
}

function once(el: HTMLMediaElement, event: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      el.removeEventListener(event, onEvent);
      el.removeEventListener('error', onError);
      resolve(ok);
    };
    const onEvent = () => done(true);
    const onError = () => done(false);
    const timer = setTimeout(() => done(false), timeoutMs);
    el.addEventListener(event, onEvent);
    el.addEventListener('error', onError);
  });
}

/** Opens a clip out of sight, for `look` to go through, and lets go of it after. */
export async function opened<T>(blob: Blob, look: (el: HTMLVideoElement, duration: number) => Promise<T>): Promise<T | undefined> {
  if (typeof document === 'undefined') return undefined;
  const url = URL.createObjectURL(blob);
  const el = playerFor(url);
  try {
    if (!(await once(el, 'loadedmetadata', 8000))) return undefined;
    let duration = el.duration;
    // One saved by the browser's recorder may not know its own length until it's been seeked to the end.
    if (!Number.isFinite(duration) || duration <= 0) {
      el.currentTime = 1e7;
      await once(el, 'seeked', 4000);
      duration = el.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) return undefined;
    return await look(el, duration);
  } finally {
    doneWith(el);
    URL.revokeObjectURL(url);
  }
}

export async function goTo(el: HTMLVideoElement, sec: number): Promise<boolean> {
  el.currentTime = sec;
  return once(el, 'seeked', 4000);
}

/** Frames spread evenly over a recorded clip. */
export async function framesFromVideo(blob: Blob, count = 6, width = 640): Promise<string[]> {
  const frames = await opened(blob, async (el, duration) => {
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      if (!(await goTo(el, Math.min(duration - 0.05, (duration * (i + 0.5)) / count)))) continue;
      const frame = frameOf(el, width, 0.7);
      if (frame) out.push(frame);
    }
    return out;
  });
  return frames ?? [];
}

/** How far apart the two frames of a moment are: enough to see a move, too little to miss a cut between moments. */
const PAIR_SEC = 0.33;

/** What there is to see in a clip somebody shows: moments spread over it, two frames each, and how it's shaped. `onOpen` hears the shape first, before the looking starts. */
export async function lookOver(blob: Blob, onOpen?: (wide: boolean) => void, moments = 8): Promise<ClipLook | undefined> {
  return opened(blob, async (el, duration) => {
    onOpen?.(el.videoWidth >= el.videoHeight);
    const frames: string[] = [];
    for (let i = 0; i < moments; i++) {
      const at = Math.min(duration - 0.05, (duration * (i + 0.5)) / moments);
      const pair: string[] = [];
      for (const t of [at, Math.min(duration - 0.02, at + PAIR_SEC)]) {
        const frame = (await goTo(el, t)) ? frameOf(el, 640, 0.66) : undefined;
        if (frame) pair.push(frame);
      }
      // Half a moment would put every one after it with the wrong partner.
      if (pair.length === 2) frames.push(...pair);
    }
    if (!frames.length) return undefined;
    await goTo(el, Math.min(duration * 0.25, 2));
    return { frames, seconds: duration, wide: el.videoWidth >= el.videoHeight, thumb: frameOf(el, 320, 0.6) };
  });
}

/** Each shot of it, two frames each: how it starts and how it ends. A shot that won't give up both throws off every one after it, so then there's nothing. */
export async function shotFrames(blob: Blob, shots: { start: number; end: number }[]): Promise<string[]> {
  const frames = await opened(blob, async (el) => {
    const out: string[] = [];
    for (const { start, end } of shots) {
      const in_ = Math.min(0.15, (end - start) / 4);
      for (const t of [start + in_, end - in_]) {
        const frame = (await goTo(el, t)) ? frameOf(el, 640, 0.66) : undefined;
        if (!frame) return [];
        out.push(frame);
      }
    }
    return out;
  });
  return frames ?? [];
}

/** One frame of a clip at `sec` seconds in, as a JPEG. */
export async function frameAt(blob: Blob, sec: number, width = 1024): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const url = URL.createObjectURL(blob);
  try {
    return await frameFrom(url, sec, width, 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The same, for a clip that has an address. */
export async function frameFrom(url: string, sec: number, width: number, quality: number): Promise<string | undefined> {
  const el = playerFor(url);
  try {
    // Never wait for the first frame itself: an iPhone doesn't load one until it's asked to go somewhere.
    if (!(await once(el, 'loadedmetadata', 8000))) return undefined;
    await goTo(el, Math.max(0.001, sec));
    return frameOf(el, width, quality);
  } finally {
    doneWith(el);
  }
}

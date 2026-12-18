// Stills for the director's eyes: frames from the live camera during the walkaround, and frames
// spread over a take after it lands. Small JPEGs, so a whole walkaround fits in one request.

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

/**
 * Frames spread evenly over a recorded clip. A take saved by the browser's recorder may not know
 * its own length until it's been seeked to the end, so that happens first.
 */
export async function framesFromVideo(blob: Blob, count = 6, width = 640): Promise<string[]> {
  if (typeof document === 'undefined') return [];
  const url = URL.createObjectURL(blob);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.src = url;
  const out: string[] = [];
  try {
    if (!(await once(el, 'loadedmetadata', 8000))) return [];
    let duration = el.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      el.currentTime = 1e7;
      await once(el, 'seeked', 4000);
      duration = el.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) return [];
    for (let i = 0; i < count; i++) {
      el.currentTime = Math.min(duration - 0.05, (duration * (i + 0.5)) / count);
      if (!(await once(el, 'seeked', 4000))) continue;
      const frame = frameOf(el, width, 0.7);
      if (frame) out.push(frame);
    }
    return out;
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
}

/** One frame of a clip at `sec` seconds in, as a JPEG. */
export async function frameAt(blob: Blob, sec: number, width = 1024): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const url = URL.createObjectURL(blob);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.src = url;
  try {
    if (!(await once(el, 'loadeddata', 8000))) return undefined;
    el.currentTime = Math.max(0, sec);
    await once(el, 'seeked', 4000);
    return frameOf(el, width, 0.85);
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
}

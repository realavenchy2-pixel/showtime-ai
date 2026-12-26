import { addDirectorMessage, videoRange } from './actions';
import { formatTime } from './director';
import { canTouchUp } from './touchup';
import type { Fill, Project } from './types';

// Change any part: after the video exists, the artist marks a box on one stretch (up to 10 seconds)
// and says what goes there. Only that box is redrawn; everything outside it stays the way it was.
// The changed clip replaces that stretch in the next export. A newer change over the same moment
// takes the place of an older one.

export const FILL_MAX_SEC = 10;
export const FILL_MIN_SEC = 1;

const round = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Change any part opens once there's a cut to change. */
export function canFill(p: Project): boolean {
  return canTouchUp(p) && p.cut.segments.length > 0;
}

/** A box that fits in the frame and is big enough to draw in (at least a twentieth of each side). */
export function cleanBox(box: Fill['box']): Fill['box'] | undefined {
  const x = clamp01(box.x);
  const y = clamp01(box.y);
  const w = Math.min(clamp01(box.w), 1 - x);
  const h = Math.min(clamp01(box.h), 1 - y);
  if (!(w >= 0.05 && h >= 0.05)) return undefined;
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}

/** The stretch a change covers, inside the video and between 1 and 10 seconds. */
export function fillSpan(p: Project, start: number, end: number): { start: number; end: number } | undefined {
  const r = videoRange(p);
  const s = Math.max(r.start, Math.min(start, end));
  const e = Math.min(r.end, Math.max(start, end), s + FILL_MAX_SEC);
  if (e - s < FILL_MIN_SEC - 0.001) return undefined;
  return { start: round(s), end: round(e) };
}

export function addFill(p: Project, input: { start: number; end: number; box: Fill['box']; prompt: string }, now = Date.now()): Project {
  if (!canFill(p)) return p;
  const span = fillSpan(p, input.start, input.end);
  const box = cleanBox(input.box);
  const prompt = input.prompt.trim().slice(0, 500);
  if (!span || !box || !prompt) return p;
  // A change over the same moment replaces the older one, but only once it works: until then the
  // older change stays in the video.
  const replaces = (p.fills ?? []).filter((f) => !(f.end <= span.start || f.start >= span.end)).map((f) => f.id);
  const fill: Fill = { id: `fill-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...span, box, prompt, state: 'making', at: now, ...(replaces.length ? { replaces } : {}) };
  return addDirectorMessage({ ...p, fills: [...(p.fills ?? []), fill] }, `Changing ${formatTime(span.start)} to ${formatTime(span.end)}: ${prompt}. Everything outside the box stays the way it is.`);
}

export function setFillResult(p: Project, id: string, patch: { mediaId?: string; url?: string; error?: string }): Project {
  const fill = p.fills?.find((f) => f.id === id);
  if (!fill || fill.state !== 'making') return p;
  const done: Fill = patch.mediaId ? { ...fill, state: 'ready', mediaId: patch.mediaId, url: patch.url } : { ...fill, state: 'failed', error: patch.error ?? "It didn't come back." };
  let fills = p.fills!.map((f) => (f.id === id ? done : f));
  if (done.state === 'ready' && fill.replaces?.length) {
    const replaced = fills.filter((f) => fill.replaces!.includes(f.id));
    fills = fills.filter((f) => !fill.replaces!.includes(f.id)).map((f) => (f.id === id ? { ...f, replaces: undefined, replaced } : f));
  }
  const next = { ...p, fills };
  const when = `${formatTime(fill.start)} to ${formatTime(fill.end)}`;
  return addDirectorMessage(
    next,
    done.state === 'ready' ? `The change at ${when} is in. Export again and it's in the video.` : `The change at ${when} didn't work (${done.error}). Try a smaller box or describe it another way.`,
  );
}

/** Takes a change out. Undo: whatever it replaced comes back. */
export function removeFill(p: Project, id: string): Project {
  const fill = p.fills?.find((f) => f.id === id);
  if (!fill) return p;
  return { ...p, fills: [...p.fills!.filter((f) => f.id !== id), ...(fill.replaced ?? [])] };
}

/** Finished changes, in order, for the composition. */
export function readyFills(p: Pick<Project, 'fills'>): Fill[] {
  return (p.fills ?? []).filter((f) => f.state === 'ready' && !!f.mediaId).sort((a, b) => a.start - b.start);
}

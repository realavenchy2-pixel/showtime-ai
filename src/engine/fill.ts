import { addDirectorMessage, videoRange } from './actions';
import { formatTime } from './director';
import { canTouchUp } from './touchup';
import type { Fill, Project } from './types';

// Change any part: after the video exists, the artist marks a box on one stretch (up to 10 seconds)
// and says what goes there. Only that box is redrawn; everything outside it stays the way it was.
// The changed clip replaces that stretch in the next export. Somewhere else in the same picture, a newer
// change goes on top of the older one (the mic, then the dancers); over the same spot, it takes its place.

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

/** Two boxes that are mostly the same spot. */
export function sameSpot(a: Fill['box'], b: Fill['box']): boolean {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h) > 0.6;
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.end > b.start && a.start < b.end;

/** The whole video in stretches one pass holds, split where it cuts anyway when there's a cut near enough. */
export function allTheWay(p: Project): { start: number; end: number }[] {
  const r = videoRange(p);
  const cuts = p.cut.segments.map((s) => s.end).filter((t) => t > r.start && t < r.end);
  const out: { start: number; end: number }[] = [];
  let at = r.start;
  while (r.end - at > FILL_MAX_SEC + 0.001) {
    const cut = cuts.filter((t) => t - at >= FILL_MAX_SEC / 2 && t - at <= FILL_MAX_SEC && r.end - t >= FILL_MIN_SEC).pop();
    // What's left after it is never too short to make.
    const end = cut ?? Math.min(at + FILL_MAX_SEC, r.end - FILL_MIN_SEC);
    out.push({ start: round(at), end: round(end) });
    at = end;
  }
  out.push({ start: round(at), end: round(r.end) });
  return out;
}

export function addFill(p: Project, input: { start: number; end: number; box: Fill['box']; prompt: string }, now = Date.now()): Project {
  const span = fillSpan(p, input.start, input.end);
  return span ? addFills(p, { ...input, spans: [span] }, now) : p;
}

/** One change, in as many stretches as it runs. */
export function addFills(p: Project, input: { spans: { start: number; end: number }[]; box: Fill['box']; prompt: string }, now = Date.now()): Project {
  const box = cleanBox(input.box);
  const prompt = input.prompt.trim().slice(0, 500);
  if (!canFill(p) || !box || !prompt || !input.spans.length) return p;
  const key = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const many = input.spans.length > 1;
  // Nothing's over the picture yet, so the cutaways land on top of it.
  const under = !p.broll.approved && !p.skipped.includes('broll');
  const made = input.spans.map((span, i): Fill => {
    // A change over the same spot replaces the older one, but only once it works: until then the
    // older change stays in the video.
    const replaces = (p.fills ?? []).filter((f) => overlaps(f, span) && sameSpot(f.box, box)).map((f) => f.id);
    return { id: `fill-${key}${many ? `-${i}` : ''}`, ...span, box, prompt, state: 'making', at: now + i, ...(under ? { under } : {}), ...(many ? { group: key } : {}), ...(replaces.length ? { replaces } : {}) };
  });
  const [from, to] = [made[0].start, made[made.length - 1].end];
  return addDirectorMessage({ ...p, fills: [...(p.fills ?? []), ...made] }, `Changing ${formatTime(from)} to ${formatTime(to)}: ${prompt}. Everything outside the box stays the way it is.`);
}

/** An older change over the same moment that's still being made: this one's made from what comes back. */
export function waitsOn(p: Project, id: string): Fill | undefined {
  const fill = p.fills?.find((f) => f.id === id);
  return fill && p.fills!.find((f) => f.id !== id && f.at < fill.at && f.state === 'making' && overlaps(f, fill));
}

/** It's about to be made: what's already changed in those seconds is in the picture it's made from. */
export function startFillOn(p: Project, id: string): Project {
  const fill = p.fills?.find((f) => f.id === id);
  if (!fill) return p;
  const on = readyFills(p).filter((f) => f.id !== id && overlaps(f, fill) && !fill.replaces?.includes(f.id) && (!fill.under || f.under)).map((f) => f.id);
  return { ...p, fills: p.fills!.map((f) => (f.id === id ? { ...f, on: on.length ? on : undefined } : f)) };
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
  // In a few passes, it's one change: it's said once, when the last one's back.
  const all = fill.group ? fills.filter((f) => f.group === fill.group) : [done];
  if (all.some((f) => f.state === 'making')) return next;
  const bad = all.filter((f) => f.state === 'failed');
  const when = (fs: Fill[]) => fs.map((f) => `${formatTime(f.start)} to ${formatTime(f.end)}`).join(', ');
  return addDirectorMessage(
    next,
    bad.length
      ? `The change at ${when(bad)} didn't work (${bad[0].error}). Try a smaller box or describe it another way.`
      : `The change at ${formatTime(all[0].start)} to ${formatTime(all[all.length - 1].end)} is in.${p.versions?.length ? " Export again and it's in the video." : ''}`,
  );
}

/** Takes a change out, and what was made on top of it. Undo: whatever it replaced comes back. */
export function removeFill(p: Project, id: string): Project {
  const fill = p.fills?.find((f) => f.id === id);
  if (!fill) return p;
  const gone = new Set([id]);
  for (let more = true; more; ) {
    more = false;
    for (const f of p.fills!) if (!gone.has(f.id) && f.on?.some((x) => gone.has(x))) more = !!gone.add(f.id);
  }
  return { ...p, fills: [...p.fills!.filter((f) => !gone.has(f.id)), ...(fill.replaced ?? [])] };
}

/** Finished changes, oldest first, for the composition: a newer one goes over an older one. */
export function readyFills(p: Pick<Project, 'fills'>): Fill[] {
  return (p.fills ?? []).filter((f) => f.state === 'ready' && !!f.mediaId).sort((a, b) => a.at - b.at);
}

import { follows, needsHands, takeLines } from './follow';
import { canEditLike, shownEditIn } from './editWish';
import type { PlanNotes } from './planTalk';
import type { Project, ShownVideo } from './types';

// A video the artist shows their director while they plan: a link, a clip off their phone, or something they
// point the camera at. The director watches it and says what works in it, the artist picks what they want
// from it, and that goes in the plan. It's the feel that gets taken (how the camera moves, the pace, the
// light), never the shots, the place or the story. What was watched isn't kept, only what came out of it.

const MOST_WANTS = 6;
const WANT_MAX = 60;

export type LinkOf = { can: true; id: string; url: string } | { can: false; where?: string };

/** Places a director can't go in and watch from. They still have a way: save it, and pick the file. */
const CLOSED: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/i, 'Instagram'],
  [/(^|\.)tiktok\.com$/i, 'TikTok'],
  [/(^|\.)(facebook\.com|fb\.watch)$/i, 'Facebook'],
  [/(^|\.)(twitter|x)\.com$/i, 'X'],
  [/(^|\.)snapchat\.com$/i, 'Snapchat'],
];

/** The link in what they pasted, which can be a whole message, and whether the director can watch it. Nothing when there's no link in it. */
export function linkOf(text: string): LinkOf | undefined {
  const found = /(?:https?:\/\/|(?=(?:[a-z0-9-]+\.)+[a-z]{2,}\/))[^\s<>"']+/i.exec(text.slice(0, 2000))?.[0];
  if (!found) return undefined;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(found) ? found : `https://${found}`);
  } catch {
    return undefined;
  }
  const short = /(^|\.)youtu\.be$/i.test(url.hostname);
  if (short || /(^|\.)youtube(-nocookie)?\.com$/i.test(url.hostname)) {
    const id = short ? url.pathname.split('/')[1] : (url.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(url.pathname)?.[1]);
    return /^[\w-]{11}$/.test(id ?? '') ? { can: true, id: id!, url: `https://www.youtube.com/watch?v=${id}` } : { can: false };
  }
  return { can: false, where: CLOSED.find(([host]) => host.test(url.hostname))?.[1] };
}

/** What to do about a link that can't be watched. */
export const cantWatch = (link: { where?: string }): string =>
  `${link.where ? `${link.where} doesn't let your director in.` : "Your director can't open that one."} Save the video or screen record it, then pick it below.`;

let counter = 0;

/** They put one on. What they wanted from the one before stays: it's in the plan already. */
export function showVideo(p: Project, video: Pick<ShownVideo, 'from' | 'url' | 'thumb' | 'wide'>): Project {
  if (p.planApproved) return p;
  const shown: ShownVideo = { ...video, id: `shown-${Date.now().toString(36)}${(counter += 1).toString(36)}`, watching: true };
  // An idea made from a bare link is out of date the moment somebody really watches one.
  return { ...p, shown, inspiration: video.url ?? p.inspiration, planIdeas: p.planIdeas?.filter((i) => i.source !== 'inspiration') };
}

/** What it looks like, once it's open. */
export const videoOpened = (p: Project, id: string, look: Pick<ShownVideo, 'thumb' | 'wide'>): Project => (p.shown?.id === id ? { ...p, shown: { ...p.shown, ...look } } : p);

/** What came back from watching it. Nothing changes if they've put on another one since. */
export function videoWatched(p: Project, id: string, out: Pick<ShownVideo, 'title' | 'by' | 'plays' | 'saw' | 'hits' | 'picks' | 'takes' | 'edit'>): Project {
  if (p.shown?.id !== id) return p;
  const { title, by, plays, saw, hits, picks, takes, edit } = out;
  const next: Project = { ...p, shown: { ...p.shown, title, by, plays, saw, hits, picks, ...(takes?.length ? { takes } : {}), watching: undefined, error: undefined } };
  return edit ? shownEditIn(next, id, edit) : next;
}

/** It couldn't be watched, and why. */
export const videoMissed = (p: Project, id: string, why: string): Project => (p.shown?.id === id ? { ...p, shown: { ...p.shown, watching: undefined, error: why } } : p);

/** They took it off. What they already wanted from it stays, because that's in the plan. */
export function putAway(p: Project): Project {
  if (!p.shown || p.planApproved) return p;
  return { ...p, shown: undefined, inspiration: p.inspiration === p.shown.url ? undefined : p.inspiration };
}

const tidy = (list: string[]) => {
  const seen = new Set<string>();
  return list
    .map((x) => x.replace(/\s+/g, ' ').trim().slice(0, WANT_MAX).trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, MOST_WANTS);
};

/** Everything they want from what they showed, the way the director wrote it down or they picked it. */
export function setWants(p: Project, wants: string[]): Project {
  if (p.planApproved) return p;
  const next = tidy(wants);
  return next.join('\n') === (p.wants ?? []).join('\n') ? p : { ...p, wants: next.length ? next : undefined };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const wantsIt = (p: Pick<Project, 'wants'>, label: string): boolean => !!p.wants?.some((x) => same(x, label));
/** One thing from it, in or out of the plan. */
export const pickFromIt = (p: Project, label: string): Project => setWants(p, wantsIt(p, label) ? (p.wants ?? []).filter((x) => !same(x, label)) : [...(p.wants ?? []), label]);

/** The parts of the plan that aren't about how the video should feel. */
const ELSE = ['make', 'setup', 'idea', 'address', 'band', 'where', 'part', 'from', 'to', 'seconds', 'about', 'message', 'musts', 'hits', 'editLike'] as const satisfies (keyof PlanNotes)[];

/** They've got what they wanted from the video they showed, and the talk moved on to another part of the plan. */
export const onToSomethingElse = (p: Project, notes: PlanNotes): boolean => !!p.wants?.length && !p.shown?.watching && !notes.feel && ELSE.some((k) => notes[k] !== undefined);

/** The page closed while it was being watched: a clip is gone with it, and a link can be put on again. */
export const settleShown = (p: Project): Project => (p.shown?.watching ? { ...p, shown: { ...p.shown, watching: undefined, error: 'We got cut off while I was watching that one. Show me again.' } } : p);

/** What the director knows about it. The picks they can see are named, so both are talking about the same thing. */
export function shownFor(p: Project): Record<string, unknown> | undefined {
  const s = p.shown;
  if (!s || s.error) return undefined;
  if (s.watching) return { watching: true };
  return { from: s.from, title: s.title, by: s.by, saw: s.saw, hits: s.hits, offered: s.picks?.map((x) => x.label), takes: s.takes && takeLines(s.takes).map((x) => `${x.n ? `Take ${x.n}, ` : ''}${x.seconds}: ${x.say}`), moving: s.takes && needsHands(s.takes) ? true : undefined, following: follows(p) ? true : undefined, canEditLike: canEditLike(p) || undefined };
}

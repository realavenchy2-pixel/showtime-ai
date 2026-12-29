import { animeStarted } from './anime';
import { lastFix } from './hook';
import type { Project } from './types';

// What the director knows about somebody when they come back: what they go by, the videos the two of them made and
// what to do better, and the few things they said that would matter next time. Pure: `live/memory.ts` keeps it, on the
// device and on their account, and they can see all of it and throw any of it out.

/** One of their videos, the way the director remembers it. */
export interface PastVideo {
  /** The project it was, so it's only ever remembered once. */
  id: string;
  title: string;
  /** What it was, in the words the director would use: "hook", "music video". */
  kind: string;
  at: number;
  /** It made it onto their phone. */
  saved?: boolean;
  /** The one thing to do better, from the take they kept. */
  fix?: string;
  /** Where they shot it, when that has a name. */
  where?: string;
  /** Thrown out by the artist. It's still here so another device doesn't bring it back. */
  gone?: boolean;
}

/** Something they told the director that's worth knowing next time. */
export interface Remembered {
  id: string;
  text: string;
  at: number;
  gone?: boolean;
}

export interface Memory {
  /** What they go by, and when they said so. */
  name?: string;
  namedAt?: number;
  videos: PastVideo[];
  notes: Remembered[];
  /** They told the director to forget everything: nothing from before this comes back. */
  clearedAt?: number;
}

/** What goes along with what they say, so the director knows who's talking. */
export interface Known {
  name?: string;
  videos: { title: string; kind: string; when: string; saved: boolean; fix?: string; where?: string }[];
  notes: string[];
}

export const NOTHING: Memory = { videos: [], notes: [] };
const MOST_VIDEOS = 12;
const MOST_NOTES = 20;

const tidy = (text: unknown, most: number) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most).trim();
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** What kind of video it was, the way the director would say it. */
export function kindSaid(p: Project): string {
  if (p.anime) return p.anime.style === 'game' ? 'video game snippet' : 'anime snippet';
  if (p.hook) return 'hook';
  const mode = p.format?.mode;
  return mode === 'live' || mode === 'band' ? 'live performance' : mode === 'snippet' ? 'snippet' : 'music video';
}

/** A project as something to remember. Nothing until there's a take or a drawing in it: an idea isn't a video yet. */
export function pastVideo(p: Project): PastVideo | undefined {
  if (p.isSample || !(p.takes.length || p.versions?.length || (p.anime && animeStarted(p.anime)))) return undefined;
  const title = tidy(p.title || p.song?.title, 60);
  if (!title) return undefined;
  const fix = tidy(lastFix(p), 120);
  const spots = [...new Set(Object.values(p.looks).map((l) => l.spot).filter((s): s is string => !!s && s !== 'Where you are'))];
  return {
    id: p.id,
    title,
    kind: kindSaid(p),
    at: Math.max(p.createdAt, ...(p.versions ?? []).map((v) => v.at)),
    ...(p.exportState.saved || p.versions?.length ? { saved: true } : {}),
    ...(fix ? { fix } : {}),
    ...(spots.length ? { where: tidy(spots.slice(0, 2).join(' and '), 80) } : {}),
  };
}

/** The newest of each, newest first, without anything from before they said to forget it. */
function newest<T extends { id: string; at: number }>(all: T[], since: number, most: number): T[] {
  const kept = new Map<string, T>();
  for (const one of all) {
    const had = kept.get(one.id);
    if (one.at > since && (!had || one.at >= had.at)) kept.set(one.id, one);
  }
  return [...kept.values()].sort((a, b) => b.at - a.at).slice(0, most);
}

/** Two memories of the same person as one: this device's and their account's. The newer word on anything wins. */
export function mergeMemory(a: Memory, b: Memory): Memory {
  const cleared = Math.max(a.clearedAt ?? 0, b.clearedAt ?? 0);
  const [named] = [a, b].filter((m) => m.name && (m.namedAt ?? 0) >= cleared).sort((x, y) => (y.namedAt ?? 0) - (x.namedAt ?? 0));
  return {
    ...(named ? { name: named.name, namedAt: named.namedAt ?? 0 } : {}),
    videos: newest([...a.videos, ...b.videos], cleared, MOST_VIDEOS),
    notes: newest([...a.notes, ...b.notes], cleared, MOST_NOTES),
    ...(cleared ? { clearedAt: cleared } : {}),
  };
}

/** With every video that's on this device in it. */
export const withVideos = (m: Memory, projects: Project[]): Memory =>
  // Thrown out, a video stays out until there's something new in it.
  mergeMemory({ ...NOTHING, videos: projects.map(pastVideo).filter((v): v is PastVideo => !!v) }, m);

/** They said something worth keeping: what they go by, or a line about them. */
export function remember(m: Memory, said: { name?: string; note?: string }, now: number): Memory {
  const [name, note] = [tidy(said.name, 40), tidy(said.note, 140)];
  return mergeMemory(m, {
    ...(name ? { name, namedAt: now } : {}),
    videos: [],
    // The same thing said twice is one thing.
    notes: note ? [{ id: plain(note).slice(0, 80), text: note, at: now }] : [],
  });
}

/** One thing, forgotten. */
export function forget(m: Memory, id: string, now: number): Memory {
  const out = <T extends { id: string; at: number }>(all: T[]) => all.map((x) => (x.id === id ? { ...x, gone: true, at: now } : x));
  return { ...m, videos: out(m.videos), notes: out(m.notes) };
}

export const forgetAll = (now: number): Memory => ({ ...NOTHING, clearedAt: now });

/** What's there to see: nothing they threw out. */
export const shownMemory = (m: Memory): Pick<Memory, 'name' | 'videos' | 'notes'> => ({ ...(m.name ? { name: m.name } : {}), videos: m.videos.filter((v) => !v.gone), notes: m.notes.filter((n) => !n.gone) });

const DAY = 86_400_000;
/** How long ago, the way people say it. */
export function ago(at: number, now: number): string {
  const day = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
  };
  const days = Math.max(0, day(now) - day(at));
  if (days < 1) return 'earlier today';
  if (days < 2) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  if (days < 31) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 61) return 'last month';
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return days < 730 ? 'last year' : `${Math.floor(days / 365)} years ago`;
}

/** What the director gets to go by, or nothing when they've never met. `except`: the video they're on now. */
export function known(m: Memory, at: { now: number; except?: string; name?: string }): Known | undefined {
  const { name = at.name, videos, notes } = shownMemory(m);
  const before = videos.filter((v) => v.id !== at.except).slice(0, 4);
  if (!name && !before.length && !notes.length) return undefined;
  return {
    ...(name ? { name } : {}),
    videos: before.map((v) => ({ title: v.title, kind: v.kind, when: ago(v.at, at.now), saved: !!v.saved, ...(v.fix ? { fix: v.fix } : {}), ...(v.where ? { where: v.where } : {}) })),
    notes: notes.slice(0, 10).map((n) => n.text),
  };
}

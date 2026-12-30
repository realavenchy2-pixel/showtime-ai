import { barSec } from './samples';
import { scenesOf } from './production';
import { videoRange } from './actions';
import type { CutSegment, Project, SavedEdit, Take } from './types';

// What the artist keeps besides the video itself: the raw takes, and clips made out of the shoot. Every one
// has a title of its own, and its file is named after it, so a camera roll full of edits stays readable.

/** Clips kept with one video. Past this the oldest goes. */
const KEEP = 18;
const LONGEST_TITLE = 60;

let counter = 0;

/** A title the way they typed it, on one line and no longer than a file name can take. */
export function cleanTitle(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, LONGEST_TITLE).trim();
}

/** What a song's called when nobody has said. */
export const UNTITLED = 'Untitled';
/** The title to put on something: nothing, when it doesn't have one. */
export const named = (title: string): string => (title.trim() === UNTITLED ? '' : title.trim());

/** What a camera, a recorder or an app calls a file. The title goes up big on the video, and none of these is one. */
const NOT_A_NAME = [
  /^(?:new recording|voice memo|untitled|screen ?recording|rpreplay)\b/i,
  /^(?:img|mov|vid|dsc[nf]?|pxl|mvi|gopr|trim|aud|ptt|rec|audio|video|voice|recording|clip|file|download|snaptik|ssstik|tiktok|whatsapp (?:video|audio|ptt))[\s.-]*\(?(?=[\da-f\s.()-]*\d)[\da-f][\da-f\s.()-]*(?:at [\d.\s]+(?:[ap]m)?)?$/i,
  /^[\da-f]{8}-[\da-f-]{20,}$/i,
  /^\d[\d\s.-]{6,}$/,
];

/** "Big_Keefing_V2 (Final Mix).mp3" is Big Keefing: which bounce it was isn't part of the title, and the title goes on the video. */
export function titleFromFile(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (NOT_A_NAME.some((is) => is.test(base))) return UNTITLED;
  const NOTES = [/[\s-]*[([](?:v\d+|final|master(?:ed)?|mix(?:down)?|rough|bounce|demo|prod\b|\d+\s?bpm)[^)\]]*[)\]]$/i, /[\s-]+v(?:er(?:sion)?)?\.?\s?\d+$/i, /[\s-]+(?:mastered|mixdown|final (?:mix|master|version)|rough mix|\d{2,3}\s?bpm)$/i];
  let title = base;
  for (let before = ''; before !== title; ) {
    before = title;
    for (const note of NOTES) title = title.replace(note, '').trim() || title;
  }
  return title || UNTITLED;
}

const EDIT_TITLE: Record<SavedEdit['kind'], string> = { reveal: 'Raw to finished', behind: 'How we shot it', again: 'Run it back', reel: 'Reel' };

/** Not one they already have: "Raw to finished", then "Raw to finished 2". */
function freshTitle(p: Project, title: string): string {
  const taken = new Set((p.edits ?? []).map((e) => e.title.toLowerCase()));
  if (!taken.has(title.toLowerCase())) return title;
  for (let n = 2; ; n++) if (!taken.has(`${title} ${n}`.toLowerCase())) return `${title} ${n}`;
}

export function keepEdit(p: Project, edit: Pick<SavedEdit, 'kind' | 'mediaId' | 'extension' | 'seconds' | 'post'> & { title?: string }, now = Date.now()): Project {
  counter += 1;
  const made: SavedEdit = { ...edit, id: `edit-${now.toString(36)}${counter.toString(36)}`, title: freshTitle(p, edit.title ?? EDIT_TITLE[edit.kind]), at: now };
  return { ...p, edits: [...(p.edits ?? []), made].slice(-KEEP) };
}

export function renameEdit(p: Project, id: string, title: string): Project {
  const name = cleanTitle(title);
  const edit = p.edits?.find((e) => e.id === id);
  if (!edit || !name || name === edit.title) return p;
  return { ...p, edits: p.edits!.map((e) => (e.id === id ? { ...e, title: name } : e)) };
}

export function dropEdit(p: Project, id: string): Project {
  if (!p.edits?.some((e) => e.id === id)) return p;
  return { ...p, edits: p.edits.filter((e) => e.id !== id) };
}

/** Names a version. Clearing it goes back to its number. */
export function renameVersion(p: Project, id: string, title: string): Project {
  const name = cleanTitle(title) || undefined;
  const version = p.versions?.find((v) => v.id === id);
  if (!version || version.title === name) return p;
  return { ...p, versions: p.versions!.map((v) => (v.id === id ? { ...v, title: name } : v)) };
}

/** Files that were kept before and aren't anymore. */
export function droppedEdits(before: Project | undefined, after: Project | undefined): string[] {
  const kept = new Set((after?.edits ?? []).map((e) => e.mediaId));
  return (before?.edits ?? []).map((e) => e.mediaId).filter((id) => !kept.has(id));
}

const slug = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

/** "keef-raw-to-finished.mp4": the song, then what it's called. */
export function editFileName(p: Pick<Project, 'title'>, title: string, extension: string): string {
  const song = slug(p.title);
  const name = slug(title);
  return `${[song, name.startsWith(song) && song ? name.slice(song.length).replace(/^-/, '') : name].filter(Boolean).join('-') || 'showtime'}.${extension}`;
}

/** "Scene 2, take 1, raw": what a take's own file is called until they call it something. */
export function rawTitle(p: Project, take: Take): string {
  if (take.scene === undefined) return `${take.label}, raw`;
  const n = p.takes.filter((t) => t.scene === take.scene).findIndex((t) => t.id === take.id) + 1;
  return `Scene ${take.scene + 1}, take ${n}, raw`;
}

// ---------- Raw to finished ----------

/** Raw before the flash, then the finished video after it, about. Both are whole bars. */
const RAW_SEC = 4;
const AFTER_SEC = 9;
/** Raw at the top of each scene, when every scene gets a flash. */
const RAW_EACH_SEC = 2.2;
const LONGEST_SEC = 45;
const SHORTEST_SCENE_SEC = 3;

export interface RevealPlan {
  /** The part of the song it covers. */
  start: number;
  end: number;
  /** Where it's straight from the camera. Each one ends in the flash. */
  raw: { start: number; end: number; takeId: string }[];
}

/** What's filmed and on screen at a moment of the cut. */
const onScreen = (p: Project, t: number): CutSegment | undefined => p.cut.segments.find((s) => !!s.takeId && t >= s.start - 0.01 && t < s.end - 0.01);

/** This take, if it was rolling the whole time. */
function rolling(p: Project, takeId: string | undefined, from: number, to: number): Take | undefined {
  const take = p.takes.find((t) => t.id === takeId);
  return take?.mediaId && take.start <= from + 0.05 && take.end >= to - 0.05 ? take : undefined;
}

/** How loud the song is between two moments. */
export function loudness(p: Project, from: number, to: number): number {
  const peaks = p.song?.peaks ?? [];
  if (!peaks.length) return 0;
  const per = p.song!.durationSec / peaks.length;
  const part = peaks.slice(Math.max(0, Math.floor(from / per)), Math.max(1, Math.ceil(to / per)));
  return part.length ? part.reduce((sum, x) => sum + x, 0) / part.length : 0;
}

const switchedAt = (p: Project, t: number) =>
  p.shots.some((s) => !!s.renderUrl && t >= s.start - 0.01 && t < s.end - 0.01) || !!p.handSwitches?.some((h) => h.takeId === onScreen(p, t)?.takeId && t >= h.start - 0.01 && t < h.end - 0.01);

/** How long it stays switched from a moment on, up to `end`. */
function switchedUntil(p: Project, from: number, end: number): number {
  let t = from;
  while (t < end && switchedAt(p, t + 0.1)) t += 0.25;
  return Math.min(t, end);
}

/** Once in the video, the flash lands on a downbeat: where the background changes, and the song hits. */
function oneReveal(p: Project): RevealPlan | undefined {
  const song = p.song!;
  const range = videoRange(p);
  const bar = barSec(song.bpm);
  let best: { plan: RevealPlan; score: number } | undefined;
  // Shorter goes are for short scenes: two bars of raw, then one, then two beats.
  for (const lead of [Math.max(1, Math.round(RAW_SEC / bar)) * bar, bar, bar / 2]) {
    for (let k = Math.ceil((range.start + lead - song.downbeatSec) / bar - 0.02); ; k++) {
      const flash = song.downbeatSec + k * bar;
      const end = Math.min(range.end, flash + Math.max(2, Math.round(AFTER_SEC / bar)) * bar);
      if (end - flash < Math.min(SHORTEST_SCENE_SEC, bar * 2) - 0.05 || flash >= range.end) break;
      const seg = onScreen(p, flash);
      // The same shot on both sides of it: they're mid-move, and the world around them changes.
      const take = seg && rolling(p, seg.takeId, flash - lead, Math.min(seg.end, flash + 0.5));
      if (!take) continue;
      const jump = loudness(p, flash, flash + bar) - loudness(p, flash - bar, flash);
      const till = switchedUntil(p, flash, end);
      // Only some of it's been switched by hand: it ends in the new place, before the old one comes back.
      const partly = !!p.handSwitches?.length && till < end - 0.3 && till - flash >= SHORTEST_SCENE_SEC;
      const last = partly ? flash + Math.floor((till - flash) / bar + 0.05) * bar : end;
      const score = (till > flash ? 2 + (2 * (till - flash)) / (end - flash) : 0) + loudness(p, flash, last) + 2 * Math.max(0, jump) + Math.min(1, (last - flash) / AFTER_SEC);
      if (!best || score > best.score + 1e-6) best = { score, plan: { start: flash - lead, end: last, raw: [{ start: flash - lead, end: flash, takeId: take.id }] } };
    }
    if (best) return best.plan;
  }
  return undefined;
}

/** Every scene opens raw and flashes into the finished one. Missing when that comes to one scene. */
function everyScene(p: Project): RevealPlan | undefined {
  const song = p.song!;
  const range = videoRange(p);
  const beat = barSec(song.bpm) / 4;
  const raw: RevealPlan['raw'] = [];
  let end = range.start;
  for (const scene of scenesOf(p)) {
    const from = Math.max(range.start, scene.section.start);
    const to = Math.min(range.end, scene.section.end);
    if (to - from < SHORTEST_SCENE_SEC) continue;
    if (to - range.start > LONGEST_SEC && raw.length > 1) break;
    const most = Math.min(RAW_EACH_SEC, (to - from) * 0.45);
    const lead = Math.max(1, Math.floor(most / beat + 0.02)) * beat;
    const take = rolling(p, onScreen(p, from + lead)?.takeId, from, from + lead);
    if (take) raw.push({ start: from, end: from + lead, takeId: take.id });
    end = to;
  }
  if (raw.length < 2) return undefined;
  return { start: raw[0].start, end: Math.min(end, raw[0].start + LONGEST_SEC), raw: raw.filter((r) => r.end < raw[0].start + LONGEST_SEC - 1) };
}

/**
 * Raw to finished, in time with the song: the take as the camera saw it, a flash, and the finished video of
 * that same moment. `one` does it once and `each` at the top of every scene. Nothing before there's a finished
 * video to flash into.
 */
export function revealPlans(p: Project): { one?: RevealPlan; each?: RevealPlan } {
  if (!p.song || !p.versions?.length || !p.cut.segments.length) return {};
  return { one: oneReveal(p), each: everyScene(p) };
}

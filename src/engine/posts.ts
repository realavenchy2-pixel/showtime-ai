import { videoRange } from './actions';
import { behindPlan, type BehindPlan } from './behind';
import { loudness, revealPlans, type RevealPlan } from './edits';
import { barSec } from './samples';
import type { Project, SavedEdit } from './types';
import { latestVersion } from './versions';

// What one shoot is good for besides the video: short clips to post, worked out from what's already on the
// device. Nothing here costs anything to make. The director picks the parts; posts.web.ts makes the files.

export type PostKind = SavedEdit['kind'];

interface PostBase {
  /** The same clip of the same version always has the same name, so it's known when it's made already. */
  id: string;
  title: string;
  /** What it is, in a line. */
  detail: string;
  seconds: number;
}

/** A take the director sent back, and the one that came after it. */
export interface AgainPlan extends RevealPlan {
  /** Which takes of that scene they were. */
  takes: [number, number];
  /** What the director said to do different. */
  note: string;
  /** What they said about the one that made it. */
  verdict?: string;
}

/** A part of a longer video that stands on its own. */
export interface ReelPlan {
  start: number;
  end: number;
  /** The first words sung in it. */
  words?: string;
}

export type Post = PostBase &
  ({ kind: 'reveal'; plan: RevealPlan } | { kind: 'again'; plan: AgainPlan } | { kind: 'behind'; plan: BehindPlan } | { kind: 'reel'; plan: ReelPlan });

// ---------- Reels ----------

const REEL_SEC = 15;
const MOST_REELS = 6;
/** Shorter than this, the video is the reel. */
const LONG_ENOUGH_SEC = 40;
/** Whole phrases, so a reel starts and ends where the music does. */
const PHRASES = [2, 4, 6, 8, 12, 16];

/** How many reels a video this long comes with. */
export function reelCount(seconds: number): number {
  return seconds < LONG_ENOUGH_SEC ? 0 : Math.max(2, Math.min(MOST_REELS, Math.floor(seconds / (REEL_SEC * 1.7))));
}

/**
 * The parts of a longer video that hit hardest, about fifteen seconds each, the best first. They start on a
 * downbeat, on somebody's face and close to where a line starts, and they never overlap.
 */
export function reelPlans(p: Project): ReelPlan[] {
  const song = p.song;
  if (!song || p.hook || p.anime || !p.cut.segments.length) return [];
  const range = videoRange(p);
  const most = reelCount(range.end - range.start);
  if (!most) return [];
  const bar = barSec(song.bpm);
  const length = PHRASES.reduce((best, n) => (Math.abs(n * bar - REEL_SEC) < Math.abs(best * bar - REEL_SEC) ? n : best)) * bar;
  const lines = song.lyrics.filter((l) => l.words.length).map((l) => ({ at: l.words[0].t, text: l.words.map((w) => w.text).join(' ') }));
  const found: (ReelPlan & { score: number })[] = [];
  for (let k = Math.ceil((range.start - song.downbeatSec) / bar - 0.02); ; k++) {
    const start = song.downbeatSec + k * bar;
    const end = start + length;
    if (end > range.end + 0.05) break;
    const line = lines.find((l) => l.at > start - 0.35 && l.at < start + bar * 0.6);
    const performing = p.cut.segments.some((s) => !!s.takeId && start >= s.start - 0.01 && start < s.end - 0.01) && !p.broll.ideas.some((i) => i.keep && i.at !== undefined && start >= i.at - 0.01 && start < i.at + i.durationSec - 0.01);
    const jump = Math.max(0, loudness(p, start, start + bar) - loudness(p, start - bar, start));
    found.push({ start: Math.max(range.start, start), end: Math.min(range.end, end), words: (line ?? lines.find((l) => l.at >= start && l.at < end))?.text, score: loudness(p, start, end) + jump + (line ? 0.15 : 0) + (performing ? 0.25 : 0) });
  }
  const picked: ReelPlan[] = [];
  for (const { score: _score, ...x } of found.sort((a, b) => b.score - a.score || a.start - b.start)) {
    if (picked.length === most) break;
    if (picked.every((y) => x.end <= y.start + 0.05 || x.start >= y.end - 0.05)) picked.push(x);
  }
  return picked;
}

// ---------- Run it back ----------

const BEFORE_SEC = 4.5;
const AFTER_SEC = 8;

/**
 * The director sending a take back, and the one they kept after it: the note on the screen while the old one
 * plays, a flash on the downbeat, and the new one finished. None unless a take really got sent back.
 */
export function againPlan(p: Project): AgainPlan | undefined {
  const song = p.song;
  if (!song || !p.versions?.length) return undefined;
  const range = videoRange(p);
  const bar = barSec(song.bpm);
  const lead = Math.max(1, Math.round(BEFORE_SEC / bar)) * bar;
  for (const kept of p.takes) {
    if (!kept.mediaId || !p.cut.segments.some((s) => s.takeId === kept.id)) continue;
    const same = p.takes.filter((t) => t.scene === kept.scene);
    const n = same.indexOf(kept);
    const back = same.slice(0, n).reverse().find((t) => t.mediaId && t.review?.verdict === 'again' && t.review.note);
    if (!back) continue;
    for (let k = Math.ceil((Math.max(range.start, back.start) + lead - song.downbeatSec) / bar - 0.02); ; k++) {
      const flash = song.downbeatSec + k * bar;
      const end = Math.min(range.end, kept.end, flash + Math.max(2, Math.round(AFTER_SEC / bar)) * bar);
      if (flash >= range.end || end - flash < Math.min(3, bar * 2) - 0.05) break;
      const shown = p.cut.segments.some((s) => s.takeId === kept.id && flash >= s.start - 0.01 && flash < s.end - 0.5);
      if (!shown || back.start > flash - lead + 0.05 || back.end < flash - 0.05) continue;
      return { start: flash - lead, end, raw: [{ start: flash - lead, end: flash, takeId: back.id }], takes: [same.indexOf(back) + 1, n + 1], note: back.review!.note, ...(kept.review?.note ? { verdict: kept.review.note } : {}) };
    }
  }
  return undefined;
}

// ---------- All of them ----------

const mark = (kind: PostKind, version: number, at: number) => `${kind}:v${version}:${Math.round(at * 10)}`;

/** Every clip this shoot can be right now, the ones that show how it's made first. None before there's a finished video. */
export function postsFor(p: Project, director?: string): Post[] {
  const version = latestVersion(p);
  if (!version || !p.song || p.anime) return [];
  const long = (x: { start: number; end: number }) => Math.round(x.end - x.start);
  const out: Post[] = [];
  const reveal = revealPlans(p).one;
  if (reveal) out.push({ id: mark('reveal', version.n, reveal.start), kind: 'reveal', plan: reveal, title: 'Raw to finished', detail: 'You off the phone, a flash, then the video', seconds: long(reveal) });
  const again = againPlan(p);
  if (again) out.push({ id: mark('again', version.n, again.start), kind: 'again', plan: again, title: 'Run it back', detail: `${director ?? 'Your director'} sends take ${again.takes[0]} back, and you nail take ${again.takes[1]}`, seconds: long(again) });
  const behind = behindPlan(p);
  if (behind) out.push({ id: mark('behind', version.n, behind.start), kind: 'behind', plan: behind, title: 'How we shot it', detail: `${behind.call.name} calls the take, then the shot`, seconds: Math.round(behind.call.seconds) + long(behind) });
  reelPlans(p).forEach((plan, i) => out.push({ id: mark('reel', version.n, plan.start), kind: 'reel', plan, title: `Reel ${i + 1}`, detail: plan.words ? `"${plan.words.slice(0, 48)}${plan.words.length > 48 ? '...' : ''}"` : 'A part that hits', seconds: long(plan) }));
  return out;
}

/** The file for this one, if it's been made. */
export const madeFor = (p: Project, post: Post): SavedEdit | undefined => p.edits?.find((e) => e.post === post.id);

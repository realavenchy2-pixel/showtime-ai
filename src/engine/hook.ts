import { addDirectorMessage, brollToMake, buildCut, liveStage, pickPart, pitchPlan, revisit, setFormat, setLook, setLookPlace, setLookPrompt, videoRange } from './actions';
import { bitCall, bitCount, bitsOf, keepBit, nextBitLine } from './bits';
import { arrangeBroll } from './broll';
import { formatTime } from './director';
import { cleanTitle } from './edits';
import { presetOf, shotCallFor } from './formats';
import { LIGHT_MARK, type Light } from './light';
import { lockScene, makeGuides, scenesOf, setBackgrounds } from './production';
import { quickPart } from './quickstart';
import { barSec } from './samples';
import type { Project, ShotCall, Song } from './types';
import { latestVersion, recipeOf } from './versions';
import { behindThem, putBehind, type Behind } from './whiteRoom';
import { goneOver, rewrite } from './words';

// A hook: the part of the song that hits, one take, right where they are, and it's a finished video. It's
// the fastest way in, so nothing is asked and nothing is waited on. The plan is made here on the spot, the
// camera opens, and keeping the take cuts it, grades it and has it ready to save. It's a normal video
// underneath: cutaways, another angle, a new edit or the whole song are all a touch-up away.

/** How long a hook can run, in seconds. The first is what it starts on. */
export const HOOK_SECONDS = [15, 30] as const;

/** Close enough to see their face and wide enough to see their hands: it works in any room, with the phone on anything. */
const SHOT: ShotCall = { framing: 'medium', angle: 'level', by: 'director', why: 'Waist up, so your face and your hands are both in it.' };
const PLACE = 'Right where you are, facing the best light in the room. The camera stays with the performer.';

/** Fifteen seconds or thirty: whichever this stretch was meant to be, give or take the bars it's made of. */
const hookLength = (range: { start: number; end: number }) => (range.end - range.start <= 22 ? HOOK_SECONDS[0] : HOOK_SECONDS[1]);

/** The one thing the director wanted better: about the take that made it, or the last one anybody looked at. */
export function lastFix(p: Project | undefined): string | undefined {
  const seen = (p?.takes ?? []).filter((t) => t.review?.fix);
  return (seen.find((t) => p!.cut.segments.some((s) => s.takeId === t.id)) ?? seen[seen.length - 1])?.review?.fix;
}

/**
 * Plans the whole thing: this part of the song, in one take, where they are. Ready to roll. `last` is the hook they
 * shot before it: the camera stays the one they had, and the director opens on what to do better, not on hello.
 */
export function setUpHook(p: Project, opts: { from?: number; seconds?: number; last?: Project; preset?: string } = {}): Project {
  if (!p.song?.analyzed || p.planApproved || p.job || p.anime) return p;
  let next = setBackgrounds(p, 'real');
  next = setFormat(next, { mode: 'snippet', preset: opts.preset });
  next = pickPart(next, 'snippet', quickPart(p.song, opts.from, opts.seconds ?? HOOK_SECONDS[0]));
  next = pitchPlan(next);
  for (const s of next.song!.sections) next = setLookPlace(setLookPrompt(setLook(next, s.id, 'custom'), s.id, PLACE), s.id, { spot: 'Where you are' });
  const [scene] = scenesOf(next);
  if (!scene) return p;
  next = {
    ...next,
    shotCalls: { [scene.section.id]: shotCallFor(next) ?? SHOT },
    // Cutaways take minutes to make, so they're there to add after, never in the way of the first one.
    broll: { ...next.broll, ideas: next.broll.ideas.map((i) => ({ ...i, keep: false })) },
    // Most people scroll with the sound off: the words go on screen.
    // And the room goes dark behind them: it's the same bedroom, and it doesn't look like one.
    fx: { ...putBehind(next.fx, presetOf(next)?.behind ?? 'light'), angles: true, effects: { ...next.fx.effects, kineticLyrics: true } },
  };
  next = makeGuides(arrangeBroll({ ...next, planApproved: true, hook: true, boardSeen: true, quickStart: 'real' }));
  // It opens on a blink of the raw take, so the first thing anybody scrolling sees is it changing.
  next = { ...next, exportState: { ...next.exportState, rawFirst: true } };
  if (opts.last) {
    const fix = lastFix(opts.last);
    next = { ...next, lastTime: fix ? { fix } : {}, ...(opts.last.cameraLook ? { cameraLook: opts.last.cameraLook } : {}) };
  }
  // Shot in bits, what's said first is the first bit.
  const bit = bitCall(next);
  if (bit) return addDirectorMessage({ ...next, lastTime: undefined }, `${bitsOf(next).length} quick shots, same part of the song every time, and the phone never moves. ${bit}`, { stage: 'shoot' });
  return addDirectorMessage(next, next.lastTime ? sameSpot(next) : 'One take, right where you are. Get your face in the light, do your thing, and I cut it.', { stage: 'shoot' });
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
/** For somebody who's done this: the spot, and the one thing from last time. */
const sameSpot = (p: Project) => `Same spot as last time. ${p.lastTime?.fix ? sentence(p.lastTime.fix) : 'One take, all the way through.'}`;

/**
 * What the director says before the first take, on the screen: the part they picked and one mark to hit, or the one
 * thing from last time. One line, and then it's quiet. `light` is what the camera sees right now, when it's on.
 */
export function hookCall(p: Project, light?: Light): string {
  const { start, end } = videoRange(p);
  const bit = bitCall(p);
  if (bit) return light && light !== 'good' ? `${LIGHT_MARK[light][0].toUpperCase()}${LIGHT_MARK[light].slice(1)}` : bit;
  // Light that would ruin the take comes before anything from the last one.
  if (p.lastTime && (!light || light === 'good')) return sameSpot(p);
  return `${formatTime(start)} to ${formatTime(end)} is the part: ${LIGHT_MARK[light ?? 'good']}`;
}

/** How long the raw take is up before the flash, about, and the least of it anybody can see. */
const BLINK_SEC = 0.36;
const SHORTEST_BLINK_SEC = 0.24;

/** Where a hook flashes from the raw take into the finished picture: a few frames in, on the beat or halfway to it. */
export function openingFlash(song: Song, start: number): number {
  const half = 30 / song.bpm;
  const at = (t: number) => (t - song.downbeatSec) / half;
  const k = Math.max(Math.ceil(at(start + SHORTEST_BLINK_SEC) - 1e-6), Math.round(at(start + BLINK_SEC)));
  return song.downbeatSec + k * half;
}

/**
 * They kept the take, so it's a finished video: cut on the beat, graded, words on it, ready to save. All of
 * it happens on this device, so there's nothing to wait for. `takeId`: the one they were watching when they said
 * so. Without it, it's the one the director liked.
 */
export function wrapHook(p: Project, takeId?: string): Project {
  if (!p.hook || p.shootLocked || p.job || !p.takes.length) return p;
  const mine = bitsOf(p).length ? (takeId ? keepBit(p, takeId) : p) : p.takes.some((t) => t.id === takeId) ? { ...p, takes: p.takes.map((t) => (!!t.kept === (t.id === takeId) ? t : { ...t, kept: t.id === takeId || undefined })) } : p;
  const shot: Project = { ...lockScene(mine, 0), shootLocked: true, retakeOrder: undefined };
  // Shot again after cutaways were made: they stay in.
  const made = shot.broll.ideas.some((i) => i.keep && i.status === 'clip');
  const cut = arrangeBroll({ ...shot, cut: { ...shot.cut, segments: buildCut(shot), locked: true } });
  // They asked for b-roll: the raw take is in, and that's what's next. It's a post once it's on there.
  if (liveStage(cut, 'broll') && brollToMake(cut) && cut.broll.ideas.some((i) => i.mine && i.keep && i.status === 'idea')) {
    const n = brollToMake(cut);
    return addDirectorMessage(
      { ...cut, thenPost: true, broll: { ...cut.broll, approved: false }, skipped: [...new Set([...shot.skipped.filter((s) => s !== 'broll'), 'switch' as const])], final: { builds: 0, locked: false } },
      `That's the one. Your raw take's in, and ${n === 1 ? "your b-roll's" : `${n} b-roll shots are`} next. Give it a few minutes and it's cut in on the beat.`,
      { stage: 'broll' },
    );
  }
  const next: Project = {
    ...cut,
    broll: { approved: made, ideas: cut.broll.ideas.map((i) => (i.keep && i.status === 'clip' ? { ...i, status: 'approved' as const } : i)) },
    skipped: [...new Set([...shot.skipped, 'switch' as const, ...(made ? [] : ['broll' as const])])],
    final: { builds: Math.max(1, shot.final.builds), locked: true },
    exportState: { ...shot.exportState, formats: shot.exportState.formats.length ? shot.exportState.formats : shot.formats },
  };
  return addDirectorMessage(next, "That's the one. Cut on the beat, graded and ready.", { stage: 'export' });
}

/** Where a hook that's been kept goes: its b-roll when that's on the way, or the finished post. */
export const keptPage = (p: Project | undefined): 'broll' | 'export' => (p?.hook && !p.final.locked && !p.broll.approved && !p.skipped.includes('broll') ? 'broll' : 'export');

/**
 * They kept a take. With another bit to shoot, that's what's up now; otherwise it's a finished video. `enough`: they've
 * got what they need, and what's in gets cut.
 */
export function keepOnHook(p: Project, takeId?: string, enough = false): Project {
  const kept = keepBit(p, takeId);
  const count = bitCount(kept);
  if (enough || !count || count.done === count.of) return wrapHook(kept, takeId);
  return kept === p ? p : addDirectorMessage(kept, nextBitLine(kept), { stage: 'shoot' });
}

/** The loudest part of a song this long that none of these cover yet, right on a downbeat. None when it's all been shot. */
export function nextPart(song: Song, shot: { start: number; end: number }[], seconds: number): { start: number; end: number } | undefined {
  const bar = barSec(song.bpm);
  const peaks = song.peaks ?? [];
  const per = song.durationSec / Math.max(1, peaks.length);
  let best: { start: number; end: number; loud: number } | undefined;
  for (let at = song.downbeatSec; at < song.durationSec - seconds * 0.8; at += bar) {
    const part = quickPart(song, at, seconds);
    if (shot.some((x) => part.start < x.end - bar && part.end > x.start + bar)) continue;
    const under = peaks.slice(Math.floor(part.start / per), Math.max(1, Math.ceil(part.end / per)));
    const loud = under.length ? under.reduce((sum, x) => sum + x, 0) / under.length : 0;
    if (!best || loud > best.loud + 1e-6) best = { ...part, loud };
  }
  return best && { start: best.start, end: best.end };
}

/** Another hook of the same song that looks like it came from the same shoot: the camera, the effects, how it opens and signs off, and who's filming carry over. */
export function setUpNext(p: Project, last: Project, from: number): Project {
  const next = setUpHook(p, { from, seconds: hookLength(last.range ?? { start: 0, end: 15 }), last, preset: last.format?.preset });
  if (next === p) return p;
  const { rawFirst, noCredit } = last.exportState;
  return { ...next, cameraLook: last.cameraLook, fx: { ...last.fx, angles: true }, exportState: { ...next.exportState, rawFirst, noCredit }, ...(last.crew ? { crew: last.crew } : {}) };
}

/** The next part of a song somebody's working through. */
export interface NextUp {
  /** The hook before it. What it looks like comes from this one. */
  last: Project;
  start: number;
  end: number;
  /** It's set up already, and nobody's shot it yet. */
  id?: string;
}

/**
 * What's next for somebody who just put a hook on their phone: the part of that song that hits hardest of what's
 * left. It stays next until it's shot, however long they've been gone. `projects` are newest first. Nothing while a
 * video's still waiting to be saved, or when the newest thing they made is something else.
 */
export function nextUp(projects: Project[]): NextUp | undefined {
  const own = projects.filter((p) => !p.isSample);
  const [newest] = own;
  if (!newest?.hook || !newest.song || newest.job) return undefined;
  const same = own.filter((p) => p.song?.audioId === newest.song!.audioId);
  if (!newest.takes.length) {
    const last = same.find((p) => p.hook && p.exportState.saved);
    return last && { last, ...videoRange(newest), id: newest.id };
  }
  if (!newest.exportState.saved || !newest.exportState.done) return undefined;
  const part = nextPart(newest.song, same.filter((p) => p.takes.length).map(videoRange), hookLength(videoRange(newest)));
  return part && { last: newest, ...part };
}

/**
 * What's written on a hook, fixed by the artist: the words, a line each, and the title that signs it off. One that's
 * finished opens up again. Nobody's put that version on their phone yet, so the one with the right words takes its
 * place: there's only ever one video here until it's saved.
 */
export function fixHook(p: Project, fix: { lines?: string[]; title?: string }): Project {
  if (!p.hook || !p.song) return p;
  const title = cleanTitle(fix.title ?? '') || p.title;
  const words = fix.lines && rewrite(p.song, videoRange(p), fix.lines);
  // They've been over them: a line they left alone says what they say.
  const song = words ?? (fix.lines ? goneOver(p.song, videoRange(p)) : p.song);
  if (!words && title === p.title) return song === p.song ? p : { ...p, song };
  if (p.job) return p;
  // The title is the song's, so the next part of it goes by the same one.
  return reopenHook({ ...p, title, song: { ...song, title: title === p.title ? p.song.title : title }, ...(words ? { partRead: undefined } : {}) });
}

/** What's on the screen isn't what was rendered anymore: it gets rendered again. */
export function reopenHook(p: Project): Project {
  if (!p.hook || p.job || !p.exportState.done) return p;
  const last = latestVersion(p);
  if (last && last.n !== p.exportState.saved) return { ...p, versions: p.versions!.slice(0, -1), lastJob: undefined, exportState: { ...p.exportState, done: false, files: undefined } };
  return { ...revisit(p, 'export', { quiet: true }), lastJob: undefined };
}

/** What's behind them, on a hook that's finished: the light, the white room, or their own. The one that's made is made again that way. */
export function hookBehind(p: Project, what: Behind | undefined): Project {
  if (!p.hook || p.job || behindThem(p.fx) === what) return p;
  return reopenHook({ ...p, fx: putBehind(p.fx, what) });
}

/** Whether the words came in, or were fixed, after the newest version was made. */
export function behindOnWords(p: Project): boolean {
  const last = latestVersion(p);
  return !!p.hook && !!last?.recipe.words && last.recipe.words !== recipeOf(p).words;
}

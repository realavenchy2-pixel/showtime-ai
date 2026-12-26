import { addDirectorMessage, buildCut, pickPart, pitchPlan, setFormat, setLook, setLookPlace, setLookPrompt } from './actions';
import { arrangeBroll } from './broll';
import { lockScene, makeGuides, scenesOf, setBackgrounds } from './production';
import { quickPart } from './quickstart';
import { barSec } from './samples';
import type { Project, ShotCall, Song } from './types';

// A hook: the part of the song that hits, one take, right where they are, and it's a finished video. It's
// the fastest way in, so nothing is asked and nothing is waited on. The plan is made here on the spot, the
// camera opens, and keeping the take cuts it, grades it and has it ready to save. It's a normal video
// underneath: cutaways, another angle, a new edit or the whole song are all a touch-up away.

/** How long a hook can run, in seconds. The first is what it starts on. */
export const HOOK_SECONDS = [15, 30] as const;

/** Close enough to see their face and wide enough to see their hands: it works in any room, with the phone on anything. */
const SHOT: ShotCall = { framing: 'medium', angle: 'level', by: 'director', why: 'Waist up, so your face and your hands are both in it.' };
const PLACE = 'Right where you are, facing the best light in the room. The camera stays with the performer.';

/** Plans the whole thing: this part of the song, in one take, where they are. Ready to roll. */
export function setUpHook(p: Project, opts: { from?: number; seconds?: number } = {}): Project {
  if (!p.song?.analyzed || p.planApproved || p.job || p.anime) return p;
  let next = setBackgrounds(p, 'real');
  next = setFormat(next, { mode: 'snippet' });
  next = pickPart(next, 'snippet', quickPart(p.song, opts.from, opts.seconds ?? HOOK_SECONDS[0]));
  next = pitchPlan(next);
  for (const s of next.song!.sections) next = setLookPlace(setLookPrompt(setLook(next, s.id, 'custom'), s.id, PLACE), s.id, { spot: 'Where you are' });
  const [scene] = scenesOf(next);
  if (!scene) return p;
  next = {
    ...next,
    shotCalls: { [scene.section.id]: SHOT },
    // Cutaways take minutes to make, so they're there to add after, never in the way of the first one.
    broll: { ...next.broll, ideas: next.broll.ideas.map((i) => ({ ...i, keep: false })) },
    // Most people scroll with the sound off: the words go on screen.
    fx: { ...next.fx, angles: true, effects: { ...next.fx.effects, kineticLyrics: true } },
  };
  next = makeGuides(arrangeBroll({ ...next, planApproved: true, hook: true, boardSeen: true, quickStart: 'real' }));
  return addDirectorMessage(next, "One take, right where you are. Get your face in the light, do your thing, and I cut it.", { stage: 'shoot' });
}

/**
 * They kept the take, so it's a finished video: cut on the beat, graded, words on it, ready to save. All of
 * it happens on this device, so there's nothing to wait for.
 */
export function wrapHook(p: Project): Project {
  if (!p.hook || p.shootLocked || p.job || !p.takes.length) return p;
  const shot: Project = { ...lockScene(p, 0), shootLocked: true, retakeOrder: undefined };
  // Shot again after cutaways were made: they stay in.
  const made = shot.broll.ideas.some((i) => i.keep && i.status === 'clip');
  const cut = arrangeBroll({ ...shot, cut: { ...shot.cut, segments: buildCut(shot), locked: true } });
  const next: Project = {
    ...cut,
    broll: { approved: made, ideas: cut.broll.ideas.map((i) => (i.keep && i.status === 'clip' ? { ...i, status: 'approved' as const } : i)) },
    skipped: [...new Set([...shot.skipped, 'switch' as const, ...(made ? [] : ['broll' as const])])],
    final: { builds: Math.max(1, shot.final.builds), locked: true },
    exportState: { ...shot.exportState, formats: shot.exportState.formats.length ? shot.exportState.formats : shot.formats },
  };
  return addDirectorMessage(next, "That's the one. Cut on the beat, graded and ready.", { stage: 'export' });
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

/** Another hook of the same song that looks like it came from the same shoot: the camera, the effects and who's filming carry over. */
export function setUpNext(p: Project, last: Project, from: number): Project {
  const range = last.range ?? { start: 0, end: 15 };
  const next = setUpHook(p, { from, seconds: range.end - range.start <= 22 ? HOOK_SECONDS[0] : HOOK_SECONDS[1] });
  return next === p ? p : { ...next, cameraLook: last.cameraLook, fx: { ...last.fx, angles: true }, ...(last.crew ? { crew: last.crew } : {}) };
}

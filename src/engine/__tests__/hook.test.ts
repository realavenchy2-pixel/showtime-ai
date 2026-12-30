import { describe, expect, it } from 'vitest';

import { addTake, connectLive, createProject, finishJob, markSaved, setTakeReview } from '../actions';
import { runAgent, settleAuto } from '../agent';
import { anglesOver, cutsAngles, faceIn, faceOver, setAngles, setFaces } from '../angles';
import { nextActions } from '../director';
import { buildComposition } from '../../media/composition';
import { behindOnWords, fixHook, HOOK_SECONDS, hookCall, nextUp, openingFlash, reopenHook, setUpHook, setUpNext, wrapHook } from '../hook';
import { nextOnSet, onSet, quietLimits } from '../onSet';
import { scenesOf } from '../production';
import { songFromImport, withScenes } from '../samples';
import { currentStage } from '../stages';
import { summarize } from '../summary';
import { makeFullSong, reshootScene, touchUpBroll } from '../touchup';
import type { LiveCaps, Project } from '../types';
import { setPartWords } from '../words';

const song = (bpm = 120, durationSec = 170) => {
  const peaks = Array.from({ length: 170 }, (_, i) => (i >= 60 && i < 90 ? 1 : 0.4));
  return withScenes(songFromImport({ audioId: 'a1', title: 'Broke', durationSec, bpm, downbeatSec: 0.5, peaks, sections: [] }, true));
};
const fresh = (bpm?: number) => createProject({ song: song(bpm), formats: ['9:16'], path: 'ai' });
const hook = (opts?: Parameters<typeof setUpHook>[1], bpm?: number) => setUpHook(fresh(bpm), opts);

function shoot(p: Project, over: { start?: number; end?: number } = {}): Project {
  const range = p.range ?? { start: 0, end: p.song!.durationSec };
  const start = over.start ?? range.start;
  const end = over.end ?? range.end + 0.6;
  return addTake(p, { source: 'record', fromSec: start, durationSec: end - start, mediaOffsetSec: 0.3, fps: 24, width: 1080, height: 1920, mediaId: `take-${p.takes.length + 1}`, scene: 0 });
}

describe('shoot my hook', () => {
  it('joins the live studio when they sign in to save it, once', () => {
    const caps = { switch: false, switchSoon: 'early January', resolutions: [720], maxFrames: 240, maxRefs: 1, model: 'switchx', broll: [], references: false, director: true, songRead: true } as unknown as LiveCaps;
    const kept = wrapHook(shoot(hook()));
    expect(kept.pipeline).toBe('demo');
    const joined = connectLive(kept, caps);
    expect(joined.pipeline).toBe('live');
    expect(joined.shots).toEqual(kept.shots);
    expect(joined.shootLocked).toBe(true);
  });

  it('is planned on the spot: the part that hits, one scene, where they are, ready to roll', () => {
    const p = hook();
    expect(p.planApproved).toBe(true);
    expect(p.backgrounds).toBe('real');
    expect(p.range!.end - p.range!.start).toBeCloseTo(16, 1);
    // The loud part of the song, from right on a downbeat.
    expect(((p.range!.start - 0.5) / 2) % 1).toBeCloseTo(0, 6);
    expect(p.range!.start).toBeGreaterThan(55);
    expect(p.range!.start).toBeLessThan(75);
    expect(scenesOf(p)).toHaveLength(1);
    expect(p.guides).toHaveLength(1);
    expect(p.guides![0]).toMatchObject({ framing: 'medium', angle: 'level', upright: true });
    expect(currentStage(p)?.id).toBe('shoot');
    // No storyboard, no spot to agree on first.
    expect(onSet(p)).toMatchObject({ step: 'roll', scene: 0, of: 1, title: 'Where you are' });
    expect(nextActions(p).primary).toEqual({ label: 'Shoot my hook', open: 'record' });
    expect(summarize(p)).toMatchObject({ hook: true, onSet: { step: 'roll' } });
  });

  it('starts where they said, for as long as they said', () => {
    const p = hook({ from: 20, seconds: HOOK_SECONDS[1] });
    expect(p.range).toEqual({ start: 20.5, end: 50.5 });
    expect(scenesOf(p)).toHaveLength(1);
  });

  it("isn't for a plan that's locked, or a song nobody's listened to", () => {
    const p = hook();
    expect(setUpHook(p)).toBe(p);
    const raw = createProject({ song: { ...song(), analyzed: false }, formats: ['9:16'] });
    expect(setUpHook(raw)).toBe(raw);
  });

  it('keeping the take is the whole video: cut, graded, nothing to wait for', () => {
    const shot = shoot(hook());
    expect(onSet(shot)?.step).toBe('check');
    expect(nextActions(shot)).toMatchObject({ primary: { run: 'keepHook' }, secondary: { open: 'record' } });
    const kept = nextOnSet(shot);
    expect(kept.shootLocked).toBe(true);
    expect(kept.job).toBeUndefined();
    expect(currentStage(kept)?.id).toBe('export');
    expect(kept.cut.segments.every((s) => s.takeId === shot.takes[0].id)).toBe(true);
    expect(kept.cut.segments[0].start).toBeCloseTo(kept.range!.start, 2);
    expect(kept.fx.effects.kineticLyrics).toBe(true);
    // The director has nothing left to do by itself.
    expect(runAgent(kept)).toBe(kept);
    expect(nextActions(kept).primary).toEqual({ label: 'Export the video', open: 'export' });
  });

  it("there's nothing to keep without a take, and it's only kept once", () => {
    const p = hook();
    expect(wrapHook(p)).toBe(p);
    const kept = wrapHook(shoot(p));
    expect(wrapHook(kept)).toBe(kept);
  });

  it('run back twice, the one the director liked is the one in the video', () => {
    let p = shoot(shoot(hook()));
    p = setTakeReview(p, p.takes[0].id, { verdict: 'keep', note: 'That look at the end.' });
    p = setTakeReview(p, p.takes[1].id, { verdict: 'again', note: 'You looked away.' });
    expect(new Set(wrapHook(p).cut.segments.map((s) => s.takeId))).toEqual(new Set([p.takes[0].id]));
  });

  it('everything else is a touch-up away', () => {
    const done = (p: Project): Project => {
      const running: Project = { ...p, job: { id: 'j', stage: 'export', label: '', progress: 0, elapsedMs: 0, durationMs: 1, external: true } };
      return finishJob(running);
    };
    const v1 = done(wrapHook(shoot(hook())));
    expect(v1.versions).toHaveLength(1);
    // Shot again: the same take-it-or-run-it-back, then a new version.
    const again = shoot(reshootScene(v1, 0));
    expect(onSet(again)?.step).toBe('check');
    expect(currentStage(wrapHook(again))?.id).toBe('export');
    // Cutaways get their page, with the director's ideas on it and none of them picked.
    const broll = touchUpBroll(v1);
    expect(broll.broll.ideas.length).toBeGreaterThan(0);
    expect(broll.broll.ideas.every((i) => !i.keep)).toBe(true);
    // The whole song is a video in scenes, with the hook's take still in it.
    const full = makeFullSong(v1);
    expect(full.hook).toBeUndefined();
    expect(scenesOf(full).length).toBeGreaterThan(3);
    expect(full.takes[0].scene).toBe(scenesOf(full).findIndex((s) => s.section.start === v1.range!.start));
  });

  it("cutaways made for it stay when it's shot again", () => {
    let p = shoot(hook());
    p = wrapHook(p);
    p = touchUpBroll(p);
    const [idea] = p.broll.ideas;
    p = { ...p, broll: { approved: false, ideas: p.broll.ideas.map((i) => (i.id === idea.id ? { ...i, keep: true, status: 'clip' as const, mediaId: 'b1' } : i)) } };
    const again = wrapHook(shoot({ ...reshootScene({ ...p, final: { builds: 1, locked: true } }, 0) }));
    expect(again.broll.approved).toBe(true);
    expect(again.broll.ideas.find((i) => i.id === idea.id)).toMatchObject({ keep: true, status: 'approved' });
  });

  it("a video that isn't one is shot the way it always was", () => {
    const p = settleAuto(fresh());
    expect(p.hook).toBeUndefined();
    expect(p.planApproved).toBe(false);
  });
});

describe('angles on one take', () => {
  it('cuts on the downbeats, opens and closes on the whole frame, and misses nothing', () => {
    const s = song(120);
    const cuts = anglesOver(s, 60.5, 76.5);
    expect(cuts[0]).toEqual({ start: 60.5, end: 64.5 });
    expect(cuts[cuts.length - 1].crop).toBeUndefined();
    expect(cuts[cuts.length - 1].end).toBe(76.5);
    cuts.slice(1).forEach((c, i) => {
      expect(c.start).toBe(cuts[i].end);
      expect((c.start - s.downbeatSec) % 2).toBeCloseTo(0, 6);
      // Two angles in a row are never the same one.
      expect(c.crop?.zoom).not.toBe(cuts[i].crop?.zoom);
    });
    expect(cuts.some((c) => (c.crop?.zoom ?? 1) > 1.4)).toBe(true);
  });

  it('never flickers, at any tempo and from any moment', () => {
    for (const bpm of [62, 78, 96, 120, 143, 168, 190]) {
      for (const start of [10, 10.4, 11.13, 12.9]) {
        for (const length of [4, 7.5, 15, 16.2, 30, 41]) {
          const cuts = anglesOver(song(bpm), start, start + length);
          expect(cuts[0].start).toBe(start);
          expect(cuts[cuts.length - 1].end).toBeCloseTo(start + length, 6);
          for (const c of cuts) expect(c.end - c.start).toBeGreaterThan(cuts.length > 1 ? 1 : 0);
        }
      }
    }
  });

  it('leaves a short stretch alone, and centers on their face when the director saw where it is', () => {
    expect(anglesOver(song(), 60, 63)).toEqual([{ start: 60, end: 63 }]);
    const tight = anglesOver(song(), 60.5, 76.5, () => ({ x: 0.3, y: 0.2 })).find((c) => c.crop);
    expect(tight!.crop).toMatchObject({ x: 0.3, y: 0.2 });
  });

  it('follows them: every close-up is on where their face is right then', () => {
    // Left at first, and over to the right by the end. A second and a half of it with a hand in front.
    const faces = Array.from({ length: 17 }, (_, i) => ({ t: i, x: 0.25 + i * 0.03, y: 0.3 })).filter((f) => f.t < 8 || f.t > 9);
    const at = (from: number, to: number) => faceIn({ faces }, from, to);
    expect(at(0, 2).x).toBeCloseTo(0.28, 2);
    expect(at(14, 16).x).toBeCloseTo(0.7, 2);
    // A little over the middle, so their hands are in it too.
    expect(at(0, 2).y).toBeCloseTo(0.36, 2);
    // Nobody seen in it: the moments next to it say.
    expect(at(8.2, 8.8).x).toBeGreaterThan(0.45);
    expect(at(8.2, 8.8).x).toBeLessThan(0.56);
    // Swaying: both ends of it stay in the picture.
    const sway = [0.2, 0.2, 0.2, 0.2, 0.6].map((x, t) => ({ t, x, y: 0.3 }));
    expect(faceIn({ faces: sway }, 0, 4).x).toBeCloseTo(0.3, 2);
    // Nobody looked: where the director saw them, or the middle.
    expect(faceIn({ review: { verdict: 'keep', note: '', at: 0, face: { x: 0.7, y: 0.2 } } }, 0, 2)).toEqual({ x: 0.7, y: 0.2 });
    expect(faceIn({ faces: [] }, 0, 2)).toEqual({ x: 0.5, y: 0.34 });
    expect(faceOver({ faces: [] })).toBeUndefined();

    const p = shoot(hook());
    const [take] = p.takes;
    const seen = setFaces(p, take.id, Array.from({ length: 20 }, (_, i) => ({ t: take.mediaOffsetSec + i, x: i < 8 ? 0.3 : 0.7, y: 0.3 })));
    const crops = buildComposition(wrapHook(seen))!.segments.filter((s) => s.crop && s.crop.zoom > 1);
    expect(crops.length).toBeGreaterThan(1);
    for (const s of crops) if (s.source!.mediaAt - take.mediaOffsetSec + (s.end - s.start) < 7) expect(s.crop!.x).toBeCloseTo(0.3, 2);
    for (const s of crops) if (s.source!.mediaAt - take.mediaOffsetSec > 8) expect(s.crop!.x).toBeCloseTo(0.7, 2);
    // Only ever for a take that's there, and once.
    expect(setFaces(p, 'nope', [])).toBe(p);
  });

  it('frames the whole shot around their face too, so another shape never crops them out', () => {
    const p = shoot(hook());
    const seen = setAngles(setTakeReview(p, p.takes[0].id, { verdict: 'keep', note: 'Good.', face: { x: 0.7, y: 0.3 } }), false);
    const kept = wrapHook(seen);
    expect(buildComposition(kept, { format: '1:1' })!.segments.filter((x) => x.kind === 'take').every((x) => x.crop?.zoom === 1 && x.crop.x === 0.7)).toBe(true);
    expect(buildComposition(wrapHook(setAngles(p, false)))!.segments.some((x) => x.crop)).toBe(false);
  });

  it('is on for a hook, off for a live performance, and a switch in the edit', () => {
    const p = hook();
    expect(cutsAngles(p)).toBe(true);
    expect(cutsAngles({ ...p, format: { mode: 'live' } })).toBe(false);
    expect(cutsAngles(setAngles(p, false))).toBe(false);
    const locked = wrapHook(shoot(p));
    expect(setAngles(locked, false)).toBe(locked);
  });
});

/** Exported, on this device. */
const exported = (p: Project): Project => finishJob({ ...p, job: { id: 'j', stage: 'export', label: '', progress: 0, elapsedMs: 0, durationMs: 1, external: true } });

describe('what the director says before the first take', () => {
  it('is one line: the part they picked and one mark to hit', () => {
    const p = hook({ from: 20 });
    expect(hookCall(p)).toBe('0:21 to 0:37 is the part: phone at eye level, light on your face.');
    expect(hookCall(p, 'behind')).toBe("0:21 to 0:37 is the part: turn around, the light's behind you.");
    // It doesn't change its mind when the light turns out fine.
    expect(hookCall(p, 'good')).toBe(hookCall(p));
    expect(summarize(p)).toMatchObject({ hookPart: { from: '0:21', to: '0:37' } });
  });

  it('opens on the spot and the one thing from the last take when they have done it before', () => {
    let last = shoot(hook());
    last = wrapHook(setTakeReview(last, last.takes[0].id, { verdict: 'keep', note: 'That look at the end.', fix: 'Chin up a little' }));
    const p = setUpHook(fresh(), { last: { ...last, cameraLook: 'red' as Project['cameraLook'] } });
    expect(p.lastTime).toEqual({ fix: 'Chin up a little' });
    expect(p.cameraLook).toBe('red');
    expect(hookCall(p)).toBe('Same spot as last time. Chin up a little.');
    expect(p.messages.at(-1)?.text).toBe(hookCall(p));
    // Light that would ruin it comes first.
    expect(hookCall(p, 'dark')).toMatch(/is the part: turn until/);
    expect(summarize(p)).toMatchObject({ lastTime: { fix: 'Chin up a little' } });
    expect(hookCall(setUpHook(fresh(), { last: wrapHook(shoot(hook())) }))).toBe('Same spot as last time. One take, all the way through.');
  });

  it('then leaves them alone longer than anywhere else', () => {
    expect(quietLimits(hook()).nudge).toBeGreaterThan(quietLimits(undefined).nudge);
    expect(quietLimits(shoot(hook()))).toEqual(quietLimits(undefined));
  });
});

describe('the take they said keep it to', () => {
  it('is the one in the video, whatever anybody else thought of it', () => {
    let p = shoot(shoot(hook()));
    p = setTakeReview(p, p.takes[0].id, { verdict: 'keep', note: 'That one.' });
    p = setTakeReview(p, p.takes[1].id, { verdict: 'again', note: 'You looked away.' });
    const kept = nextOnSet(p, p.takes[1].id);
    expect(new Set(kept.cut.segments.map((s) => s.takeId))).toEqual(new Set([p.takes[1].id]));
    expect(kept.takes.map((t) => !!t.kept)).toEqual([false, true]);
  });
});

describe('a hook opens on a blink of the raw take', () => {
  it('a few frames, and the flash is on the beat or halfway to it, at any tempo', () => {
    for (const bpm of [60, 72, 90, 100, 120, 140, 155, 170]) {
      const p = hook({ from: 40 }, bpm);
      const start = p.range!.start;
      const at = openingFlash(p.song!, start);
      expect(at - start).toBeGreaterThanOrEqual(0.23);
      expect(at - start).toBeLessThanOrEqual(0.51);
      const half = ((at - 0.5) * bpm) / 30;
      expect(half).toBeCloseTo(Math.round(half), 3);
    }
    expect(hook().exportState.rawFirst).toBe(true);
  });
});

describe("what's next after a hook is on their phone", () => {
  const saved = () => markSaved(exported(wrapHook(shoot(hook()))));

  it('is the next part of the same song, until it is shot', () => {
    const last = saved();
    const up = nextUp([last])!;
    expect(up.last).toBe(last);
    expect(up.id).toBeUndefined();
    expect(up.end - up.start).toBeCloseTo(last.range!.end - last.range!.start, 1);
    expect(up.start >= last.range!.end - 2 || up.end <= last.range!.start + 2).toBe(true);
    // Set up and walked away from: the same one is waiting, and nobody makes it twice.
    const waiting = setUpNext({ ...fresh(), id: 'next' }, last, up.start);
    expect(nextUp([waiting, last])).toMatchObject({ id: 'next', start: up.start, end: up.end });
    // Shot but not saved yet: the video comes first.
    expect(nextUp([wrapHook(shoot(waiting)), last])).toBeUndefined();
    expect(nextUp([exported(wrapHook(shoot(waiting))), last])).toBeUndefined();
    const second = markSaved(exported(wrapHook(shoot(waiting))));
    const third = nextUp([second, last])!;
    expect(Math.abs(third.start - up.start)).toBeGreaterThan(10);
  });

  it('is nothing before one is saved, after something else, or when the song is used up', () => {
    expect(nextUp([])).toBeUndefined();
    expect(nextUp([hook()])).toBeUndefined();
    expect(nextUp([exported(wrapHook(shoot(hook())))])).toBeUndefined();
    expect(nextUp([fresh(), saved()])).toBeUndefined();
    expect(nextUp([{ ...saved(), isSample: true }])).toBeUndefined();
    const short = withScenes(songFromImport({ audioId: 'a2', title: 'Short', durationSec: 16, bpm: 120, downbeatSec: 0, peaks: [], sections: [] }, true));
    const all = setUpHook(createProject({ song: short, formats: ['9:16'], path: 'ai' }));
    expect(nextUp([markSaved(exported(wrapHook(shoot(all))))])).toBeUndefined();
  });

  it('looks like the same shoot, down to how it opens and signs off', () => {
    const last = saved();
    const p = setUpNext(fresh(), { ...last, exportState: { ...last.exportState, rawFirst: undefined, noCredit: true } }, 20);
    expect(p.exportState).toMatchObject({ rawFirst: undefined, noCredit: true });
    expect(p.lastTime).toEqual({});
  });

  it('is said once, with the times on it', () => {
    const done = exported(wrapHook(shoot(hook())));
    const p = markSaved(done, { start: 20.5, end: 36.5 });
    expect(p.exportState.saved).toBe(1);
    expect(p.messages.at(-1)?.text).toContain('0:21 to 0:37');
    expect(markSaved(p)).toBe(p);
    expect(markSaved(hook())).toMatchObject({ exportState: { done: false } });
  });
});

describe('fixing the words on a finished hook', () => {
  const lines = ['came up from nothing', 'now they know my name'];
  const kept = () => fixHook(wrapHook(shoot(hook())), { lines });

  it('replaces the one nobody saved, and makes a new version of one they did', () => {
    const v1 = exported(kept());
    expect(v1.versions).toHaveLength(1);
    const again = fixHook(v1, { lines: ['came up from mudd', lines[1]] });
    expect(again.versions).toHaveLength(0);
    expect(again.exportState.done).toBe(false);
    expect(currentStage(again)?.id).toBe('export');
    expect(exported(again).versions).toHaveLength(1);
    const after = fixHook(markSaved(v1), { lines: ['came up from mudd', lines[1]] });
    expect(after.versions).toHaveLength(1);
    expect(after.final.locked).toBe(true);
    const v2 = exported(after);
    expect(v2.versions!.map((v) => v.n)).toEqual([1, 2]);
    expect(v2.versions![1].changes).toEqual(['The words fixed']);
  });

  it('takes a new title too, and the next part of the song goes by it', () => {
    const p = fixHook(kept(), { title: '  Broke   Lil Thing ' });
    expect(p.title).toBe('Broke Lil Thing');
    expect(p.song!.title).toBe('Broke Lil Thing');
    expect(fixHook(p, { title: 'Broke Lil Thing', lines })).toBe(p);
    expect(fixHook(p, { title: '   ' })).toBe(p);
    expect(fixHook(exported(p), { title: 'Broke' }).exportState.done).toBe(false);
  });

  it('knows when the words came in after it was made', () => {
    const v1 = exported(wrapHook(shoot(hook())));
    expect(behindOnWords(v1)).toBe(false);
    const late = setPartWords(v1, v1.range!, [{ start: v1.range!.start + 1, text: 'came up from nothing' }]);
    expect(behindOnWords(late)).toBe(true);
    expect(behindOnWords(exported(reopenHook(late)))).toBe(false);
  });
});

describe('the hook as a post', () => {
  const by = { by: 'Nova', where: 'AI director' };
  const kept = () => fixHook(wrapHook(shoot(hook())), { lines: ['came up from nothing at all', 'now they know my name'] });

  it('has their face finished and a line to read inside the first second', () => {
    const p = kept();
    const comp = buildComposition(p, { effects: true, credit: by, opens: 'raw' })!;
    expect(comp.rawUntil! - comp.startSec).toBeLessThanOrEqual(0.51);
    // What the camera saw, then the same frame of it, finished: nothing cuts under the flash.
    expect(comp.segments[0]).toMatchObject({ kind: 'take', start: comp.startSec });
    expect(comp.segments[0].end).toBeGreaterThan(comp.rawUntil! + 0.4);
    expect(comp.segments[0].crop?.zoom ?? 1).toBe(1);
    expect(comp.leadIn).toBe(comp.rawUntil);
    expect(comp.leadIn! - comp.startSec).toBeLessThan(0.75);
    expect(comp.kineticLyrics).toBe(true);
    expect(comp.look).toBe(p.cameraLook);
  });

  it('signs off in under a second, the title big and the rest small', () => {
    const quick = buildComposition(kept(), { effects: true, credit: by, opens: 'raw' })!;
    expect(quick.durationSec - quick.credit!.at).toBeLessThan(1);
    expect(quick.credit).toMatchObject({ quick: true, title: 'Broke', by: 'Nova' });
    const long = buildComposition(kept(), { effects: true, credit: by })!;
    expect(long.durationSec - long.credit!.at).toBeGreaterThan(1.5);
    expect(long.credit!.quick).toBeUndefined();
    expect(long.rawUntil).toBeUndefined();
  });

  it('can open on the finished picture, and never shows raw where the take is not what is up first', () => {
    const clean = buildComposition(kept(), { effects: true, opens: 'clean' })!;
    expect(clean.rawUntil).toBeUndefined();
    expect(clean.leadIn! - clean.startSec).toBeLessThan(0.3);
    const p = kept();
    const start = p.range!.start;
    const switched = { ...p, handSwitches: [{ id: 'h', takeId: p.takes[0].id, start, end: start + 4, mediaId: 'm' }] } as unknown as Project;
    const comp = buildComposition(switched, { effects: true, opens: 'raw' })!;
    expect(comp.rawUntil).toBeUndefined();
    expect(comp.leadIn).toBeDefined();
  });
});

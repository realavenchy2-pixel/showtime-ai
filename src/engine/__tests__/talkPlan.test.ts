import { describe, expect, it } from 'vitest';

import { addTake, connectLive, createProject, exportVideo, failJob, lockEdit, pickPart, revisit, setScout, setTakeReview, settle } from '../actions';
import { lockPlan } from '../brief';
import { applyCommand, parseCommands, settleAuto } from '../agent';
import { dingLine, nextActions } from '../director';
import { approvePhone, approveSpot, nextOnSet, onSet, onSetFor, quietLimits } from '../onSet';
import { filmLine, friendFilms, friendName, setCrew } from '../crew';
import { planReady, planSoFar, writePlan } from '../planTalk';
import { composeBrief, isSceneLocked, scenesOf, setSceneShot } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { boardIsNext, markBoardSeen, storyboard } from '../storyboard';
import { summarize } from '../summary';
import type { Project } from '../types';

function fresh(): Project {
  return settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
}

const value = (p: Project, id: string) => planSoFar(p).find((x) => x.id === id)?.value;

/** Planned out loud, locked, and shot where the artist is. */
function planned(notes: Parameters<typeof writePlan>[1] = {}): Project {
  const p = writePlan(fresh(), { make: 'music', where: 'real', part: 'snippet', seconds: 45, about: 'Coming up from nothing', vision: 'By my bedroom window, then the hallway.', ...notes });
  return lockPlan(p, { brief: composeBrief(p), length: p.length ?? 'snippet' });
}

const shoot = (p: Project, scene: number) => {
  const { start, end } = scenesOf(p)[scene].section;
  return addTake(p, { source: 'sample', fromSec: start, durationSec: end - start, scene, sync: 'audio' });
};

describe('planning by talking', () => {
  it('fills in what they say, one thing at a time, and knows what is left to ask', () => {
    let p = fresh();
    expect(planReady(p)).toBe(false);
    expect((summarize(p).plan as { stillToAsk: string[] }).stillToAsk.length).toBeGreaterThan(3);
    p = writePlan(p, { make: 'music' });
    expect(value(p, 'make')).toBe('Pro music video');
    p = writePlan(p, { where: 'real', about: 'My grandma and the block' });
    expect(p.backgrounds).toBe('real');
    expect(planReady(p)).toBe(false);
    p = writePlan(p, { part: 'full' });
    expect(value(p, 'part')).toMatch(/^Full song, \d+:\d\d$/);
    expect(planReady(p)).toBe(true);
    // What they said later is added; what they said before stays.
    p = writePlan(p, { musts: ['My chain in a close-up', 'Grandma on the porch'] });
    expect(p.songAbout).toBe('My grandma and the block');
    expect(p.mustHaves).toBe('My chain in a close-up\nGrandma on the porch');
    expect(composeBrief(p)).toContain('Grandma on the porch');
    expect((summarize(p).plan as { readyToLock: boolean }).readyToLock).toBe(true);
  });

  it('takes the part the way people say it: a length, a spot in the song, or both', () => {
    const song = fresh().song!;
    const from = writePlan(fresh(), { part: 'snippet', from: 40, seconds: 20 });
    // The end lands on a bar, so it's within a beat or two of what they said.
    const near = (p: Project, start: number, end: number) => {
      expect(p.range!.start).toBeCloseTo(start, 1);
      expect(Math.abs(p.range!.end - end)).toBeLessThan(1.5);
    };
    near(from, 40, 60);
    near(writePlan(fresh(), { from: 30, to: 55 }), 30, 55);
    // Just a length: the strongest stretch of it.
    const loud = writePlan(fresh(), { seconds: 15 });
    expect(Math.abs(loud.range!.end - loud.range!.start - 15)).toBeLessThan(1.5);
    // Past the end of the song is the end of the song.
    const end = writePlan(fresh(), { part: 'full', from: 10, to: 9999 });
    expect(end.range!.end).toBeCloseTo(song.durationSec, 1);
    expect(end.range!.start).toBeCloseTo(10, 0);
  });

  it('sets up a live performance or a snippet, with a ready setup or their own idea', () => {
    const booth = writePlan(fresh(), { make: 'live', setup: 'booth' });
    expect(booth.format).toEqual({ mode: 'live', preset: 'booth' });
    expect(value(booth, 'make')).toBe('Radio booth freestyle');
    // Which setup is still a question until they pick one.
    expect(value(writePlan(fresh(), { make: 'live' }), 'make')).toBeUndefined();
    // A snippet setup has its own length, so its part is picked.
    const walk = writePlan(fresh(), { setup: 'walkup', about: 'The hook', where: 'real' });
    expect(walk.format?.mode).toBe('snippet');
    expect(planReady(walk)).toBe(true);
    // Another setup keeps where they said to start and brings its own length.
    const moved = writePlan(writePlan(fresh(), { from: 40, seconds: 20 }), { setup: 'dash' });
    expect(moved.range!.start).toBeCloseTo(40, 1);
    expect(Math.abs(moved.range!.end - 70)).toBeLessThan(1.5);
    const own = writePlan(writePlan(fresh(), { make: 'live' }), { idea: 'Me and the crew on the roof, one mic', address: '79th and Halsted' });
    expect(own.format).toEqual({ mode: 'live', preset: 'custom', custom: 'Me and the crew on the roof, one mic', address: '79th and Halsted' });
  });

  it('never asks where while there is nowhere new to go, and never touches a locked plan', () => {
    const live = connectLive(fresh(), { model: 'x', maxFrames: 240, maxRefs: 1, resolutions: [1080], broll: [], references: false, director: true, switch: false, switchSoon: 'early January' });
    expect(value(live, 'where')).toBe('Where you are');
    const p = writePlan(live, { where: 'new', about: 'x' });
    expect(p.backgrounds).toBe('real');
    const seen = setScout(live, { spots: [{ name: 'Basement', what: 'Concrete' }, { name: 'Porch', what: 'Steps' }], pitch: '' });
    expect(value(seen, 'where')).toBe('Basement, Porch');
    const done = planned();
    expect(writePlan(done, { about: 'something else' })).toBe(done);
    expect(summarize(done).plan).toBeUndefined();
  });
});

describe('locking the plan', () => {
  it('keeps the part the artist picked, whatever length it is', () => {
    const song = fresh().song!;
    const short = pickPart(fresh(), 'snippet', { start: 20, end: 35 });
    const long = pickPart(fresh(), 'full', { start: 8, end: song.durationSec - 6 });
    for (const p of [short, long]) {
      const done = lockPlan(p, { brief: 'By my window.', length: p.length! });
      expect(done.planApproved).toBe(true);
      expect(done.range).toEqual(p.range);
    }
  });
});

describe('the storyboard', () => {
  it('comes right after the plan, once, with every scene and cutaway in order', () => {
    const p = planned({ part: 'full' });
    expect(boardIsNext(p)).toBe(true);
    expect(nextActions(p).primary).toEqual({ label: 'See your storyboard', open: 'board' });
    const board = storyboard(p);
    const scenes = board.frames.filter((f) => f.kind === 'scene');
    expect(scenes).toHaveLength(scenesOf(p).length);
    expect(scenes[0]).toMatchObject({ scene: 0, start: 0, switched: false });
    expect(scenes.every((f) => f.shot && f.what && f.guide)).toBe(true);
    expect(board.frames.map((f) => f.start)).toEqual([...board.frames.map((f) => f.start)].sort((a, b) => a - b));
    expect(board.line).toMatch(new RegExp(`${scenes.length} scenes`));
    expect(board.line).toContain('shot where you are');
    expect(board.oneTake).toBe(false);
    const seen = markBoardSeen(p);
    expect(boardIsNext(seen)).toBe(false);
    expect(nextActions(seen).primary?.label).toBe('Shoot scene 1');
    // Footage already in: they're past it.
    expect(boardIsNext(shoot(p, 0))).toBe(false);
  });

  it('is one frame and how it goes for a live performance or a snippet', () => {
    const live = storyboard(planned({ make: 'live', setup: 'booth', part: 'full' }));
    expect(live).toMatchObject({ title: 'Live performance', oneTake: true });
    expect(live.frames.filter((f) => f.kind === 'scene')).toHaveLength(1);
    expect(live.frames[0].title).toBe('Radio booth freestyle');
    expect(live.steps.length).toBeGreaterThan(1);
    expect(live.line).toContain('one take');
    const snip = storyboard(planned({ setup: 'walkup', part: undefined, seconds: undefined }));
    expect(snip).toMatchObject({ title: 'Snippet', oneTake: true });
    expect(snip.line).toMatch(/^0:1[4-6] /);
    // "6 or more steps of room" is how far to walk, not stairs to bring.
    expect(snip.bring).toEqual([]);
  });
});

describe('on set', () => {
  it('goes one step at a time: the board, the spot, the phone, roll, then keep it or run it back', () => {
    let p = planned();
    expect(onSet(p)).toMatchObject({ scene: 0, step: 'board' });
    p = nextOnSet(p);
    expect(onSet(p)?.step).toBe('spot');
    const now = onSetFor(p)!;
    expect(now.scene).toBe(1);
    // Said in feet and steps, never in meters.
    expect(now.phone).toMatch(/^Phone upright, about \d+ feet away \(\d big steps?\), .+\.$/);
    expect(`${now.stand} ${now.phone}`).not.toMatch(/\bm\b|meter/);
    // Nothing shot yet: there's nothing to move on from.
    expect(nextOnSet(p)).toBe(p);
    p = approveSpot(p);
    expect(onSet(p)?.step).toBe('phone');
    p = approvePhone(p);
    expect(onSet(p)?.step).toBe('roll');
    p = shoot(p, 0);
    expect(onSet(p)).toMatchObject({ scene: 0, step: 'check', takes: 1 });
    p = setTakeReview(p, p.takes[0].id, { verdict: 'again', note: 'Step back, your head is cut off.' });
    expect(onSetFor(p)?.lastTake).toEqual({ verdict: 'again', note: 'Step back, your head is cut off.' });
    p = nextOnSet(p);
    expect(isSceneLocked(p, 0)).toBe(true);
    expect(onSet(p)).toMatchObject({ scene: 1, step: 'spot', takes: 0 });
  });

  it('keeps the spot when the next scene is in the same place, and sets the phone again', () => {
    let p = markBoardSeen(planned({ part: 'full' }));
    const ids = scenesOf(p).map((s) => s.section.id);
    p = { ...p, looks: { ...p.looks, [ids[0]]: { ...p.looks[ids[0]], spot: 'Porch' }, [ids[1]]: { ...p.looks[ids[1]], spot: ' porch' } } };
    expect(onSet(p)?.stand).toMatch(/^Porch: /);
    p = nextOnSet(shoot(approvePhone(p), 0));
    expect(onSet(p)).toMatchObject({ scene: 1, step: 'phone' });
  });

  it('sets the phone again when the shot changes, and wraps after the last scene', () => {
    let p = shoot(approvePhone(markBoardSeen(planned())), 0);
    expect(onSet(p)?.step).toBe('check');
    const other = p.guides![0].framing === 'close' ? 'wide' : 'close';
    p = setSceneShot(p, 0, other);
    expect(onSet(p)?.step).toBe('phone');
    p = approvePhone(p);
    expect(onSet(p)?.step).toBe('check');
    for (const s of scenesOf(p)) p = nextOnSet(p.takes.some((t) => t.scene === s.index) ? p : shoot(p, s.index));
    expect(onSet(p)?.step).toBe('wrap');
    p = nextOnSet(p);
    expect(p.shootLocked).toBe(true);
    expect(onSet(p)).toBeUndefined();
    expect(p.job?.stage).toBe('cut');
  });

  it('gives hands that are busy more time before the director hops off', () => {
    const talking = quietLimits(undefined);
    expect(quietLimits(planned())).toEqual(talking);
    const spot = nextOnSet(planned());
    // Walking to the spot, then standing the phone up: longer than a minute, quiet the whole time.
    for (const p of [spot, approveSpot(spot)]) {
      expect(quietLimits(p).nudge).toBeGreaterThan(talking.nudge);
      expect(quietLimits(p).leave).toBeGreaterThan(120);
    }
    expect(quietLimits(approvePhone(spot))).toEqual(talking);
    // Typing is slower than talking.
    expect(quietLimits(undefined, true).leave).toBeGreaterThan(talking.leave);
  });

  it('dings when it is their move again, and not before', () => {
    let p = planned();
    p = markBoardSeen(p);
    for (const s of scenesOf(p)) p = nextOnSet(shoot(p, s.index));
    p = nextOnSet(p);
    // Cutting: still working, so nothing to come back for.
    expect(dingLine(p)).toBeUndefined();
    p = settleAuto(p);
    expect(dingLine(p)).toBe('Your edit is ready. Come watch it.');
    // The song being mapped is over in seconds: nobody left.
    expect(dingLine(fresh())).toBeUndefined();
    expect(dingLine({ ...p, isSample: true })).toBeUndefined();
    const rendering = exportVideo(lockEdit(p), 0);
    expect(rendering.job?.stage).toBe('export');
    expect(dingLine(settle(rendering))).toBe(`${p.title} is done. Come watch it.`);
    expect(dingLine(failJob(rendering, 'the render stopped.'))).toMatch(/didn't go through/);
    // They called it off or went back a step: they know already.
    expect(dingLine(failJob(rendering, 'the export was cancelled.', { stopped: true }))).toBeUndefined();
    expect(dingLine(revisit(rendering, 'edit'))).toBeUndefined();
  });

  it('says nothing about a set when there is none', () => {
    expect(onSet(fresh())).toBeUndefined();
    expect(summarize(fresh()).onSet).toBeUndefined();
  });
});

describe('a friend filming', () => {
  it('gives each of them their own setup, in the scene that is up', () => {
    const alone = nextOnSet(planned());
    const p = setCrew(alone, true, ' Dre ');
    expect(friendFilms(alone)).toBe(false);
    expect(friendName(p)).toBe('Dre');
    const now = onSetFor(p)!;
    expect(now.stand).toBe(onSetFor(alone)!.stand);
    expect(now.phone).toMatch(/^Stand about \d+ feet away \(\d big steps?\)\. Phone (upright|sideways) in both hands at .+\.$/);
    expect(now.move).toBeTruthy();
    expect(onSetFor(alone)!.move).toBeUndefined();
    expect(summarize(p).crew).toEqual({ filming: 'a friend', name: 'Dre' });
    expect(summarize(alone).crew).toBeUndefined();
    // Down low for a low phone, said to the person holding it.
    expect(filmLine({ ...p.guides![0], angle: 'low', camera: { ...p.guides![0].camera, height: 0.5 } })).toMatch(/knee height, so get low, tilted up at them\.$/);
  });

  it('checks the frame again when the phone changes hands, and leaves takes alone', () => {
    const set = approvePhone(nextOnSet(planned()));
    expect(onSet(set)?.step).toBe('roll');
    expect(onSet(setCrew(set, true))?.step).toBe('phone');
    // The name alone moves nothing, and they keep it when they come back.
    const named = setCrew(approvePhone(setCrew(set, true)), true, 'Dre');
    expect(onSet(named)?.step).toBe('roll');
    expect(friendName(setCrew(setCrew(named, false), true))).toBe('Dre');
    expect(setCrew(named, true)).toBe(named);
    const taken = shoot(set, 0);
    expect(setCrew(taken, true).takes).toBe(taken.takes);
    expect(onSet(setCrew(taken, true))?.step).toBe('phone');
  });

  it('is an answer in the plan, never something that holds it up', () => {
    const p = fresh();
    expect(value(p, 'crew')).toBeUndefined();
    expect(value(setCrew(p, false), 'crew')).toBe('Just you');
    expect(value(setCrew(p, true, 'Dre'), 'crew')).toBe('Dre');
    expect(planSoFar(p).find((x) => x.id === 'crew')?.needed).toBe(false);
  });

  it('is noted from what the artist says, by the director or without one', () => {
    const p = nextOnSet(planned());
    expect(friendFilms(applyCommand(p, { type: 'setCrew', friend: true, name: 'Dre' }).project)).toBe(true);
    // Said twice: still true, and nothing to announce.
    const once = setCrew(p, true, 'Dre');
    expect(applyCommand(once, { type: 'setCrew', friend: true, name: 'Dre' })).toEqual({ project: once, ok: true, note: '' });
    for (const said of ['my cousin is filming today', "my homie's holding the phone", 'my girl Tasha is on camera']) expect(parseCommands(said, p)).toContainEqual({ type: 'setCrew', friend: true });
    expect(parseCommands("nah it's just me", p)).toContainEqual({ type: 'setCrew', friend: false });
    expect(parseCommands('my cousin is in the hook with me', p).some((c) => c.type === 'setCrew')).toBe(false);
  });
});

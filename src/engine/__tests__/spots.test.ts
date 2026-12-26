import { describe, expect, it } from 'vitest';

import { addTake, buildShots, createProject, finishShooting, noteBasicGuidance, setScout, setSceneSwitch, setTakeReview, settle } from '../actions';
import { applyCommand, settleAuto } from '../agent';
import { lockPlan } from '../brief';
import { callOpener } from '../director';
import { autoStills, bestTake, composeBrief, isRealScene, lockScene, nothingToSwitch, previewDue, scenesOf, setBackgrounds, setPreview, shootTimeline } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { summarize } from '../summary';
import type { Project } from '../types';

function fresh(): Project {
  return settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
}

function locked(p = fresh()): Project {
  return lockPlan(p, { brief: 'My basement, then my backyard, then the Eiffel Tower at night, then up in a hot air balloon.', length: 'snippet' });
}

/** One full take of every scene, each scene locked. */
function shootAll(p: Project): Project {
  let next = p;
  for (const scene of scenesOf(next)) {
    next = addTake(next, { source: 'sample', fromSec: scene.section.start, durationSec: scene.section.end - scene.section.start, scene: scene.index, sync: 'audio' });
    next = lockScene(next, scene.index);
  }
  return next;
}

describe('scenes kept as shot', () => {
  it('keeps a scene out of the switch and marks it on the timeline', () => {
    const p = locked();
    expect(scenesOf(p).length).toBeGreaterThan(1);
    const kept = setSceneSwitch(p, 0, false);
    expect(isRealScene(kept, 0)).toBe(true);
    expect(isRealScene(kept, 1)).toBe(false);
    const timeline = shootTimeline(kept);
    expect(timeline[0]).toMatchObject({ switched: false, ready: true });
    expect(timeline[1].switched).toBe(true);
    // Its set guide is for a real place now.
    expect(kept.guides?.[0]).toBeDefined();
  });

  it('only sends switched scenes to the switch', () => {
    const shot = finishShooting(shootAll(setSceneSwitch(locked(), 0, false)));
    const p = settle(shot);
    const firstScene = scenesOf(p)[0].section.id;
    const shots = buildShots({ ...p, cut: { ...p.cut, locked: true } });
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.some((s) => s.sectionId === firstScene)).toBe(false);
  });

  it('skips the switch when every scene is kept as shot', () => {
    let p = locked();
    for (const sc of scenesOf(p)) p = setSceneSwitch(p, sc.index, false);
    expect(nothingToSwitch(p)).toBe(true);
    const done = settleAuto(finishShooting(shootAll(p)));
    expect(done.skipped).toContain('switch');
    expect(done.shots).toHaveLength(0);
    expect(done.messages.some((m) => /every scene stays the way you shot it/.test(m.text))).toBe(true);
  });

  it('sends a scene back to the switch with backgrounds to lock', () => {
    const p = setSceneSwitch(setSceneSwitch(locked(), 1, false), 1, true);
    const look = scenesOf(p)[1].look!;
    expect(look.real).toBeUndefined();
    expect(look.locationLocked).toBe(false);
    expect(look.options?.length).toBeGreaterThan(0);
  });

  it('does nothing on a video shot where you are', () => {
    const real = locked(setBackgrounds(fresh(), 'real'));
    expect(setSceneSwitch(real, 0, false)).toBe(real);
    expect(nothingToSwitch(real)).toBe(true);
  });

  it('lets the director keep a scene at a real spot, and refuses a new background there', () => {
    const p = locked();
    const [first, second] = scenesOf(p).map((sc) => sc.section.label);
    const res = applyCommand(p, { type: 'setLook', section: first, location: 'custom', prompt: 'Your basement, one lamp, concrete walls.', real: true, spot: 'Basement' });
    expect(res.ok).toBe(true);
    expect(res.note).toMatch(/stays the way you shoot it, Basement/);
    const look = scenesOf(res.project)[0].look!;
    expect(look).toMatchObject({ real: true, spot: 'Basement', locationLocked: true });
    const staged = applyCommand(res.project, { type: 'setLook', section: second, location: 'custom', prompt: 'The Eiffel Tower at night.', spot: 'Backyard', stage: 'Phone low, sky behind you.' });
    expect(scenesOf(staged.project)[1].look).toMatchObject({ spot: 'Backyard', stage: 'Phone low, sky behind you.' });
    expect(isRealScene(staged.project, 1)).toBe(false);
    expect(summarize(staged.project).scenes).toEqual(expect.arrayContaining([expect.objectContaining({ n: 1, switched: false, spot: 'Basement' })]));
    // A scene kept as shot has no background to change.
    const touch = applyCommand(staged.project, { type: 'newBackground', scene: 1 });
    expect(touch.ok).toBe(false);
    expect(touch.note).toMatch(/stays the way you shot it/);
  });
});

describe('the walkaround', () => {
  it('keeps the spots, posts the pitch, and puts the spots in the brief', () => {
    const p = setScout(fresh(), {
      spots: [
        { name: 'Basement', what: 'Low ceiling, concrete walls', light: 'One warm lamp' },
        { name: 'Backyard', what: 'Wood fence, open sky', use: 'the balloon scene' },
        { name: '  ', what: 'nothing' },
      ],
      pitch: 'Basement for verse one, backyard for the hook. Then I send you to Paris.',
      said: 'this is my basement',
    });
    expect(p.scout?.spots.map((s) => s.name)).toEqual(['Basement', 'Backyard']);
    expect(p.messages.at(-1)?.text).toContain('Then I send you to Paris');
    expect(composeBrief(p)).toContain('Real spots the director saw on the walkaround: Basement (Low ceiling, concrete walls; One warm lamp)');
    expect(summarize(p).scout).toMatchObject({ spots: [{ name: 'Basement' }, { name: 'Backyard' }] });
    expect(callOpener(p)).toMatch(/saw your spots/);
    expect(callOpener(fresh())).toMatch(/What do you see when you hear it|Bring me the song/);
  });
});

describe('take reviews', () => {
  it('drops a take the director wants again and posts the note', () => {
    let p = locked();
    const scene = scenesOf(p)[0];
    for (let i = 0; i < 2; i++) p = addTake(p, { source: 'sample', fromSec: scene.section.start, durationSec: scene.section.end - scene.section.start, scene: 0, sync: 'audio' });
    const [first, second] = p.takes;
    // Later takes win a tie.
    expect(bestTake(p, 0)?.id).toBe(second.id);
    p = setTakeReview(p, second.id, { verdict: 'again', note: 'Run it back, you were cut off at the top.' });
    expect(bestTake(p, 0)?.id).toBe(first.id);
    expect(p.takes.find((t) => t.id === second.id)?.review).toMatchObject({ verdict: 'again' });
    expect(p.messages.at(-1)?.text).toBe('Run it back, you were cut off at the top.');
    expect(summarize(p).takes).toEqual(expect.arrayContaining([expect.objectContaining({ review: { verdict: 'again', note: 'Run it back, you were cut off at the top.' } })]));
    // Nothing happens for a take that isn't there.
    expect(setTakeReview(p, 'nope', { verdict: 'keep', note: 'x' })).toBe(p);
  });
});

describe('switch previews', () => {
  it('makes one per scene with a best take and a background, and again when either changes', () => {
    const p = shootAll(locked());
    const stills = autoStills(p).filter((s) => !!s.location);
    expect(stills.length).toBeGreaterThan(0);
    const s = stills[0];
    expect(previewDue(p, s)).toBe(true);
    let q = setPreview(p, s.scene, { takeId: s.takeId, refId: s.location!.id, state: 'making', at: 1 });
    expect(previewDue(q, s)).toBe(false);
    q = setPreview(q, s.scene, { takeId: s.takeId, refId: s.location!.id, state: 'ready', mediaId: 'ref-1', at: 2 });
    expect(previewDue(q, s)).toBe(false);
    expect(previewDue(q, { ...s, takeId: 'another-take' })).toBe(true);
    expect(previewDue(q, { ...s, location: { ...s.location!, id: 'another-bg' } })).toBe(true);
    expect(setPreview(q, s.scene, undefined).previews).toEqual({});
  });
});

describe('when the live director falls short', () => {
  it('leaves a take unreviewed without a clear verdict, and carries the frame behind a note', () => {
    let p = shootAll(locked());
    const take = p.takes[0];
    expect(setTakeReview(p, take.id, { verdict: null, note: 'Hmm.' })).toBe(p);
    p = setTakeReview(p, take.id, { verdict: 'again', note: 'Your hand covers the lens on the last line.', frameMediaId: 'ref-frame' });
    expect(p.takes[0].review?.verdict).toBe('again');
    expect(p.messages.at(-1)).toMatchObject({ from: 'director', frameMediaId: 'ref-frame' });
  });

  it('says basic guidance once in a row, not on every line', () => {
    const p = noteBasicGuidance(fresh());
    expect(p.messages.at(-1)).toMatchObject({ from: 'system', basic: true });
    expect(noteBasicGuidance(p)).toBe(p);
  });
});

import { describe, expect, it } from 'vitest';

import { createProject, sendToSwitch, settle, videoRange } from '../actions';
import { lockPlan } from '../brief';
import { allLocationsLocked, isRealScene, lockAllLocations, locationsToLock, nothingToSwitch, sceneName, scenesOf } from '../production';
import { quickBrief, quickPart, quickPitch, quickSetup, QUICK_SECONDS } from '../quickstart';
import { DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import { currentStage } from '../stages';
import type { Project } from '../types';

function fresh(): Project {
  const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
  return settle(createProject({ song, formats: ['16:9', '9:16'], path: 'ai', approveEachStep: false }));
}

describe('one tap from the song to the shoot', () => {
  it('pitches the strongest 30 seconds in scenes before anything is made', () => {
    const p = fresh();
    const pitch = quickPitch(p.song!);
    expect(pitch.end - pitch.start).toBeGreaterThan(QUICK_SECONDS - 3);
    expect(pitch.end - pitch.start).toBeLessThan(QUICK_SECONDS + 3);
    expect(pitch.scenes).toBeGreaterThanOrEqual(1);
    expect(pitch.line).toMatch(/strongest part/);
    // A song shorter than the snippet is used whole.
    const short = { ...p.song!, durationSec: 20 };
    expect(quickPart(short)).toEqual({ start: 0, end: 20 });
  });

  it('shot where you are: answers every question, plans real spots, and opens the shoot with nothing to switch', () => {
    let p = quickSetup(fresh(), 'real');
    expect(p.format).toEqual({ mode: 'music' });
    expect(p.backgrounds).toBe('real');
    expect(p.partPicked).toBe(true);
    expect(p.length).toBe('snippet');
    expect(p.quickStart).toBe('real');
    const r = videoRange(p);
    expect(r.end - r.start).toBeCloseTo(quickPart(p.song!).end - quickPart(p.song!).start, 1);
    const brief = quickBrief(p);
    expect(brief).toMatch(/Plan it for me/);
    expect(brief).toMatch(/real, everyday spots/);

    p = lockPlan(p, { brief, length: 'snippet', places: '' });
    expect(p.planApproved).toBe(true);
    const names = scenesOf(p).map(sceneName);
    expect(names.length).toBeGreaterThan(0);
    // Each scene gets its own everyday spot, not one generic line.
    expect(new Set(names.map((n) => n.split(' · ')[1])).size).toBe(names.length);
    expect(names[0]).toMatch(/By a window/);
    expect(nothingToSwitch(p)).toBe(true);
    expect(currentStage(p)?.id).toBe('shoot');
  });

  it('somewhere new: same answers with the switch, backgrounds to lock next', () => {
    let p = quickSetup(fresh(), 'new');
    expect(p.backgrounds).toBe('new');
    expect(quickBrief(p)).toMatch(/its own world/);
    p = lockPlan(p, { brief: quickBrief(p), length: 'snippet', places: '' });
    expect(p.planApproved).toBe(true);
    expect(nothingToSwitch(p)).toBe(false);
    // One tap locks every background: option 1 where nothing was picked.
    expect(locationsToLock(p)).toBe(scenesOf(p).length);
    const locked = lockAllLocations(p);
    expect(allLocationsLocked(locked)).toBe(true);
    expect(locationsToLock(locked)).toBe(0);
  });

  it('leaves a project that already has a plan alone', () => {
    const p = lockPlan(quickSetup(fresh(), 'real'), { brief: 'x', length: 'snippet', places: '' });
    expect(quickSetup(p, 'new')).toBe(p);
  });
});

describe('from the free video to the switch', () => {
  it('sends one scene somewhere new and keeps the rest exactly as shot', () => {
    let p = quickSetup(fresh(), 'real');
    p = lockPlan(p, { brief: quickBrief(p), length: 'snippet', places: '' });
    const before = scenesOf(p).map(sceneName);
    const next = sendToSwitch(p, 0);
    expect(next.backgrounds).toBe('new');
    expect(nothingToSwitch(next)).toBe(false);
    expect(isRealScene(next, 0)).toBe(false);
    for (let i = 1; i < before.length; i++) expect(isRealScene(next, i)).toBe(true);
    const look = scenesOf(next)[0].look!;
    // Filmed where it was planned, ending up somewhere new, with backgrounds to pick.
    expect(look.spot).toBe(before[0].split(' · ')[1]);
    expect(look.location).not.toBe('custom');
    expect(look.options?.length).toBeGreaterThan(0);
    expect(next.messages.at(-1)!.text).toMatch(/goes somewhere new/);
    // The other scenes keep their names.
    expect(scenesOf(next).slice(1).map(sceneName)).toEqual(before.slice(1));
  });
});

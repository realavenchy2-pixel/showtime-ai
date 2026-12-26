import { describe, expect, it } from 'vitest';

import { createProject, setVideoLength, settle } from '../actions';
import { keepEdit } from '../edits';
import { nextPart, setUpHook, setUpNext, wrapHook } from '../hook';
import { againPlan, madeFor, postsFor, reelCount, reelPlans } from '../posts';
import { barSec, DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import type { Project, Take } from '../types';

const song = () => withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
const base = () => settle(createProject({ song: song(), formats: ['9:16'], path: 'ai', approveEachStep: false }));
const take = (x: Partial<Take>): Take => ({ id: 't1', n: 1, source: 'record', label: 'Take 1', angle: 'Wide', start: 0, end: 200, mediaOffsetSec: 0, mediaId: 'm1', fps: 24, sync: 'clock', ...x }) as Take;
const v1 = (p: Project): Project => ({ ...p, versions: [{ id: 'v1', n: 1, at: 1, part: 'full', range: p.range ?? { start: 0, end: p.song!.durationSec }, formats: ['9:16'], resolution: '1080p', changes: [] }] as unknown as Project['versions'] });
const full = (): Project => {
  const p = setVideoLength(base(), 'full');
  const end = p.song!.durationSec;
  return v1({ ...p, range: { start: 0, end }, takes: [take({ end })], cut: { ...p.cut, segments: [{ id: 's', sectionId: '', start: 0, end, takeId: 't1' }] }, broll: { ...p.broll, ideas: [] } });
};

describe('reels out of a full video', () => {
  it('picks parts that never overlap, on the downbeat, about fifteen seconds each', () => {
    const p = full();
    const reels = reelPlans(p);
    expect(reels.length).toBe(reelCount(p.song!.durationSec));
    const bar = barSec(p.song!.bpm);
    for (const r of reels) {
      expect(r.end - r.start).toBeGreaterThan(9);
      expect(r.end - r.start).toBeLessThan(21);
      const at = (r.start - p.song!.downbeatSec) / bar;
      expect(Math.abs(at - Math.round(at))).toBeLessThan(0.02);
    }
    const order = [...reels].sort((a, b) => a.start - b.start);
    for (let i = 1; i < order.length; i++) expect(order[i].start).toBeGreaterThanOrEqual(order[i - 1].end - 0.06);
  });
  it('leaves a short one alone, and a long one gets six', () => {
    expect([15, 30, 45, 60, 180, 400].map(reelCount)).toEqual([0, 0, 2, 2, 6, 6]);
  });
  it('knows which ones are made, and starts over for a new version', () => {
    const p = full();
    const reel = postsFor(p).find((x) => x.kind === 'reel')!;
    expect(madeFor(p, reel)).toBeUndefined();
    const made = keepEdit(p, { kind: 'reel', post: reel.id, title: reel.title, mediaId: 'x', extension: 'mp4', seconds: 15 });
    expect(madeFor(made, reel)?.title).toBe('Reel 1');
    const again = { ...made, versions: [...made.versions!, { ...made.versions![0], id: 'v2', n: 2 }] };
    expect(postsFor(again).every((x) => !madeFor(again, x))).toBe(true);
  });
  it('has nothing to post before there is a finished video', () => {
    expect(postsFor({ ...full(), versions: undefined })).toEqual([]);
  });
});

describe('run it back', () => {
  const hook = () => {
    const p = setUpHook(base(), { seconds: 15 });
    const { start, end } = p.range!;
    const both = [take({ id: 'a', scene: 0, start, end, mediaId: 'a', review: { verdict: 'again', note: 'Step into the light.', at: 1 } }), take({ id: 'b', n: 2, scene: 0, start, end, mediaId: 'b', review: { verdict: 'keep', note: 'That look at the end.', at: 2 } })];
    return v1(wrapHook({ ...p, takes: both }));
  };
  it('is the take that got sent back, what they said, and the one that made it', () => {
    const plan = againPlan(hook())!;
    expect(plan).toMatchObject({ takes: [1, 2], note: 'Step into the light.', verdict: 'That look at the end.' });
    expect(plan.raw[0].takeId).toBe('a');
    expect(plan.end).toBeGreaterThan(plan.raw[0].end + 2);
  });
  it('never makes one up', () => {
    const p = hook();
    expect(againPlan({ ...p, takes: p.takes.map((t) => ({ ...t, review: undefined })) })).toBeUndefined();
  });
});

describe('the next part of the song', () => {
  it('is somewhere that was not shot yet, and looks like the same shoot', () => {
    const last = { ...setUpHook(base(), { seconds: 15 }), cameraLook: 'arri' as Project['cameraLook'] };
    const next = nextPart(last.song!, [last.range!], 15)!;
    expect(next.end <= last.range!.start + 3 || next.start >= last.range!.end - 3).toBe(true);
    const p = setUpNext(base(), last, next.start);
    expect(p.range!.start).toBeCloseTo(next.start, 2);
    expect(p.cameraLook).toBe(last.cameraLook);
    expect(p.hook).toBe(true);
  });
  it('runs out when all of it is shot', () => {
    expect(nextPart(song(), [{ start: 0, end: 999 }], 15)).toBeUndefined();
  });
});

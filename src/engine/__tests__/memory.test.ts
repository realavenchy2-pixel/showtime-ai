import { describe, expect, it } from 'vitest';

import { addTake, createProject, settle } from '../actions';
import { setUpHook, wrapHook } from '../hook';
import { ago, forget, forgetAll, known, mergeMemory, NOTHING, pastVideo, remember, shownMemory, withVideos, type Memory } from '../memory';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import type { Project } from '../types';
import { scenesOf } from '../production';

const NOW = new Date(2026, 11, 28, 20, 0).getTime();
const DAY = 86_400_000;
const hook = (title = 'Big Keefing', at = NOW - DAY): Project => {
  const p = setUpHook(settle(createProject({ song: { ...songFromDemo(DEMO_TRACKS[0]), title }, formats: ['9:16'], path: 'ai', approveEachStep: false })), { from: 20 });
  const { start, end } = scenesOf(p)[0].section;
  const shot = addTake(p, { source: 'record', fromSec: start, durationSec: end - start, scene: 0, sync: 'audio' });
  const take = shot.takes[0];
  return { ...wrapHook({ ...shot, takes: [{ ...take, review: { verdict: 'good', note: 'n', fix: 'Chin up a little' } as never }] }, take.id), title, createdAt: at };
};

describe('what the director remembers', () => {
  it('knows the videos they made together, what to do better, and when it was', () => {
    const p = hook();
    expect(pastVideo(p)).toMatchObject({ id: p.id, title: 'Big Keefing', kind: 'hook', fix: 'Chin up a little' });
    const saved = { ...p, exportState: { ...p.exportState, saved: NOW } };
    const k = known(withVideos(NOTHING, [saved]), { now: NOW, name: 'Avery' })!;
    expect(k).toEqual({ name: 'Avery', videos: [{ title: 'Big Keefing', kind: 'hook', when: 'yesterday', saved: true, fix: 'Chin up a little' }], notes: [] });
    // The one they're on isn't news, an idea with nothing shot isn't a video, and the samples were never theirs.
    expect(known(withVideos(NOTHING, [p]), { now: NOW, except: p.id })).toBeUndefined();
    expect(pastVideo({ ...p, takes: [], versions: undefined })).toBeUndefined();
    expect(pastVideo({ ...p, isSample: true })).toBeUndefined();
  });

  it('keeps what they said once, the newest first, and what they go by', () => {
    let m = remember(NOTHING, { name: ' Avery ', note: 'Shoots in his  basement.' }, NOW - 5000);
    m = remember(m, { note: 'shoots in his basement' }, NOW - 4000);
    m = remember(m, { note: 'Working on a tape for spring' }, NOW);
    expect(m.notes.map((n) => n.text)).toEqual(['Working on a tape for spring', 'shoots in his basement']);
    expect(known(m, { now: NOW, name: 'Somebody' })).toEqual({ name: 'Avery', videos: [], notes: ['Working on a tape for spring', 'shoots in his basement'] });
    expect(remember(m, { name: '', note: '  ' }, NOW).notes).toHaveLength(2);
    for (let i = 0; i < 60; i++) m = remember(m, { note: `Thing ${i}` }, NOW + i);
    expect(m.notes.length).toBeLessThanOrEqual(20);
    expect(m.notes[0].text).toBe('Thing 59');
  });

  it('puts two devices together, and the newer word wins', () => {
    const phone = remember(NOTHING, { name: 'Ave', note: 'Likes it dark' }, NOW - 1000);
    const laptop = remember(NOTHING, { name: 'Avery', note: 'Drives a red box Chevy' }, NOW);
    for (const both of [mergeMemory(phone, laptop), mergeMemory(laptop, phone)]) {
      expect(both.name).toBe('Avery');
      expect(both.notes.map((n) => n.text)).toEqual(['Drives a red box Chevy', 'Likes it dark']);
    }
    expect(mergeMemory(phone, NOTHING)).toEqual(phone);
  });

  it("forgets one thing, or all of it, and nothing brings it back", () => {
    const p = hook();
    const old = withVideos(remember(NOTHING, { name: 'Avery', note: 'Likes it dark' }, NOW - 1000), [p]);
    const without = forget(old, old.notes[0].id, NOW);
    expect(shownMemory(without).notes).toEqual([]);
    // Another device still has it: it stays gone.
    expect(shownMemory(mergeMemory(without, old)).notes).toEqual([]);
    const noVideo = forget(old, p.id, NOW);
    expect(shownMemory(withVideos(noVideo, [p])).videos).toEqual([]);
    const clear = forgetAll(NOW);
    expect(known(withVideos(mergeMemory(old, clear), [p]), { now: NOW })).toBeUndefined();
    // From here on it can learn again.
    expect(known(remember(mergeMemory(old, clear) as Memory, { note: 'Back at it' }, NOW + 5), { now: NOW + 5 })!.notes).toEqual(['Back at it']);
  });

  it('says how long ago the way people do', () => {
    const said = (days: number) => ago(NOW - days * DAY, NOW);
    expect([0, 1, 3, 8, 20, 45, 100, 400, 900].map(said)).toEqual(['earlier today', 'yesterday', '3 days ago', 'last week', '2 weeks ago', 'last month', '3 months ago', 'last year', '2 years ago']);
    // Last night is yesterday, however few hours it's been.
    expect(ago(new Date(2026, 11, 27, 23, 50).getTime(), new Date(2026, 11, 28, 0, 10).getTime())).toBe('yesterday');
    expect(ago(NOW + 5000, NOW)).toBe('earlier today');
  });
});

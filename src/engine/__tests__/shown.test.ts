import { describe, expect, it } from 'vitest';

import { watchLink } from '../../../server/src/watch.mjs';
import { createProject } from '../actions';
import { lockPlan } from '../brief';
import { planNotesFor, planReady, planSoFar, writePlan } from '../planTalk';
import { addMyIdea, composeBrief, pitchIdeas, setInspiration } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { cantWatch, linkOf, pickFromIt, putAway, settleShown, setWants, shownFor, showVideo, videoMissed, videoOpened, videoWatched, wantsIt } from '../shown';
import { summarize } from '../summary';
import type { Project } from '../types';

// A video they show their director while they plan: what can be watched, what came out of it, and how what
// they want from it gets into the plan and from there into the video.

const fresh = (): Project => createProject({ song: { ...songFromDemo(DEMO_TRACKS[0]), analyzed: true }, formats: ['9:16'], path: 'ai' });
const URL_ = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const OUT = {
  title: 'Night Drive (Official Video)',
  by: 'Somebody',
  plays: true,
  saw: ['It opens on a slow walk to the camera', 'One take, no cuts till the hook'],
  hits: 'Nobody cuts away from him, so you can’t either.',
  picks: [
    { label: 'One take, no cuts', why: 'You walk your hallway and never look away.' },
    { label: 'Red light behind you', why: 'A lamp with a red shirt over it does it.' },
  ],
};
const showing = (p = fresh()) => showVideo(p, { from: 'link', url: URL_, wide: true });
const watched = (p = showing()) => videoWatched(p, p.shown!.id, OUT);

describe('what can be watched', () => {
  const GOOD = [
    URL_,
    'http://youtube.com/watch?v=dQw4w9WgXcQ&list=PL1',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
    'youtu.be/dQw4w9WgXcQ',
    'yo this one right here https://youtu.be/dQw4w9WgXcQ is what I mean',
  ];
  const BAD = ['https://www.instagram.com/share/HzaH0oKfu', 'https://vm.tiktok.com/ZMabc/', 'https://x.com/a/status/1', 'https://example.com/v.mp4', 'https://www.youtube.com/@somebody', 'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://evil.test/youtu.be/dQw4w9WgXcQ', 'call me', ''];

  it('is any address of one video, however it was shared', () => {
    for (const text of GOOD) expect(linkOf(text), text).toEqual({ can: true, id: 'dQw4w9WgXcQ', url: URL_ });
    for (const text of BAD) expect(linkOf(text)?.can ?? false, text).toBe(false);
  });

  it('is the same to the app and to the studio', () => {
    for (const text of GOOD) expect(watchLink(text)?.url, text).toBe(URL_);
    for (const text of BAD.filter((x) => !x.startsWith('https://evil.test'))) expect(watchLink(text), text).toBeUndefined();
  });

  it('says whose door is closed, and the way around it', () => {
    const insta = linkOf('https://www.instagram.com/reel/abc/')!;
    expect(insta).toEqual({ can: false, where: 'Instagram' });
    expect(cantWatch(insta as { where?: string })).toMatch(/^Instagram doesn't let your director in\. Save the video or screen record it/);
    expect(cantWatch(linkOf('https://example.com/v.mp4') as { where?: string })).toMatch(/^Your director can't open that one\./);
    expect(linkOf('no link here')).toBeUndefined();
  });
});

describe('showing it', () => {
  it('is being watched, then it is what the director saw', () => {
    const p = showing();
    expect(p.shown).toMatchObject({ from: 'link', url: URL_, watching: true });
    expect(shownFor(p)).toEqual({ watching: true });
    const open = videoOpened(p, p.shown!.id, { thumb: 'data:x', wide: false });
    expect(open.shown).toMatchObject({ thumb: 'data:x', wide: false, watching: true });
    const w = watched(open);
    expect(w.shown).toMatchObject({ ...OUT, watching: undefined });
    expect(shownFor(w)).toMatchObject({ from: 'link', title: OUT.title, saw: OUT.saw, hits: OUT.hits, offered: ['One take, no cuts', 'Red light behind you'] });
    // The director's told all of that, and nothing about where it's kept.
    expect(summarize(w)).toMatchObject({ shown: { hits: OUT.hits } });
    expect(JSON.stringify(summarize(w))).not.toContain('data:x');
  });

  it('only counts for the one that is up', () => {
    const one = showing();
    const two = showVideo(one, { from: 'clip' });
    expect(two.shown!.id).not.toBe(one.shown!.id);
    expect(videoWatched(two, one.shown!.id, OUT)).toBe(two);
    expect(videoMissed(two, one.shown!.id, 'no')).toBe(two);
    expect(videoOpened(two, one.shown!.id, { wide: true })).toBe(two);
  });

  it("one that wouldn't open says why, and the director doesn't pretend to have seen it", () => {
    const p = showing();
    const missed = videoMissed(p, p.shown!.id, "That one's private.");
    expect(missed.shown).toMatchObject({ error: "That one's private.", watching: undefined });
    expect(shownFor(missed)).toBeUndefined();
    // The page closed in the middle: nothing is left spinning.
    expect(settleShown(p).shown).toMatchObject({ watching: undefined, error: expect.stringMatching(/Show me again/) });
    expect(settleShown(watched()).shown).toEqual(watched().shown && expect.objectContaining({ hits: OUT.hits }));
  });

  it('takes the place of an idea made from the bare link, and leaves the others', () => {
    const before = setInspiration(addMyIdea(pitchIdeas(fresh()), 'Me on the roof at sunrise'), 'https://example.com/v');
    expect(before.planIdeas!.some((i) => i.source === 'inspiration')).toBe(true);
    const p = showing(before);
    expect(p.planIdeas!.map((i) => i.source)).not.toContain('inspiration');
    expect(p.planIdeas).toHaveLength(before.planIdeas!.length - 1);
    expect(p.inspiration).toBe(URL_);
  });
});

describe('what they want from it', () => {
  it('goes in and out of the plan with a tap', () => {
    let p = pickFromIt(watched(), 'One take, no cuts');
    p = pickFromIt(p, 'Red light behind you');
    expect(p.wants).toEqual(['One take, no cuts', 'Red light behind you']);
    expect(wantsIt(p, 'one take, NO cuts')).toBe(true);
    p = pickFromIt(p, 'one take, no cuts');
    expect(p.wants).toEqual(['Red light behind you']);
    expect(pickFromIt(p, 'Red light behind you').wants).toBeUndefined();
  });

  it('is written down by the director the same way, all of it every time', () => {
    const p = writePlan(watched(), { feel: ['One take, no cuts', ' one take,  no cuts ', 'Close on the face', ''] });
    expect(p.wants).toEqual(['One take, no cuts', 'Close on the face']);
    expect(writePlan(p, { about: 'Coming up' }).wants).toEqual(p.wants);
    expect(writePlan(p, { feel: [] }).wants).toBeUndefined();
    expect(setWants(p, Array.from({ length: 12 }, (_, i) => `Thing ${i} ${'x'.repeat(80)}`)).wants).toHaveLength(6);
    for (const w of setWants(p, ['y'.repeat(200)]).wants!) expect(w.length).toBeLessThanOrEqual(60);
  });

  it('shows in the plan once there is a video to want something from, and never holds the plan up', () => {
    expect(planSoFar(fresh()).map((x) => x.id)).not.toContain('feel');
    const item = (p: Project) => planSoFar(p).find((x) => x.id === 'feel');
    expect(item(watched())).toMatchObject({ value: undefined, needed: false });
    const p = pickFromIt(watched(), 'One take, no cuts');
    expect(item(p)).toMatchObject({ label: 'From the video', value: 'One take, no cuts' });
    expect(planNotesFor(p)).toMatchObject({ has: { feel: ['One take, no cuts'] } });
    const ready = writePlan(watched(), { make: 'music', where: 'real', part: 'snippet', seconds: 20, about: 'Coming up' });
    expect(planReady(ready)).toBe(true);
  });

  it('is in the brief as a feel, never as shots to copy, and stays when the video is taken off', () => {
    const p = pickFromIt(watched(), 'One take, no cuts');
    expect(composeBrief(p)).toContain('they want the feel of this, never its shots: One take, no cuts.');
    expect(composeBrief(p)).not.toContain(URL_);
    const off = putAway(p);
    expect(off.shown).toBeUndefined();
    expect(off.inspiration).toBeUndefined();
    expect(off.wants).toEqual(['One take, no cuts']);
    expect(putAway(off)).toBe(off);
    expect(summarize(off)).toMatchObject({ wants: ['One take, no cuts'] });
  });

  it('is settled once the plan is locked', () => {
    const p = writePlan(pickFromIt(watched(), 'One take, no cuts'), { make: 'music', where: 'real', part: 'snippet', seconds: 20, about: 'Coming up' });
    const locked = lockPlan(p, { brief: composeBrief(p), length: 'snippet' });
    expect(locked.planApproved).toBe(true);
    for (const change of [(x: Project) => showVideo(x, { from: 'clip' }), putAway, (x: Project) => setWants(x, ['Else']), (x: Project) => writePlan(x, { feel: ['Else'] })]) expect(change(locked)).toBe(locked);
    expect(summarize(locked).shown).toBeUndefined();
  });
});

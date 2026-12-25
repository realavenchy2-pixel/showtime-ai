import { describe, expect, it } from 'vitest';

import { addTake, buildCut, createProject, finishShooting, moveVideo, pickPart, removeTake, settle, videoRange } from '../actions';
import { lockPlan } from '../brief';
import { isSceneLocked, lockScene, scenesOf, setSceneShot, suggestedShot, takesFor } from '../production';
import { quickBrief, quickSetup } from '../quickstart';
import { DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import { endFor, homePart, latestStart, MIN_TAKE_SEC, onBeat, partNote, settleEnd, settleStart, startPresets, startsVideo } from '../takePart';
import type { Project } from '../types';

/** A quick-start video: the director picked the strongest 30 seconds, so it doesn't open at 0:00. */
function planned(from = 42): Project {
  const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
  let p = settle(createProject({ song, formats: ['9:16', '16:9'], path: 'ai', approveEachStep: false }));
  p = quickSetup(p, 'real');
  p = pickPart(p, 'snippet', { start: from, end: from + 36 });
  return lockPlan(p, { brief: quickBrief(p), length: 'snippet', places: '' });
}

function shoot(p: Project, scene: number, start: number, end: number): Project {
  return addTake(p, { source: 'record', fromSec: start, durationSec: end - start, scene, mediaId: 'm' });
}

describe('where the first take starts', () => {
  it('opens on the plan, and the top of the song is really 0:00', () => {
    const p = planned();
    expect(startsVideo(p, 0)).toBe(true);
    expect(homePart(p, 0).start).toBeCloseTo(videoRange(p).start, 2);
    const presets = startPresets(p, 0, homePart(p, 0).start);
    expect(presets[0]).toMatchObject({ id: 'plan', label: "Director's pick" });
    expect(presets.find((x) => x.id === 'song')).toMatchObject({ label: 'Top of the song', at: 0 });
  });

  it('sliding the song moves the whole video there, with the same scenes and places', () => {
    const p = planned();
    const before = scenesOf(p);
    const length = videoRange(p).end - videoRange(p).start;
    const moved = moveVideo(p, 0);
    expect(videoRange(moved).start).toBe(0);
    expect(videoRange(moved).end - videoRange(moved).start).toBeCloseTo(length, 2);
    expect(scenesOf(moved).map((s) => s.look?.prompt)).toEqual(before.map((s) => s.look?.prompt));
    expect(scenesOf(moved)[0].section.start).toBe(0);
    expect(moved.guides).toEqual(p.guides);
    expect(homePart(moved, 0).start).toBe(0);
  });

  it('a snippet keeps its length however far the song slides', () => {
    const p = planned();
    const dur = p.song!.durationSec;
    const length = videoRange(p).end - videoRange(p).start;
    const late = moveVideo(p, dur);
    expect(videoRange(late).end).toBeCloseTo(dur, 2);
    expect(videoRange(late).end - videoRange(late).start).toBeCloseTo(length, 2);
    expect(latestStart(p, 0)).toBeCloseTo(dur - length, 2);
  });

  it('stops moving the video once a take is in', () => {
    const p = planned();
    const home = homePart(p, 0);
    const shot = shoot(p, 0, home.start, home.end);
    expect(moveVideo(shot, 0)).toBe(shot);
    expect(startsVideo(shot, 0)).toBe(false);
  });

  it('a full song that starts later has scenes and set guides to match', () => {
    const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
    let p = settle(createProject({ song, formats: ['16:9'], path: 'ai', approveEachStep: false }));
    p = pickPart(quickSetup(p, 'real'), 'full', { start: 0, end: song.durationSec });
    p = lockPlan(p, { brief: 'plan it', length: 'full', places: '' });
    const moved = moveVideo(p, song.durationSec / 2);
    expect(videoRange(moved).end).toBeCloseTo(song.durationSec, 1);
    expect(scenesOf(moved).length).toBeLessThan(scenesOf(p).length);
    expect(moved.guides?.length).toBe(scenesOf(moved).length);
    expect(scenesOf(moved).every((s) => !!s.look)).toBe(true);
  });
});

describe('the bars', () => {
  it('snap to the beat and never leave the song', () => {
    const p = planned();
    const song = p.song!;
    const beat = 60 / song.bpm;
    const t = onBeat(song, 20.13);
    const beats = (t - song.downbeatSec) / beat;
    expect(Math.abs(beats - Math.round(beats))).toBeLessThan(0.01);
    expect(onBeat(song, 0.05)).toBe(0);
    expect(settleStart(p, 1, -5)).toBe(0);
    expect(settleEnd(p, 10, song.durationSec + 9)).toBeCloseTo(song.durationSec, 2);
    expect(settleEnd(p, 10, 3)).toBeCloseTo(10 + MIN_TAKE_SEC, 2);
  });

  it('an early start runs up into the scene, a start past it keeps the usual length', () => {
    let p = planned();
    const one = homePart(p, 0);
    p = shoot(p, 0, one.start, one.end);
    const two = homePart(p, 1);
    expect(endFor(p, 1, two.start - 6)).toBeCloseTo(two.end, 2);
    expect(endFor(p, 1, two.end + 5)).toBeCloseTo(Math.min(p.song!.durationSec, two.end + 5 + (two.end - two.start)), 2);
    // An end the artist set stays while it leaves a take.
    expect(endFor(p, 1, two.start, two.start + 8)).toBeCloseTo(two.start + 8, 2);
    expect(endFor(p, 1, two.start + 7, two.start + 8)).toBeCloseTo(two.end, 2);
  });

  it('says when a take misses its scene, stops short of it, or runs through the next one', () => {
    let p = planned();
    const one = homePart(p, 0);
    p = shoot(p, 0, one.start, one.end);
    const two = homePart(p, 1);
    expect(partNote(p, 1, two)).toBeUndefined();
    expect(partNote(p, 1, { start: 0, end: 10 })).toMatch(/misses scene 2/);
    expect(partNote(p, 1, { start: two.start, end: two.start + 6 })).toMatch(/B-roll carries the rest/);
    expect(partNote(p, 0, { start: one.start, end: two.end })).toMatch(/Runs through scene 2 too/);
  });

  it('presets for a later scene: its top, a run-up, and the top of the song', () => {
    let p = planned();
    const one = homePart(p, 0);
    p = shoot(p, 0, one.start, one.end);
    const presets = startPresets(p, 1);
    expect(presets.map((x) => x.id)).toEqual(['plan', 'early', 'song']);
    expect(presets[0].label).toBe('Top of scene 2');
    expect(presets[1].at).toBeLessThan(presets[0].at);
    expect(presets[2].at).toBe(0);
  });
});

describe('takes that wander', () => {
  it('one long take carries the scene after it, until that scene has its own', () => {
    let p = planned();
    const one = homePart(p, 0);
    const two = homePart(p, 1);
    p = shoot(p, 0, one.start, two.end);
    expect(takesFor(p, 0)).toHaveLength(1);
    expect(takesFor(p, 1)).toHaveLength(1);
    p = lockScene(lockScene(p, 0), 1);
    expect(isSceneLocked(p, 1)).toBe(true);
    expect(buildCut(p).every((s) => s.takeId)).toBe(true);
    const again = shoot(p, 1, two.start, two.end);
    expect(takesFor(again, 1)).toHaveLength(1);
    expect(takesFor(again, 1)[0].scene).toBe(1);
  });

  it('files a take under the scene it really covers', () => {
    let p = planned();
    const one = homePart(p, 0);
    const two = homePart(p, 1);
    p = shoot(p, 0, one.start, one.end);
    p = shoot(p, 0, two.start, two.end);
    expect(p.takes[1].scene).toBe(1);
    expect(p.messages.at(-1)?.text).toMatch(/filed it there/);
  });

  it('a run-up before the scene still cuts on the scene', () => {
    let p = planned();
    const one = homePart(p, 0);
    const two = homePart(p, 1);
    p = shoot(p, 0, one.start, one.end);
    p = shoot(p, 1, two.start - 6, two.end);
    expect(p.takes[1].scene).toBe(1);
    expect(buildCut(p).every((s) => s.takeId)).toBe(true);
  });

  it('removing the last take of a locked scene unlocks it, and wrapping clears the retake order', () => {
    let p = planned();
    const one = homePart(p, 0);
    p = lockScene(shoot(p, 0, one.start, one.end), 0);
    const gone = removeTake(p, p.takes[0].id);
    expect(isSceneLocked(gone, 0)).toBe(false);
    const wrapped = finishShooting({ ...p, retakeOrder: [1, 0] });
    expect(wrapped.retakeOrder).toBeUndefined();
  });
});

describe('close or wide, the artist picks', () => {
  it('keeps the suggestion marked after a different pick, and going back to it is the director\'s call again', () => {
    const p = planned();
    const first = suggestedShot(p, 0)!;
    const other = first.framing === 'close' ? 'wide' : 'close';
    const mine = setSceneShot(p, 0, other, { by: 'artist' });
    expect(mine.guides![0].framing).toBe(other);
    expect(suggestedShot(mine, 0)).toEqual(first);
    const third = setSceneShot(mine, 0, 'medium', { by: 'artist' });
    expect(suggestedShot(third, 0)).toEqual(first);
    const back = setSceneShot(third, 0, first.framing, { by: 'artist' });
    expect(back.guides![0].framing).toBe(first.framing);
    expect(back.guides![0].why).toBe(first.why);
    expect(back.guides![0].by).toBe('director');
  });

  it('a vertical video tells the artist to hold the phone upright', () => {
    const p = planned();
    expect(p.formats[0]).toBe('9:16');
    expect(p.guides![0].upright).toBe(true);
    expect(p.guides![0].steps[0]).toMatch(/upright/);
  });
});

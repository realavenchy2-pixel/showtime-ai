import { describe, expect, it } from 'vitest';

import { addTake, approvePlan, choosePart, createProject, partOpen, setFormat, snippetRange, videoLength, videoRange } from '../actions';
import { applyCommand } from '../agent';
import { planSoFar, writePlan } from '../planTalk';
import { scenesOf, setBackgrounds } from '../production';
import { withScenes } from '../samples';
import type { Project, Song } from '../types';

// Which part of the song: slid, typed or said, any time before the first take.

const song: Song = withScenes({ id: 's', title: 'Mine', durationSec: 145.8, bpm: 79, downbeatSec: 10.6, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a' });
const band = (): Project => setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'band', preset: 'bar' });
const locked = (p = band()): Project => approvePlan(setBackgrounds(choosePart(p, 'snippet', snippetRange(song, 32, 15)), 'real'));

describe('the part of the song', () => {
  it('is an answer in the plan while the plan is open', () => {
    const p = choosePart(band(), 'snippet', snippetRange(song, 32, 15));
    expect(videoRange(p).start).toBe(32);
    expect(videoRange(p).end).toBeCloseTo(47.2, 1);
    expect(p.partPicked).toBe(true);
    expect(planSoFar(p).find((x) => x.id === 'part')?.value).toBe('0:32 to 0:47');
    // All of it, and back.
    const full = choosePart(p, 'full', { start: 0, end: song.durationSec });
    expect(videoLength(full)).toBe('full');
    expect(videoRange(full)).toEqual({ start: 0, end: song.durationSec });
  });

  it('moves the whole plan after it locks, longer or shorter too', () => {
    const p = locked();
    expect(p.planApproved).toBe(true);
    const moved = choosePart(p, 'snippet', snippetRange(song, 10.6, 15));
    expect(videoRange(moved).start).toBe(10.6);
    expect(scenesOf(moved)).toHaveLength(1);
    expect(scenesOf(moved)[0].section.start).toBeCloseTo(10.6, 2);
    expect(moved.guides).toHaveLength(1);
    expect(moved.format).toEqual(p.format);
    const longer = choosePart(p, 'snippet', snippetRange(song, 10.6, 30));
    expect(videoRange(longer).end - videoRange(longer).start).toBeCloseTo(30.4, 1);
    expect(choosePart(p, 'snippet', videoRange(p))).toBe(p);
  });

  it('gives a music video as many scenes and set guides as the new part has', () => {
    const music = approvePlan(setBackgrounds(choosePart(createProject({ song, formats: ['9:16'], path: 'ai' }), 'snippet', snippetRange(song, 10.6, 30)), 'real'));
    const longer = choosePart(music, 'snippet', snippetRange(song, 10.6, 60));
    expect(scenesOf(longer).length).toBeGreaterThan(scenesOf(music).length);
    expect(longer.guides).toHaveLength(scenesOf(longer).length);
  });

  it('stays put once something is shot to it', () => {
    const p = locked();
    const { start, end } = videoRange(p);
    const shot = addTake(p, { source: 'record', scene: 0, fromSec: start, durationSec: end - start, fps: 30, mediaId: 'm' });
    expect(partOpen(shot)).toBe(false);
    expect(choosePart(shot, 'snippet', snippetRange(song, 10.6, 15))).toBe(shot);
    expect(applyCommand(shot, { type: 'setPart', from: 10 })).toMatchObject({ ok: false, note: expect.stringMatching(/shot this part/) });
  });

  it('goes where they said it, before the plan locks and after', () => {
    expect(videoRange(writePlan(band(), { from: 10.6, seconds: 15 })).start).toBe(10.6);
    const said = applyCommand(locked(), { type: 'setPart', from: 72 });
    expect(said.ok).toBe(true);
    expect(videoRange(said.project).start).toBe(72);
    expect(videoRange(said.project).end).toBeCloseTo(87.2, 1);
    expect(said.note).toBe("It's 1:12 to 1:27 now.");
    expect(videoRange(applyCommand(locked(), { type: 'setPart', seconds: 30 }).project).end).toBeCloseTo(62.4, 1);
  });
});

import { describe, expect, it } from 'vitest';

import { addTake, buildEdit, createProject, exportVideo, finishShooting, lockEdit, setAutonomy, settle, videoRange } from '../actions';
import { settleAuto } from '../agent';
import { lockPlan } from '../brief';
import { cleanTitle, dropEdit, droppedEdits, editFileName, keepEdit, named, rawTitle, renameEdit, renameVersion, revealPlans, titleFromFile } from '../edits';
import { scenesOf } from '../production';
import { barSec, DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import type { Project } from '../types';
import { hasSaved, versionSlug, versionTitle } from '../versions';

/** Shot where they are, one take that runs the whole snippet, cut, edited and exported. */
function finished(): Project {
  const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
  let p = setAutonomy(lockPlan(settle(createProject({ song, formats: ['9:16'] })), { brief: 'My garage, then the roof', length: 'snippet' }), 'ask');
  p = addTake(p, { source: 'record', fromSec: 16, durationSec: 60, mediaId: 'take-1' });
  p = settleAuto(finishShooting(p));
  p = settle(buildEdit(p));
  return settle(exportVideo(lockEdit(p)));
}

describe('titles', () => {
  it('every clip gets one, no two the same, and they can call it what they want', () => {
    let p = finished();
    p = keepEdit(p, { kind: 'reveal', mediaId: 'm1', extension: 'mp4', seconds: 13 }, 1);
    p = keepEdit(p, { kind: 'reveal', mediaId: 'm2', extension: 'mp4', seconds: 13 }, 2);
    p = keepEdit(p, { kind: 'behind', mediaId: 'm3', extension: 'mp4', seconds: 15 }, 3);
    expect(p.edits!.map((e) => e.title)).toEqual(['Raw to finished', 'Raw to finished 2', 'How we shot it']);
    p = renameEdit(p, p.edits![1].id, '  App   promo\n ');
    expect(p.edits![1].title).toBe('App promo');
    // Emptied by accident: it keeps the one it had.
    expect(renameEdit(p, p.edits![1].id, '   ')).toBe(p);
    const after = dropEdit(p, p.edits![0].id);
    expect(after.edits!.map((e) => e.title)).toEqual(['App promo', 'How we shot it']);
    expect(droppedEdits(p, after)).toEqual(['m1']);
    expect(droppedEdits(p, undefined)).toEqual(['m1', 'm2', 'm3']);
  });

  it('keeps the last eighteen and says which files can go', () => {
    let p = finished();
    for (let i = 0; i < 20; i++) p = keepEdit(p, { kind: 'reveal', mediaId: `m${i}`, extension: 'mp4', seconds: 13 }, i);
    expect(p.edits).toHaveLength(18);
    expect(p.edits![0].mediaId).toBe('m2');
  });

  it('name the final edit and its files too, and clearing it goes back to the number', () => {
    let p = finished();
    const id = p.versions![0].id;
    expect(versionTitle(p.versions![0])).toBe('v1 · Snippet');
    p = renameVersion(p, id, 'The one for IG');
    expect(versionTitle(p.versions![0])).toBe('The one for IG');
    expect(versionSlug(p.title, p.versions![0])).toBe('out-the-mud-the-one-for-ig');
    p = renameVersion(p, id, '');
    expect(versionTitle(p.versions![0])).toBe('v1 · Snippet');
    expect(versionSlug(p.title, p.versions![0])).toBe('out-the-mud-v1-snippet');
  });

  it('file names are plain, in any language, and never repeat the song', () => {
    expect(editFileName({ title: "Ain't Me" }, 'Raw to finished', 'mp4')).toBe('aint-me-raw-to-finished.mp4');
    expect(editFileName({ title: 'Keef' }, 'Keef promo!!', 'mp4')).toBe('keef-promo.mp4');
    expect(editFileName({ title: 'Corazón' }, 'Versión 2 / final', 'mp4')).toBe('corazon-version-2-final.mp4');
    expect(editFileName({ title: '???' }, '...', 'mp4')).toBe('showtime.mp4');
    expect(cleanTitle('x'.repeat(200))).toHaveLength(60);
  });

  it('a raw take is called by its scene and take', () => {
    const p = finished();
    expect(rawTitle(p, { ...p.takes[0], scene: 1 })).toBe('Scene 2, take 0, raw');
    const two: Project = { ...p, takes: [{ ...p.takes[0], id: 'a', scene: 1 }, { ...p.takes[0], id: 'b', scene: 0 }, { ...p.takes[0], id: 'c', scene: 1 }] };
    expect(two.takes.map((t) => rawTitle(two, t))).toEqual(['Scene 2, take 1, raw', 'Scene 1, take 1, raw', 'Scene 2, take 2, raw']);
    expect(rawTitle(p, { ...p.takes[0], scene: undefined, label: 'Wide take' })).toBe('Wide take, raw');
  });
});

describe('a first video of their own', () => {
  it("counts once it's exported, and a sample that came finished never does", () => {
    const done = finished();
    expect(hasSaved([])).toBe(false);
    expect(hasSaved([{ ...done, versions: undefined }, { ...done, versions: [] }])).toBe(false);
    expect(hasSaved([{ ...done, isSample: true }])).toBe(false);
    expect(hasSaved([{ ...done, isSample: true }, done])).toBe(true);
  });
});

describe('raw to finished', () => {
  const p = finished();
  const bar = barSec(p.song!.bpm);
  const onBar = (t: number) => Math.abs((t - p.song!.downbeatSec) / bar - Math.round((t - p.song!.downbeatSec) / bar));

  it('waits for a finished video', () => {
    expect(revealPlans({ ...p, versions: [] })).toEqual({});
  });

  it('flashes on a downbeat, out of a take that was rolling the whole way in', () => {
    const { one } = revealPlans(p);
    const range = videoRange(p);
    expect(one!.raw).toHaveLength(1);
    const [raw] = one!.raw;
    expect(raw.takeId).toBe(p.takes[0].id);
    expect(raw.start).toBe(one!.start);
    expect(onBar(raw.end)).toBeLessThan(0.01);
    expect(raw.end - raw.start).toBeGreaterThan(2);
    expect(one!.start).toBeGreaterThanOrEqual(range.start - 0.01);
    expect(one!.end).toBeLessThanOrEqual(range.end + 0.01);
    // More of the finished video than of the raw.
    expect(one!.end - raw.end).toBeGreaterThan(raw.end - raw.start);
  });

  it('lands where the background changes, when there is a switched part', () => {
    const range = videoRange(p);
    const from = range.start + (range.end - range.start) * 0.6;
    const switched: Project = { ...p, shots: [{ ...({} as Project['shots'][number]), id: 's', takeId: p.takes[0].id, start: from, end: range.end, status: 'approved', renderUrl: 'https://files.test/s.mp4' }] };
    expect(revealPlans(switched).one!.raw[0].end).toBeGreaterThanOrEqual(from - 0.01);
  });

  it('can do it at the top of every scene', () => {
    const { each } = revealPlans(p);
    const scenes = scenesOf(p);
    expect(scenes.length).toBeGreaterThan(1);
    expect(each!.raw).toHaveLength(scenes.length);
    each!.raw.forEach((r, i) => {
      expect(r.start).toBeCloseTo(Math.max(videoRange(p).start, scenes[i].section.start), 2);
      expect(r.end - r.start).toBeGreaterThan(0.3);
      expect(r.end - r.start).toBeLessThan((scenes[i].section.end - scenes[i].section.start) / 2);
    });
    expect(each!.end - each!.start).toBeLessThanOrEqual(45.01);
  });

  it('has nothing raw to show for a part no take covers', () => {
    expect(revealPlans({ ...p, takes: [{ ...p.takes[0], mediaId: undefined }] })).toEqual({ one: undefined, each: undefined });
  });
});

describe('a title from a file', () => {
  it('drops which bounce it was, and never the title itself', () => {
    const titles: [string, string][] = [
      ['Big_Keefing_V2.mp3', 'Big Keefing'],
      ['Big Keefing (Final Mix) v3.wav', 'Big Keefing'],
      ['Broke Lil Thing - mastered.m4a', 'Broke Lil Thing'],
      ['run it up 140bpm.mp3', 'run it up'],
      ['Demo.mp3', 'Demo'],
      ['V2.mp3', 'V2'],
      ['The Final.mp3', 'The Final'],
      ['Mask Off (feat. Somebody).mp3', 'Mask Off (feat. Somebody)'],
      ['1999.mp3', '1999'],
      ['.mp3', 'Untitled'],
    ];
    for (const [file, title] of titles) expect(titleFromFile(file)).toBe(title);
  });

  it("never takes what a camera or an app called the file for the song's name", () => {
    const nobodys = ['IMG_1234.MOV', 'IMG_E4021.mov', 'VID_20261230_103045.mp4', 'PXL_20261230_103045123.mp4', 'ScreenRecording_12-30-2026 10-30-45_1.mov', 'RPReplay_Final1735578645.mp4', 'New Recording 12.m4a', 'trim.4A2B0C11-77D2.MOV', '3F2504E0-4F89-11D3-9A0C-0305E82C3301.mov', '20261230_103045.mp4', 'WhatsApp Video 2026-12-30 at 10.30.45 AM.mp4', 'video (3).mp4', 'untitled.wav'];
    for (const file of nobodys) expect([file, titleFromFile(file)]).toEqual([file, 'Untitled']);
    const songs: [string, string][] = [['Video.mp3', 'Video'], ['Recording Artist.mp3', 'Recording Artist'], ['1999.mp3', '1999'], ['808.wav', '808'], ['Clip On.mp3', 'Clip On'], ['Dead Beef.mp3', 'Dead Beef'], ['Audio Dope.mp3', 'Audio Dope'], ['Mov It.mp3', 'Mov It'], ['Trim 3.mp3', 'Untitled']];
    for (const [file, title] of songs) expect([file, titleFromFile(file)]).toEqual([file, title]);
    // One without a name goes up without one.
    expect(named(titleFromFile('IMG_1234.MOV'))).toBe('');
    expect(named(' Big Keefing ')).toBe('Big Keefing');
  });
});

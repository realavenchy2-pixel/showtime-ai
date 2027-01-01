import { describe, expect, it } from 'vitest';

import { buildEdit, createProject } from '../actions';
import { applyCommand } from '../agent';
import { planFromBrief } from '../brief';
import { CAMERA_LOOKS } from '../cameraLooks';
import { canEditLike, editSaid, setEditWish, shownEditIn } from '../editWish';
import { fillPlan, planNotesFor, planReady, planSoFar, writePlan } from '../planTalk';
import { composeBrief } from '../production';
import { songFromImport, withScenes } from '../samples';
import { putAway, showVideo, videoWatched } from '../shown';
import type { CopiedFx, Project } from '../types';
import { COMMAND_ENUMS } from '../../../server/src/claude.mjs';

// How it's edited is part of the plan: said, tapped, or taken from a video they showed.

const song = withScenes(songFromImport({ audioId: 'a', title: 'I Need', durationSec: 170, bpm: 140, downbeatSec: 0.5, peaks: [], sections: [] }, true));
const fresh = (): Project => createProject({ song: { ...song, analyzed: true }, formats: ['9:16'], path: 'ai' });
const copied: CopiedFx = { title: 'Copied', feel: 'Cool grade, fast cuts', effects: ['punchIn', 'flash'], density: [1, 2], grade: { temp: 0, tint: 0, contrast: 0.5, saturation: 0.5, crush: 0, grain: 0, vignette: 0 }, letterbox: false, cutsPerSec: 1.6 };
const watched = (p: Project, edit?: object) => {
  const on = showVideo(p, { from: 'clip' });
  return videoWatched(on, on.shown!.id, { saw: ['x'], hits: 'y', picks: [{ label: 'One take', why: '' }], ...(edit ? { edit } : {}) } as never);
};

describe('the edit, in the plan', () => {
  it('takes how hard it hits from what they said, and shows it', () => {
    const p = writePlan(fresh(), { hits: 'Unhinged' });
    expect(p.fx.intensity).toBe('Unhinged');
    expect(editSaid(p)).toBe('Wild');
    expect(planSoFar(p).find((x) => x.id === 'edit')?.value).toBe('Wild');
  });

  it('edits like a link they showed, and the plan does not pick over it', () => {
    let p = watched(fresh(), { pack: 'dark', hits: 'Hype' });
    expect(canEditLike(p)).toBe(true);
    p = writePlan(p, { editLike: true });
    expect(p.fx).toMatchObject({ pack: 'dark', intensity: 'Hype' });
    expect(planFromBrief(p, 'melodic and smooth, me on the beach').fx.pack).toBe('dark');
    // How hard they said themselves beats how hard the video hits.
    expect(setEditWish(p, { hits: 'Clean' }).fx).toMatchObject({ pack: 'dark', intensity: 'Clean' });
  });

  it("puts a clip's own edit on when it's measured after they asked", () => {
    let p = setEditWish(watched(fresh(), { pack: 'dark' }), { like: true });
    p = shownEditIn(p, p.shown!.id, { copied });
    expect(p.fx).toMatchObject({ pack: 'copied', copied });
    expect(shownEditIn(p, 'another', { copied })).toBe(p);
    // It's in the plan, so putting the video away doesn't lose it, and it's what gets built.
    expect(buildEdit(putAway(p)).fx.pack).toBe('copied');
  });

  it('lets it go when they change their mind', () => {
    const p = setEditWish(setEditWish(watched(fresh(), { pack: 'dark' }), { like: true }), { like: false });
    expect(p.fx.pack).toBeUndefined();
    expect(p.edit?.like).toBeUndefined();
  });

  it('asks about it, and never holds the plan up for it', () => {
    expect((planNotesFor(fresh())?.stillToAsk as string[]).some((x) => /edited.*nice to have/.test(x))).toBe(true);
  });
});

describe('the camera, out loud', () => {
  it('can be any look there is', () => {
    expect([...COMMAND_ENUMS.camera].sort()).toEqual(CAMERA_LOOKS.map((x) => x.id).sort());
    const p = applyCommand(fresh(), { type: 'setCamera', camera: 'film500t' }).project;
    expect(p.cameraLook).toBe('film500t');
    expect(planSoFar(p).find((x) => x.id === 'camera')?.value).toBe('Film 500T');
  });
});

describe('handing it over', () => {
  it('always leaves a plan that can be locked, and keeps what they did say', () => {
    for (const notes of [{}, { make: 'band' as const }, { make: 'live' as const }, { make: 'snippet' as const }, { about: 'My grandma' }, { from: 20, seconds: 15 }]) {
      const p = fillPlan(writePlan(fresh(), notes));
      expect(planReady(p), JSON.stringify(notes)).toBe(true);
      expect(composeBrief(p)).toBeTruthy();
      if (notes.make) expect(p.format?.mode).toBe(notes.make);
      if (notes.about) expect(p.songAbout).toBe('My grandma');
      if (notes.from) expect(p.range!.start).toBe(20);
    }
    const said = writePlan(fresh(), { make: 'music', part: 'full', where: 'new', about: 'x' });
    expect(fillPlan(said)).toBe(said);
  });
});

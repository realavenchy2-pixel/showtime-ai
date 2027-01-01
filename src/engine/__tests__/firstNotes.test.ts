import { describe, expect, it } from 'vitest';

import { addBrollIdea, addTake, connectLive, createProject, finishJob, exportVideo, generateBroll, setBrollShot, setExportFiles } from '../actions';
import { applyCommand, runAgent } from '../agent';
import { heroIsMe, setAnimeBoard, setAnimeSetup, startAnime } from '../anime';
import { sameShot } from '../broll';
import { history, inFilter, onlyIn } from '../history';
import { keptPage, setUpHook, wrapHook } from '../hook';
import { songFromImport, withScenes } from '../samples';
import { setSpotPhoto, storyboard } from '../storyboard';
import { currentStage } from '../stages';
import { touchUpBroll } from '../touchup';
import { onlyHere, putOnPhone } from '../versions';
import type { LiveCaps, Project } from '../types';

// What came up the first time a real artist ran it on his phone.

const song = (bpm: number) => withScenes(songFromImport({ audioId: 'song-1', title: 'I Need', durationSec: 170, bpm, downbeatSec: 0.5, peaks: [], sections: [] }, true));
const caps = { switch: false, resolutions: [720], maxFrames: 240, maxRefs: 1, model: 'switchx', broll: ['muse'], references: false, director: true, songRead: true } as unknown as LiveCaps;
const hook = (bpm = 140) => setUpHook(connectLive(createProject({ song: song(bpm), formats: ['9:16'], path: 'ai' }), caps), {});
const shoot = (p: Project) => addTake(p, { source: 'record', fromSec: p.range!.start, durationSec: p.range!.end - p.range!.start + 0.6, mediaOffsetSec: 0.3, fps: 24, width: 1080, height: 1920, mediaId: 'take-1', scene: 0 });
const ask = (p: Project, shot: string) => applyCommand(p, { type: 'addBroll', shot });

describe('b-roll on a snippet', () => {
  it('has room for it at any tempo', () => {
    for (const bpm of [66, 70, 84, 95, 120, 140, 165]) {
      let p = ask(hook(bpm), 'A Tesla flying down Lakeshore Drive').project;
      p = ask(p, 'Stacks of cash on a kitchen table').project;
      const mine = p.broll.ideas.filter((i) => i.mine);
      expect(mine.every((i) => i.keep && i.at !== undefined), `${bpm}`).toBe(true);
    }
  });

  it('is the raw take first, then the b-roll they asked for, then the post', () => {
    const asked = ask(hook(), 'A Tesla flying down Lakeshore Drive').project;
    let p = wrapHook(shoot(asked));
    expect(currentStage(p)?.id).toBe('broll');
    expect(keptPage(p)).toBe('broll');
    expect(p.exportState.done).toBe(false);
    p = runAgent(p);
    expect(p.job?.stage).toBe('broll');
    p = runAgent(finishJob(p));
    expect(p.job?.stage).toBe('edit');
    p = runAgent(finishJob(p));
    // Nothing left to press: it's a post.
    expect(p.final.locked).toBe(true);
    expect(p.thenPost).toBeUndefined();
    expect(currentStage(p)?.id).toBe('export');
    expect(p.broll.ideas.find((i) => i.mine)).toMatchObject({ keep: true, status: 'approved' });
  });

  it("is straight to the post when they didn't ask for any", () => {
    const p = wrapHook(shoot(hook()));
    expect(currentStage(p)?.id).toBe('export');
    expect(keptPage(p)).toBe('export');
  });

  it('opens again when they ask for some after', () => {
    const { project, ok } = ask(wrapHook(shoot(hook())), 'A Tesla flying down Lakeshore Drive');
    expect(ok).toBe(true);
    expect(currentStage(project)?.id).toBe('broll');
    expect(project.broll.ideas.find((i) => i.mine)?.keep).toBe(true);
  });

  it('waits for them when they open it themselves', () => {
    const open = runAgent(touchUpBroll(wrapHook(shoot(hook()))));
    expect(currentStage(open)?.id).toBe('broll');
    expect(open.job).toBeUndefined();
    // Two added one after the other, and nothing starts until they press it.
    const two = runAgent(addBrollIdea(runAgent(addBrollIdea(open, 'A Tesla on Lakeshore Drive')), 'Stacks of cash on a table'));
    expect(two.job).toBeUndefined();
    const going = generateBroll(two);
    expect(going.job?.stage).toBe('broll');
    expect(runAgent(finishJob(going)).job?.stage).toBe('edit');
  });

  it('knows the same shot said again', () => {
    const p = ask(ask(hook(), 'A Tesla flying down Lakeshore Drive at night').project, 'A blue Tesla flying down Lakeshore Drive at night').project;
    expect(p.broll.ideas.filter((i) => i.mine).map((i) => i.shot)).toEqual(['A blue Tesla flying down Lakeshore Drive at night']);
    expect(sameShot(p.broll.ideas, 'A Tesla parked in the rain')).toBeUndefined();
  });
});

describe('who it is in the game', () => {
  const game = () => startAnime(createProject({ song: song(140), formats: ['9:16'], path: 'vision' }), { style: 'game' });
  it('can be made them after, with the same story', () => {
    let p = game();
    const n = p.anime!.shots.length;
    p = setAnimeBoard(p, { title: 'Need A New Watch', hero: 'Long dreads with blond tips, tan jacket', world: 'A city', note: '', shots: Array.from({ length: n }, (_, i) => ({ beat: `b${i}`, frame: `frame ${i}`, motion: 'runs' })) as never });
    p = { ...p, anime: { ...p.anime!, begun: true, hero: { ...p.anime!.hero, art: { mediaId: 'old' } }, shots: p.anime!.shots.map((s, i) => ({ ...s, art: { mediaId: `a${i}` } })) } };
    const me = heroIsMe(p, 'selfie', 'my camo hat');
    expect(me.anime!.hero).toMatchObject({ who: 'me', photoId: 'selfie', mine: true, art: undefined });
    expect(me.anime!.hero.look).not.toContain('blond');
    expect(me.anime!.hero.look).toContain('my camo hat');
    expect(me.anime!.shots.map((s) => [s.frame, s.art])).toEqual(p.anime!.shots.map((s) => [s.frame, undefined]));
  });
  it('takes changes by talking until it is drawn', () => {
    const { project } = applyCommand(setAnimeSetup(game(), { picked: true }), { type: 'setGame', ride: 'Blue Tesla', wearing: 'camo hat' });
    expect(project.anime).toMatchObject({ ride: 'Blue Tesla', hero: { asked: 'camo hat', picked: true } });
    expect(applyCommand({ ...project, anime: { ...project.anime!, begun: true } }, { type: 'setGame', ride: 'x' }).ok).toBe(false);
  });
});

describe('the board', () => {
  const looks = (p: Project, patch: object) => ({ ...p, looks: Object.fromEntries(p.song!.sections.map((s) => [s.id, { location: 'custom' as const, prompt: 'The basement', refs: [], ...patch }])) });
  it('shows the real spot for a shot that stays there, and says how each one gets made', () => {
    const p = looks({ ...hook(), scout: { spots: [{ name: 'Basement', what: '', photoId: 'base' }, { name: 'Yard', what: '', photoId: 'yard' }], pitch: '', at: 0 } }, { spot: 'basement' });
    expect(storyboard(p).frames.find((f) => f.kind === 'scene')).toMatchObject({ photo: 'base', how: 'Your own take' });
    const id = p.song!.sections[0].id;
    expect(setSpotPhoto(p, id, 'mine').looks[id].photoId).toBe('mine');
    expect(storyboard(addBrollIdea(p, 'A Tesla on Lakeshore Drive')).frames.find((f) => f.kind === 'cutaway')?.how).toBe('B-roll I make');
  });
  it('swaps what a cutaway shows, until it is made', () => {
    const p = addBrollIdea(hook(), 'A Tesla on Lakeshore Drive');
    const idea = p.broll.ideas.find((i) => i.mine)!;
    expect(setBrollShot(p, idea.id, 'Stacks of cash').broll.ideas.find((i) => i.id === idea.id)).toMatchObject({ shot: 'Stacks of cash', keep: true, at: idea.at });
    expect(setBrollShot({ ...p, broll: { ...p.broll, approved: true } }, idea.id, 'x').broll.ideas.find((i) => i.id === idea.id)?.shot).toBe('A Tesla on Lakeshore Drive');
  });
});

describe('which way it is shot', () => {
  it('goes by what they say, until there is a take', () => {
    const p = createProject({ song: song(140), formats: ['9:16'], path: 'ai' });
    const wide = applyCommand(p, { type: 'setShape', shape: '16:9' }).project;
    expect(wide.formats).toEqual(['16:9']);
    expect(applyCommand(shoot(hook()), { type: 'setShape', shape: '16:9' }).ok).toBe(false);
  });
});

describe('history', () => {
  it('has every video, the newest first, and a filter for each kind', () => {
    const a = { ...hook(), createdAt: 1 };
    const b = { ...startAnime(createProject({ song: song(140), formats: ['9:16'], path: 'vision' }), { style: 'game' }), createdAt: 2 };
    const c = { ...createProject({ song: song(140), formats: ['16:9'], path: 'ai' }), createdAt: 3 };
    expect(history([a, b, c]).map((p) => p.id)).toEqual([c.id, b.id, a.id]);
    expect(history([a, b, c], 'games')).toEqual([b]);
    expect(history([a, b, c], 'snippets')).toEqual([a]);
    expect(history([a, b, c], 'videos')).toEqual([c]);
    expect(inFilter(a, 'finished')).toBe(false);
  });
  it('deletes only what nothing else uses', () => {
    const a = shoot(hook());
    const gone = onlyIn(a, [a, hook()]);
    expect(gone).toContain('take-1');
    expect(gone).not.toContain('song-1');
  });
});

describe('a finished video that is only in the browser', () => {
  it('says so until it is on their phone', () => {
    let p = wrapHook(shoot(hook()));
    p = finishJob(setExportFiles(exportVideo(p), [{ format: '9:16', mediaId: 'done', extension: 'mp4' }] as never));
    expect(onlyHere(p)).toBe(true);
    p = putOnPhone(p, p.versions!.at(-1)!.id);
    expect(onlyHere(p)).toBe(false);
    expect(putOnPhone(p, p.versions!.at(-1)!.id)).toBe(p);
  });
});

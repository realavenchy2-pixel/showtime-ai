import { describe, expect, it } from 'vitest';

import { createProject } from '@/engine/actions';
import { heroDrawn, setAnimeBoard, setAnimeSetup, setAnimeLyrics, shotDrawn, shotMaking, shotMoved, startAnime } from '@/engine/anime';
import { NEUTRAL_GRADE } from '@/engine/fx';
import { setCameraLook } from '@/engine/production';
import { buildSampleProjects } from '@/engine/sampleProjects';
import { DEMO_TRACKS, songFromDemo, withScenes } from '@/engine/samples';
import type { Project } from '@/engine/types';

import { buildComposition, samePicture } from '../composition';

describe('when the picture is drawn again', () => {
  const [mud, , windy] = buildSampleProjects();

  it('is for anything they can see: the camera, a new part, another length', () => {
    expect(samePicture(windy, setCameraLook({ ...windy, final: { ...windy.final, locked: false } }, 'venice'))).toBe(false);
    expect(samePicture(windy, { ...windy, fills: [] })).toBe(false);
    expect(samePicture(windy, { ...windy, range: { start: 4, end: 20 } })).toBe(false);
    expect(samePicture(windy, { ...windy, skipped: ['broll'] })).toBe(false);
  });

  it("isn't for a message, or a shot that's still on its way", () => {
    const quiet: Project = { ...mud, messages: [] };
    expect(samePicture(mud, quiet)).toBe(true);
    expect(samePicture(mud, { ...mud, shots: mud.shots.map((s) => ({ ...s, progress: 0.5 })) })).toBe(true);
    expect(samePicture(mud, { ...mud, shots: mud.shots.map((s) => ({ ...s, renderUrl: 'https://files.test/shot.mp4' })) })).toBe(false);
  });
});

describe('an anime snippet', () => {
  const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
  const started = () => {
    const p = startAnime(createProject({ song, formats: ['9:16'], path: 'vision' }), { seconds: 15 });
    return setAnimeBoard(p, { title: 't', hero: 'h', world: 'w', note: '', shots: p.anime!.shots.map((_, i) => ({ beat: `Beat ${i + 1}`, frame: 'f', motion: 'm', camera: 'c' })) });
  };

  it('plays its clips, its drawings until they move, and says what is coming where there is neither', () => {
    let p = started();
    const [a, b] = p.anime!.shots;
    p = shotDrawn(shotDrawn(p, a.id, { mediaId: 'art-a' }), b.id, { mediaId: 'art-b' });
    p = shotMoved(p, a.id, { mediaId: 'clip-a', url: 'https://x/clip.mp4' });
    const comp = buildComposition(p)!;
    expect(comp.segments).toHaveLength(p.anime!.shots.length);
    expect(comp.startSec).toBe(comp.segments[0].start);
    expect(comp.durationSec).toBe(comp.segments.at(-1)!.end);
    expect(comp.segments[0]).toMatchObject({ kind: 'take', source: { id: 'anime:clip-a', mediaAt: 0 } });
    expect(comp.segments[0].push).toBeUndefined();
    expect(comp.segments[1]).toMatchObject({ kind: 'take', source: { id: 'anime:art-b' }, push: expect.any(Number) });
    expect(comp.segments[2]).toMatchObject({ kind: 'gap', tag: 'SHOT 3', caption: 'Beat 3' });
    expect(comp.sources).toEqual([expect.objectContaining({ mediaId: 'clip-a' }), expect.objectContaining({ mediaId: 'art-b', still: true })]);
    expect(comp.aspect).toBeCloseTo(9 / 16);
  });

  it('keeps the colors it was drawn in, moves on twos, and puts the words on', () => {
    const comp = buildComposition(started())!;
    expect(comp.grade).toEqual(NEUTRAL_GRADE);
    expect(comp.look).toBeUndefined();
    expect(comp.stepFps).toBe(12);
    expect(comp.kineticLyrics).toBe(true);
    expect(comp.cues.some((c) => c.fx === 'flash')).toBe(true);
    expect(buildComposition(setAnimeLyrics(started(), false))!.kineticLyrics).toBe(false);
  });

  it('moves at full speed when it looks like a game: only drawings move on twos', () => {
    const p = started();
    const game: Project = { ...p, anime: { ...p.anime!, style: 'game' } };
    const comp = buildComposition(game)!;
    expect(comp.stepFps).toBeUndefined();
    expect(comp.grade).toEqual(NEUTRAL_GRADE);
    // Picked while it's set up, too.
    expect(setAnimeSetup(startAnime(createProject({ song, formats: ['9:16'], path: 'vision' }), {}), { style: 'game' }).anime!.style).toBe('game');
  });

  it("puts the game's screen over a game and nothing over a drawing, and draws again when it changes", () => {
    const p = started();
    expect(buildComposition(p)!.game).toBeUndefined();
    const game: Project = { ...p, anime: { ...p.anime!, style: 'game' } };
    expect(buildComposition(game)!.game).toMatchObject({ title: 't', song: song.title });
    // Footage to look through has nothing on it.
    expect(buildComposition(game, { effects: false })!.game).toBeUndefined();
    const other: Project = { ...game, anime: { ...game.anime!, shots: game.anime!.shots.map((s, i) => (i ? s : { ...s, play: { mode: 'drive', task: 'Get to the block', heat: 0, cash: 0 } })) } };
    expect(samePicture(game, other)).toBe(false);
    expect(samePicture(other, { ...other, anime: { ...other.anime!, hud: false } })).toBe(false);
    expect(samePicture(other, { ...other, anime: { ...other.anime!, note: 'New note' } })).toBe(true);
  });

  it('never opens on words from before the part', () => {
    const p = startAnime(createProject({ song, formats: ['9:16'], path: 'vision' }), { seconds: 15, from: 21 });
    const comp = buildComposition(p)!;
    expect(comp.lyrics.length).toBeGreaterThan(1);
    for (const l of comp.lyrics) for (const w of l.words) expect(w.t >= comp.startSec - 0.1 && w.t < comp.durationSec).toBe(true);
  });

  it('is only drawn again when a drawing or a clip lands', () => {
    const p = started();
    const id = p.anime!.shots[0].id;
    expect(samePicture(p, shotMaking(p, id, 'art'))).toBe(true);
    expect(samePicture(p, heroDrawn(p, { mediaId: 'h' }))).toBe(true);
    expect(samePicture(p, shotDrawn(p, id, { mediaId: 'art' }))).toBe(false);
  });
});

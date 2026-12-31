import { describe, expect, it } from 'vitest';

import { buildComposition, litStretches, takeReveal } from '../../media/composition';
import { addTake, createProject, setFxPack } from '../actions';
import { hookBehind, setUpHook, setUpNext, wrapHook } from '../hook';
import { songFromImport, withScenes } from '../samples';
import { lightHit, spotlight } from '../spotlight';
import { setBehind } from '../whiteRoom';
import type { Project } from '../types';
import { recipeOf } from '../versions';

const song = (bpm = 120) => {
  const peaks = Array.from({ length: 170 }, (_, i) => (i >= 60 && i < 90 ? 1 : 0.4));
  return withScenes(songFromImport({ audioId: 'a1', title: 'Big Keefing', durationSec: 170, bpm, downbeatSec: 0.5, peaks, sections: [] }, true));
};
const fresh = (bpm?: number) => createProject({ song: song(bpm), formats: ['9:16'], path: 'ai' });
function shoot(p: Project): Project {
  const { start, end } = p.range!;
  return addTake(p, { source: 'record', fromSec: start, durationSec: end - start + 0.6, mediaOffsetSec: 0.3, fps: 24, width: 1080, height: 1920, mediaId: `take-${p.takes.length + 1}`, scene: 0 });
}
const kept = (bpm?: number) => wrapHook(shoot(setUpHook(fresh(bpm))));
const post = (p: Project) => buildComposition(p, { effects: true, opens: 'raw', credit: { by: 'Nova', where: 'showtimeai.app/nova' } })!;

describe('the light behind them', () => {
  it('is on for a hook, and changes color when the camera gets right up close', () => {
    const comp = post(kept());
    expect(comp.segments.every((s) => s.wash)).toBe(true);
    const { main, close } = spotlight(kept().fx)!;
    for (const s of comp.segments) expect(s.wash).toEqual((s.crop?.zoom ?? 1) >= 1.4 ? close : main);
    expect(new Set(comp.segments.map((s) => JSON.stringify(s.wash))).size).toBe(2);
  });

  it("is only ever on their own room: a new place has its own light, and raw footage hasn't any", () => {
    const p = kept();
    const [take] = p.takes;
    const by = { id: 'h1', takeId: take.id, start: take.start, end: take.end, mediaId: 'made-elsewhere' };
    expect(post({ ...p, handSwitches: [by] as unknown as Project['handSwitches'] }).segments.some((s) => s.wash)).toBe(false);
    expect(buildComposition(p, { effects: false })!.segments.some((s) => s.wash)).toBe(false);
    expect(buildComposition(p, { effects: true, soloTakeId: take.id })!.segments.some((s) => s.wash)).toBe(false);
  });

  it('is on in the video a take turns into, the second it lands', () => {
    const p = shoot(setUpHook(fresh()));
    const comp = takeReveal(p, p.takes[0].id)!;
    expect(comp.segments.every((s) => s.wash)).toBe(true);
    // The same seconds of the take the post needs, so they're only gone through once.
    const [reveal] = litStretches(comp);
    const [whole] = litStretches(post(wrapHook(p)));
    expect(reveal.mediaId).toBe('take-1');
    expect(reveal.from).toBeCloseTo(whole.from, 2);
  });

  it('asks for each part of a take once, however it was cut', () => {
    const p = kept();
    const comp = post(p);
    expect(comp.segments.length).toBeGreaterThan(3);
    const stretches = litStretches(comp);
    expect(stretches).toHaveLength(1);
    expect(stretches[0].to - stretches[0].from).toBeCloseTo(p.range!.end - p.range!.start, 1);
    expect(litStretches(post(hookBehind(p, undefined)))).toEqual([]);
  });

  it("puts the song's name on the wall as it first hits, and once more after the close-up", () => {
    const comp = post(kept());
    const { text, up } = comp.sign!;
    expect(text).toBe('Big Keefing');
    expect(up[0].start).toBe(comp.rawUntil);
    expect(up).toHaveLength(2);
    for (const { start, end } of up) {
      expect(end - start).toBeGreaterThanOrEqual(0.9);
      expect(end - start).toBeLessThanOrEqual(2.2);
      // Never over a cut.
      const on = comp.segments.find((s) => start >= s.start && start < s.end)!;
      expect(end).toBeLessThanOrEqual(on.end + 1e-6);
      expect(on.crop?.zoom ?? 1).toBeLessThan(1.4);
    }
    expect(post(hookBehind(kept(), undefined)).sign).toBeUndefined();
    expect(post({ ...kept(), title: '  ' }).sign).toBeUndefined();
  });

  it('comes off and goes back on with a tap, and the file is made again that way', () => {
    const p = kept();
    const off = hookBehind(p, undefined);
    expect(off.fx.spotlight).toBe(false);
    expect(hookBehind(off, undefined)).toBe(off);
    expect(recipeOf(off).fx).not.toBe(recipeOf(p).fx);
    // A video from before there was one is the same video.
    expect(recipeOf(off).fx).toBe(recipeOf({ ...p, fx: { ...p.fx, spotlight: undefined } }).fx);
    // The next part of the song looks like it came from the same shoot.
    expect(setUpNext(fresh(), off, 20).fx.spotlight).toBe(false);
    expect(setUpNext(fresh(), p, 20).fx.spotlight).toBe(true);
  });

  it('is a switch in any edit that is still open', () => {
    const open: Project = { ...kept(), hook: undefined, final: { builds: 1, locked: false } };
    expect(setBehind(open, undefined).fx.spotlight).toBe(false);
    const locked: Project = { ...open, final: { builds: 1, locked: true } };
    expect(setBehind(locked, undefined)).toBe(locked);
    for (const pack of ['drill', 'trapHype', 'melodic', 'boomBap', 'dark'] as const) expect(spotlight(setFxPack(open, pack).fx)).toMatchObject({ main: expect.any(Array), close: expect.any(Array) });
    expect(spotlight({ spotlight: false, pack: 'drill' })).toBeUndefined();
    // The angles, and the words on a hook, stay through a new set of effects too.
    const again = setFxPack({ ...open, hook: true }, 'drill').fx;
    expect(again).toMatchObject({ pack: 'drill', angles: true, spotlight: true, effects: { kineticLyrics: true } });
  });
});

describe('how hard the light hits', () => {
  it('is all there on the one and going out before the next beat', () => {
    for (const bpm of [70, 95, 120, 150, 174]) {
      const s = { bpm, downbeatSec: 0.5 };
      const beat = 60 / bpm;
      expect(lightHit(s, 0.5)).toBeGreaterThan(0.85);
      expect(lightHit(s, 0.5 + beat * 0.95)).toBeLessThan(0.4);
      expect(lightHit(s, 0.5 + beat * 4)).toBeCloseTo(lightHit(s, 0.5 + beat * 8), 5);
      for (let t = 0; t < 12; t += 0.05) {
        expect(lightHit(s, t)).toBeGreaterThanOrEqual(0);
        expect(lightHit(s, t)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('never flashes more than three times in a second', () => {
    for (const bpm of [70, 100, 119, 120, 150, 180, 200]) {
      const s = { bpm, downbeatSec: 0 };
      const hits: number[] = [];
      let before = lightHit(s, 0);
      for (let t = 0.01; t < 10; t += 0.01) {
        const now = lightHit(s, t);
        // A jump this big, all at once, is a flash. A small one's a flicker of the same light.
        if (now - before > 0.4) hits.push(t);
        before = now;
      }
      for (const t of hits) expect(hits.filter((x) => x >= t && x < t + 1).length).toBeLessThanOrEqual(3);
    }
  });
});

import { describe, expect, it } from 'vitest';

import { buildComposition } from '@/media/composition';

import { addTake, createProject, setFormat, videoRange } from '../actions';
import { bitCount, bitCut, bitsOf, bitUp, cutsBits, guideNow, keepBit, pickBit } from '../bits';
import { nextActions } from '../director';
import { presetsFor } from '../formats';
import { hookBehind, hookCall, keepOnHook, setUpHook, setUpNext } from '../hook';
import { nextOnSet, onSet } from '../onSet';
import { songFromImport, withScenes } from '../samples';
import type { Project } from '../types';
import { behindThem } from '../whiteRoom';

const BPM = 79;
const FROM = 0.02;
const fresh = (): Project => createProject({ song: withScenes(songFromImport({ audioId: 'need', title: 'I Need', durationSec: 146, bpm: BPM, downbeatSec: FROM, peaks: Array.from({ length: 146 }, () => 0.7), sections: [] }, true)), formats: ['9:16'], path: 'ai' });
const white = (seconds = 15): Project => setUpHook(fresh(), { from: 10, seconds, preset: 'white' });
let made = 0;
/** One more take of whatever's up, all of it unless it stops early. */
const shoot = (p: Project, stops = 0): Project => {
  const { start, end } = videoRange(p);
  return addTake(p, { source: 'record', fromSec: start, durationSec: end - start - stops, mediaOffsetSec: 0.3, fps: 24, width: 1080, height: 1920, mediaId: `m${++made}`, scene: 0 });
};
const keepAll = (p: Project, n: number): Project => Array.from({ length: n }).reduce<Project>((x) => keepBit(shoot(x)), p);
const bitsIn = (p: Project) => p.cut.segments.map((s) => p.takes.find((t) => t.id === s.takeId)?.bit);

describe('a setup shot in a few bits', () => {
  it('is set up where they are, in the white room, with the phone never moving', () => {
    const p = white();
    expect(p.format).toMatchObject({ mode: 'snippet', preset: 'white' });
    expect(p.backgrounds).toBe('real');
    expect(behindThem(p.fx)).toBe('white');
    expect(p.fx.spotlight).toBe(false);
    expect(p.fx.effects.kineticLyrics).toBe(true);
    expect(guideNow(p, 0)).toMatchObject({ room: 'white', angle: 'high', move: 'still', camera: { height: 1.6, z: 1.8 }, bit: { id: 'walk' } });
    expect(guideNow(p, 0)!.steps.length).toBeLessThan(7);
    expect(hookCall(p)).toContain('Walk up');
    expect(hookCall(p, 'dark')).toBe('Turn until a window or a lamp lands on your face.');
  });

  it('goes from one to the next as each one is kept', () => {
    let p = white();
    expect(bitCount(p)).toEqual({ n: 1, of: 4, done: 0 });
    expect(onSet(p)).toMatchObject({ step: 'roll', bit: { n: 1, of: 4, title: 'Walk up' } });
    p = shoot(p);
    expect(p.takes[0].bit).toBe('walk');
    expect(onSet(p)?.step).toBe('check');
    // Run back: it's the same one again, and only the one they keep counts.
    p = shoot(p);
    expect(p.takes[1].bit).toBe('walk');
    p = nextOnSet(p, p.takes[1].id);
    expect(p.takes.map((t) => !!t.kept)).toEqual([false, true]);
    expect(p.shootLocked).toBeFalsy();
    expect(bitUp(p)?.id).toBe('count');
    expect(onSet(p)?.step).toBe('roll');
    expect(p.messages.at(-1)?.text).toContain('Count it');
    expect(nextActions(p)).toMatchObject({ primary: { label: 'Shoot it: count it', open: 'record' }, secondary: { run: 'keepHook' } });
  });

  it('is a video when the last one is in', () => {
    let p = keepAll(white(), 3);
    expect(bitUp(p)?.id).toBe('head');
    expect(nextActions(shoot(p)).primary).toMatchObject({ label: 'Keep it and finish', run: 'keepBit' });
    p = keepOnHook(shoot(p));
    expect(p.shootLocked).toBe(true);
    expect(p.final.locked).toBe(true);
    expect(new Set(bitsIn(p))).toEqual(new Set(['walk', 'count', 'lean', 'head']));
  });

  it('is a video whenever they say it is enough', () => {
    const one = keepOnHook(keepAll(white(), 1), undefined, true);
    expect(one.shootLocked).toBe(true);
    // One take is cut like any other hook: closer and back.
    expect(cutsBits(one)).toBe(false);
    expect(buildComposition(one, { effects: true })!.segments.some((s) => (s.crop?.zoom ?? 1) > 1)).toBe(true);
    const two = keepOnHook(keepAll(white(), 2), undefined, true);
    expect(cutsBits(two)).toBe(true);
    // Between two of them the camera never moves.
    expect(buildComposition(two, { effects: true })!.segments.every((s) => (s.crop?.zoom ?? 1) === 1)).toBe(true);
  });

  it('can go back and shoot one of them again', () => {
    let p = keepAll(white(), 2);
    p = pickBit(p, 'walk');
    expect(bitUp(p)?.id).toBe('walk');
    p = keepBit(shoot(p));
    expect(p.takes.filter((t) => t.bit === 'walk').map((t) => !!t.kept)).toEqual([false, true]);
    expect(bitUp(p)?.id).toBe('lean');
    expect(pickBit(p, 'nope')).toBe(p);
  });

  it('gives the next part of the song the same shoot', () => {
    const last = keepOnHook(keepAll(white(), 4), undefined, true);
    const next = setUpNext(fresh(), last, 40);
    expect(bitsOf(next).length).toBe(4);
    expect(behindThem(next.fx)).toBe('white');
    expect(bitUp(next)?.id).toBe('walk');
  });

  it('is in the plan with the other snippets, and leaves nothing behind when they pick another', () => {
    expect(presetsFor('snippet').map((x) => x.id)).toContain('white');
    const p = setFormat(fresh(), { mode: 'snippet', preset: 'white' });
    expect(behindThem(p.fx)).toBe('white');
    expect(p.backgrounds).toBe('real');
    expect(behindThem(setFormat(p, { mode: 'snippet', preset: 'spin' }).fx)).toBeUndefined();
  });
});

describe('the cut between bits', () => {
  const all = keepOnHook(keepAll(white(), 4), undefined, true);
  const { start, end } = videoRange(all);
  const beat = 60 / BPM / 2;

  it('covers all of it, with no holes and nothing on twice in a row', () => {
    const cut = all.cut.segments;
    expect(cut[0].start).toBeCloseTo(start, 2);
    expect(cut.at(-1)!.end).toBeCloseTo(end, 2);
    for (let i = 1; i < cut.length; i++) {
      expect(cut[i].start).toBeCloseTo(cut[i - 1].end, 3);
      expect(cut[i].takeId).not.toBe(cut[i - 1].takeId);
    }
    expect(cut.every((s) => s.takeId && s.sectionId)).toBe(true);
  });

  it('opens on the walk up and lets it run, gets fast, and ends on it', () => {
    const long = all.cut.segments.map((s) => s.end - s.start);
    expect(bitsIn(all)[0]).toBe('walk');
    expect(bitsIn(all).at(-1)).toBe('walk');
    expect(long[0]).toBeGreaterThan(3);
    expect(long[0]).toBe(Math.max(...long));
    expect(long.slice(2, 7).every((s) => s < 1.6)).toBe(true);
    expect(long.length).toBeGreaterThan(6);
    expect(Math.min(...long)).toBeGreaterThan(0.3);
  });

  it('cuts on the beat', () => {
    for (const s of all.cut.segments.slice(1)) {
      const at = (s.start - FROM) / beat;
      expect(Math.abs(at - Math.round(at))).toBeLessThan(0.01);
    }
  });

  it('puts something else in for a bit that was never shot, or that stopped early', () => {
    const three = keepOnHook(keepAll(white(), 3), undefined, true);
    expect(bitsIn(three)).not.toContain(undefined);
    expect(new Set(bitsIn(three)).size).toBe(3);
    // The walk up was cut short: it can't end the video, and there's still no hole in it.
    const short = keepOnHook(keepBit(shoot(keepBit(shoot(white(), 6)))), undefined, true);
    expect(short.cut.segments.every((s) => !!s.takeId)).toBe(true);
    expect(bitsIn(short).at(-1)).toBe('count');
  });

  it('goes around again on thirty seconds, a different way', () => {
    const p = keepOnHook(keepAll(white(30), 4), undefined, true);
    const range = videoRange(p);
    const second = p.cut.segments.findIndex((s) => s.end > (range.start + range.end) / 2 + 0.6);
    expect(p.cut.segments.length).toBeGreaterThan(12);
    expect(bitsIn(p)[second]).toBe('count');
    expect(bitsIn(p).at(-1)).toBe('walk');
  });

  it('is nothing with fewer than two', () => {
    const p = keepAll(white(), 1);
    expect(bitCut(p, videoRange(p), (x) => x)).toBeUndefined();
  });
});

describe('what is behind them on a hook', () => {
  it('goes from the light to the white room to their own, and gets made again', () => {
    const p = keepOnHook(keepAll(white(), 4), undefined, true);
    const comp = buildComposition(p, { effects: true, opens: 'raw' })!;
    expect(comp.segments.every((s) => s.bare && !s.wash)).toBe(true);
    expect(comp.sign).toBeUndefined();
    // Money's in the air on every piece where they're counting it.
    const counting = p.cut.segments.filter((s) => p.takes.find((t) => t.id === s.takeId)?.bit === 'count');
    expect(comp.money!.throws).toHaveLength(counting.length);
    expect(comp.cues.every((c) => c.fx === 'punchIn')).toBe(true);
    const lit = buildComposition(hookBehind(p, 'light'), { effects: true })!;
    expect(lit.segments.every((s) => s.wash && !s.bare)).toBe(true);
    expect(lit.money).toBeUndefined();
    const own = buildComposition(hookBehind(p, undefined), { effects: true })!;
    expect(own.segments.every((s) => !s.wash && !s.bare)).toBe(true);
    expect(hookBehind(p, 'white')).toBe(p);
  });
});

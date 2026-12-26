import { describe, expect, it } from 'vitest';

import { behindPlan, droppedCalls, keepRollCall } from '../behind';
import type { Project, RollCall } from '../types';

const call = (scene: number, over: Partial<RollCall> = {}): RollCall => ({ mediaId: `call-${scene}`, scene, seconds: 7, at: scene, name: 'Nova', ...over });

/** Three 20-second scenes at 120 (a bar is 2 seconds), the second one the loudest at its end. */
function shot(over: Partial<Project> = {}): Project {
  const sections = [0, 1, 2].map((i) => ({ id: `s${i}`, kind: 'verse', label: `Scene ${i + 1}`, start: i * 20, end: (i + 1) * 20, scene: true }));
  const peaks = Array.from({ length: 60 }, (_, sec) => (sec >= 30 && sec < 38 ? 1 : sec >= 20 && sec < 40 ? 0.6 : 0.3));
  return {
    song: { id: 'x', title: 'x', durationSec: 60, bpm: 120, downbeatSec: 0.5, sections, lyrics: [], analyzed: true, source: 'demo', peaks },
    looks: {},
    takes: [0, 1, 2].map((scene) => ({ id: `t${scene}`, scene })),
    cut: { segments: [{ takeId: 't0' }, { takeId: 't1' }], locked: true, seed: 1 },
    versions: [{ n: 1 }],
    rollCalls: [call(0), call(1)],
    ...over,
  } as unknown as Project;
}

describe('how we shot it', () => {
  it('goes with the scene that hits hardest, at its loudest bars', () => {
    const plan = behindPlan(shot())!;
    expect(plan.call.scene).toBe(1);
    // Eight seconds is four bars, on the grid that starts at 0.5, over the loud part.
    expect(plan.end - plan.start).toBeCloseTo(8, 5);
    expect((plan.start - 0.5) % 2).toBeCloseTo(0, 5);
    expect(plan.start).toBeGreaterThanOrEqual(29);
    expect(plan.start).toBeLessThanOrEqual(31);
  });

  it('only shows a scene that was called, shot and made the cut', () => {
    // The third scene was called, and its take didn't make it.
    expect(behindPlan(shot({ rollCalls: [call(2)] }))).toBeUndefined();
    expect(behindPlan(shot({ rollCalls: [call(2), call(0)] }))!.call.scene).toBe(0);
    expect(behindPlan(shot({ rollCalls: undefined }))).toBeUndefined();
    // Not finished yet: nothing to show.
    expect(behindPlan(shot({ versions: [] }))).toBeUndefined();
  });

  it('stays inside the scene and the part of the song the video is', () => {
    const plan = behindPlan(shot({ range: { start: 22, end: 27 } }))!;
    expect(plan.start).toBeGreaterThanOrEqual(22);
    expect(plan.end).toBeLessThanOrEqual(27.05);
    expect(plan.end - plan.start).toBeGreaterThanOrEqual(3);
  });

  it('keeps one call a scene, the last one, and says which files can go', () => {
    const before = shot();
    const again = keepRollCall(before, call(1, { mediaId: 'newer', at: 9 }));
    expect(again.rollCalls!.map((c) => c.mediaId)).toEqual(['call-0', 'newer']);
    expect(droppedCalls(before, again)).toEqual(['call-1']);
    const many = Array.from({ length: 9 }, (_, i) => i).reduce((p, i) => keepRollCall(p, call(i)), shot({ rollCalls: [] }));
    expect(many.rollCalls).toHaveLength(6);
    expect(droppedCalls(before, undefined)).toEqual(['call-0', 'call-1']);
  });
});

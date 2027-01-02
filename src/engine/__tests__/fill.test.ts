import { describe, expect, it } from 'vitest';

import { buildComposition, segmentAt } from '@/media/composition';

import { addTake, createProject, finishShooting, setAutonomy, settle, videoRange } from '../actions';
import { lockPlan } from '../brief';
import { addFill, addFills, allTheWay, canFill, cleanBox, FILL_MAX_SEC, fillSpan, readyFills, removeFill, setFillResult, startFillOn, waitsOn } from '../fill';
import { DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import type { Project } from '../types';

function shot(): Project {
  const song = withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
  let p = setAutonomy(lockPlan(settle(createProject({ song, formats: ['16:9'] })), { brief: 'Rooftop at night', length: 'snippet' }), 'ask');
  p = addTake(p, { source: 'record', fromSec: 16, durationSec: 40 });
  return settle(finishShooting(p));
}

const BOX = { x: 0.5, y: 0.25, w: 0.4, h: 0.5 };

describe('change any part', () => {
  it('opens once there is a cut, and keeps boxes and stretches sane', () => {
    const p = shot();
    expect(canFill(p)).toBe(true);
    expect(cleanBox({ x: 0.9, y: 0, w: 0.5, h: 0.5 })).toEqual({ x: 0.9, y: 0, w: 0.1, h: 0.5 });
    expect(cleanBox({ x: 0, y: 0, w: 0.01, h: 0.5 })).toBeUndefined();
    const r = videoRange(p);
    const span = fillSpan(p, r.start + 2, r.start + 30)!;
    expect(span.end - span.start).toBeCloseTo(FILL_MAX_SEC, 2);
    expect(fillSpan(p, r.end - 0.2, r.end + 5)).toBeUndefined();
  });

  it('makes one, swaps that stretch in when it comes back, and replaces an older change over the same moment', () => {
    let p = shot();
    const r = videoRange(p);
    const t = r.start + 4;
    p = addFill(p, { start: t, end: t + 5, box: BOX, prompt: 'A black Lambo instead of the white car' }, 1000);
    const fill = p.fills![0];
    expect(fill).toMatchObject({ state: 'making', start: t, end: t + 5, box: BOX });
    expect(p.messages.at(-1)!.text).toMatch(/Everything outside the box stays/);
    // Not in the video until it's back.
    expect(buildComposition(p)!.sources.some((s) => s.id.startsWith('fill:'))).toBe(false);

    p = setFillResult(p, fill.id, { mediaId: 'clip-fill', url: 'https://files.test/fill.mp4' });
    expect(readyFills(p).map((f) => f.id)).toEqual([fill.id]);
    const comp = buildComposition(p)!;
    const on = segmentAt(comp.segments, t + 1)!;
    // The changed clip starts where the stretch starts, and a cutaway still goes over it.
    expect(on).toMatchObject({ start: t, source: { id: `fill:${fill.id}`, mediaAt: 0 } });
    expect(segmentAt(comp.segments, t - 1)!.source!.id).not.toMatch(/^fill:/);
    // Rendering the stretch to change leaves earlier changes out.
    expect(buildComposition(p, { fills: false })!.sources.some((s) => s.id.startsWith('fill:'))).toBe(false);

    const again = addFill(p, { start: t + 1, end: t + 4, box: BOX, prompt: 'Smoke everywhere' }, 2000);
    // The older change stays until the new one is back.
    expect(again.fills!.map((f) => f.prompt)).toEqual(['A black Lambo instead of the white car', 'Smoke everywhere']);
    expect(again.fills!.at(-1)!.replaces).toEqual([fill.id]);
    expect(removeFill(p, fill.id).fills).toEqual([]);
  });

  it('says when a change did not work and keeps it out of the video', () => {
    let p = shot();
    const r = videoRange(p);
    p = addFill(p, { start: r.start + 1, end: r.start + 4, box: BOX, prompt: 'Take the sign out' });
    p = setFillResult(p, p.fills![0].id, { error: 'blocked by the filter' });
    expect(p.fills![0].state).toBe('failed');
    expect(p.messages.at(-1)!.text).toMatch(/didn't work \(blocked by the filter\)/);
    expect(readyFills(p)).toEqual([]);
  });

  it('keeps the earlier change in the video when a replacement fails, and brings it back on undo', () => {
    let p = shot();
    const t = videoRange(p).start + 4;
    p = addFill(p, { start: t, end: t + 4, box: BOX, prompt: 'Make it rain' }, 1);
    const first = p.fills!.at(-1)!.id;
    p = setFillResult(p, first, { mediaId: 'm1' });
    p = addFill(p, { start: t + 1, end: t + 3, box: BOX, prompt: 'Snow instead' }, 2);
    const second = p.fills!.at(-1)!.id;
    expect(readyFills(p).map((f) => f.id)).toEqual([first]);
    const failed = setFillResult(p, second, { error: 'busy' });
    expect(readyFills(failed).map((f) => f.id)).toEqual([first]);
    const worked = setFillResult(p, second, { mediaId: 'm2' });
    expect(readyFills(worked).map((f) => f.id)).toEqual([second]);
    expect(readyFills(removeFill(worked, second)).map((f) => f.id)).toEqual([first]);
  });

  it('puts a second change on top of the first when it is somewhere else in the picture', () => {
    const LEFT = { x: 0, y: 0, w: 0.33, h: 1 };
    let p = shot();
    const t = videoRange(p).start + 4;
    p = addFill(p, { start: t, end: t + 4, box: BOX, prompt: 'A vintage mic' }, 1);
    p = addFill(p, { start: t, end: t + 4, box: LEFT, prompt: 'Two dancers' }, 2);
    const [mic, dancers] = p.fills!;
    expect(dancers.replaces).toBeUndefined();
    // It waits for the mic, so it's made from the picture with the mic in it.
    expect(waitsOn(p, dancers.id)?.id).toBe(mic.id);
    p = setFillResult(p, mic.id, { mediaId: 'm1' });
    expect(waitsOn(p, dancers.id)).toBeUndefined();
    p = startFillOn(p, dancers.id);
    expect(p.fills![1].on).toEqual([mic.id]);
    expect(buildComposition(p, { fills: p.fills![1].on })!.sources.some((s) => s.id === `fill:${mic.id}`)).toBe(true);
    p = setFillResult(p, dancers.id, { mediaId: 'm2' });
    expect(segmentAt(buildComposition(p)!.segments, t + 0.5)!.source!.id).toBe(`fill:${dancers.id}`);
    // The dancers' clip has that mic in it, so they go together.
    expect(removeFill(p, mic.id).fills).toEqual([]);
    expect(removeFill(p, dancers.id).fills!.map((f) => f.id)).toEqual([mic.id]);
  });

  it('runs one change from start to finish in passes that fit, and says so once', () => {
    let p = shot();
    const r = videoRange(p);
    const spans = allTheWay(p);
    expect(spans[0].start).toBeCloseTo(r.start, 1);
    expect(spans.at(-1)!.end).toBeCloseTo(r.end, 1);
    spans.forEach((s, i) => {
      expect(s.end - s.start).toBeLessThanOrEqual(FILL_MAX_SEC + 0.02);
      expect(s.end - s.start).toBeGreaterThanOrEqual(0.99);
      if (i) expect(s.start).toBe(spans[i - 1].end);
    });
    expect(spans.length).toBeGreaterThan(1);
    p = addFills(p, { spans, box: BOX, prompt: 'A mic on a stand' });
    const said = p.messages.length;
    for (const f of p.fills!) p = setFillResult(p, f.id, { mediaId: f.id });
    expect(p.messages.length).toBe(said + 1);
    expect(p.messages.at(-1)!.text).toMatch(/is in\./);
  });
});

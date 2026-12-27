import { describe, expect, it } from 'vitest';

import { createProject, setFormat, settle } from '../actions';
import { lockPlan } from '../brief';
import { cleanFormat, isOneTake, MODES, placeFor, presetsFor, PRESETS } from '../formats';
import { composeBrief, scenesOf, setBackgrounds } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { summarize } from '../summary';
import type { FormatPick, Project } from '../types';

function fresh(): Project {
  return settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
}

const locked = (p: Project) => lockPlan(p, { brief: '', length: p.length ?? 'snippet' });

describe('the three modes', () => {
  it('offers a pro music video, a live performance and a snippet, each setup with its own shot', () => {
    expect(MODES.map((m) => m.id)).toEqual(['music', 'live', 'band', 'snippet']);
    expect(presetsFor('live').map((x) => x.id)).toEqual(['booth', 'lunch', 'block', 'stage']);
    expect(presetsFor('snippet').length).toBeGreaterThanOrEqual(4);
    for (const preset of PRESETS) expect(preset.setup.length).toBeGreaterThan(0);
    // Setups are described in plain words, never by the shows or people that made them famous.
    expect(JSON.stringify(PRESETS)).not.toMatch(/radar|cole|bennett|lyrical lemonade/i);
  });

  it('films a live performance in one take at its setup, with the setup in the set guide', () => {
    let p = setFormat(fresh(), { mode: 'live', preset: 'booth' });
    expect(isOneTake(p)).toBe(true);
    expect(scenesOf(p)).toHaveLength(1);
    p = locked(p);
    const scene = scenesOf(p)[0];
    expect(scene.look?.prompt).toContain('radio studio booth');
    const guide = p.guides![0];
    expect(guide).toMatchObject({ framing: 'medium', angle: 'level', pose: 'stand', move: 'still' });
    expect(guide.steps[0]).toMatch(/Mic on a stand/);
    // No b-roll of the director's on a live performance.
    expect(p.broll.ideas.filter((i) => !i.fromInbox && !i.mine && !i.clipId)).toHaveLength(0);
    expect(summarize(p).format).toMatchObject({ mode: 'live', setup: 'Radio booth freestyle' });
  });

  it('seats the lunch table and gives a snippet its length', () => {
    const lunch = locked(setFormat(fresh(), { mode: 'live', preset: 'lunch' }));
    expect(lunch.guides![0]).toMatchObject({ framing: 'wide', angle: 'low', pose: 'sit', move: 'arc' });
    const walk = setFormat(fresh(), { mode: 'snippet', preset: 'walkup' });
    expect(walk.length).toBe('snippet');
    const range = walk.range!;
    expect(range.end - range.start).toBeGreaterThan(10);
    expect(range.end - range.start).toBeLessThan(20);
    expect(scenesOf(walk)).toHaveLength(1);
  });

  it('puts the block at the artist’s address, and shoots it for real when they are there', () => {
    const pick: FormatPick = { mode: 'live', preset: 'block', address: '79th and Halsted, Chicago' };
    const switched = setFormat(fresh(), pick);
    expect(placeFor(switched)).toContain('79th and Halsted, Chicago');
    const real = setFormat(setBackgrounds(fresh(), 'real'), pick);
    expect(placeFor(real)).toMatch(/^Your street/);
    expect(composeBrief(switched)).toContain('Making a live performance, one take: On the block.');
  });

  it('takes the artist’s own snippet idea, and goes back to scenes for a music video', () => {
    expect(cleanFormat({ mode: 'snippet', custom: '  me jumping off a couch onto a mattress  ' })).toEqual({ mode: 'snippet', preset: 'custom', custom: 'me jumping off a couch onto a mattress' });
    expect(cleanFormat({ mode: 'music', preset: 'booth', address: 'x' })).toEqual({ mode: 'music' });
    expect(cleanFormat({ mode: 'live', preset: 'booth', address: 'ignored here' })).toEqual({ mode: 'live', preset: 'booth' });
    const own = setFormat(fresh(), { mode: 'snippet', custom: 'me jumping off a couch' });
    expect(placeFor(own)).toBe('me jumping off a couch');
    const back = setFormat(setFormat(fresh(), { mode: 'live', preset: 'stage' }), { mode: 'music' });
    expect(scenesOf(back).length).toBeGreaterThan(1);
    expect(scenesOf(back).every((sc) => sc.section.scene)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';

import { addTake, approvePlan, createProject, finishShooting, settle } from '../actions';
import { applyCommand, runAgent } from '../agent';
import { planFromBrief } from '../brief';
import { nextActions, stageIntro } from '../director';
import { addFill, setFillResult } from '../fill';
import { addFix, dropFix, fixesUp, fixMade, fixState, leaveFixes, noBroll, openFixes } from '../fixes';
import { onSet } from '../onSet';
import { planSoFar, writePlan } from '../planTalk';
import { scenesOf } from '../production';
import { songFromImport, withScenes } from '../samples';
import { currentStage } from '../stages';
import { summarize } from '../summary';
import type { Project } from '../types';
import { cleanCommands, cleanPlan, talk } from '../../../server/src/claude.mjs';

// What should be something else on screen: said in the plan, done after the shoot and before the b-roll.

const song = withScenes(songFromImport({ audioId: 'a', title: 'I Need', durationSec: 170, bpm: 140, downbeatSec: 0.5, peaks: [], sections: [] }, true));
const fresh = (fill = true): Project => {
  const p = createProject({ song: { ...song, analyzed: true }, formats: ['9:16'], path: 'ai', pipeline: 'live' });
  return { ...p, live: { ...(p.live ?? {}), model: 'switchx', maxFrames: 240, maxRefs: 1, resolutions: [1080], broll: ['muse'], references: true, director: true, switch: false, switchSoon: 'early January', fill } as Project['live'] };
};
const BOX = { x: 0.5, y: 0.25, w: 0.4, h: 0.5 };
const LIVE = { make: 'live', setup: 'stage', part: 'snippet', seconds: 20, about: 'Coming up', props: [{ real: 'a broom', as: 'a vintage mic on a stand' }] } as const;

describe('making it perfect', () => {
  it('a broom for a mic goes in the plan, comes up on set and is the first thing to change', () => {
    const p = writePlan(fresh(), { ...LIVE, props: [...LIVE.props], fixes: ['Two dancers behind me'] });
    expect(p.standIns).toEqual([{ real: 'a broom', as: 'a vintage mic on a stand' }]);
    expect(p.fixes!.map((f) => f.what)).toEqual(['Turn the broom into a vintage mic on a stand', 'Two dancers behind me']);
    expect(p.fixes![0].draw).toBe('a vintage mic on a stand');
    const so = Object.fromEntries(planSoFar(p).map((x) => [x.id, x.value]));
    expect(so.props).toMatch(/broom/);
    expect(so.fixes).toBe('Two dancers behind me');
    expect(JSON.stringify(summarize(p))).toMatch(/vintage mic/);
  });

  it('without it on the server, a prop is only something to perform with', () => {
    const p = writePlan(fresh(false), { ...LIVE, props: [...LIVE.props], fixes: ['Two dancers behind me'] });
    expect(p.standIns).toHaveLength(1);
    expect(p.fixes).toBeUndefined();
    expect(applyCommand(p, { type: 'addFix', what: 'Smoke' }).ok).toBe(false);
  });

  it('a live performance has no b-roll unless they want it', () => {
    const p = writePlan(fresh(), { ...LIVE, props: [...LIVE.props] });
    expect(noBroll(p)).toBe(true);
    expect(noBroll(writePlan(p, { broll: true }))).toBe(false);
    expect(noBroll(writePlan(fresh(), { make: 'music' }))).toBe(false);
    expect(noBroll(writePlan(fresh(), { make: 'music', broll: false }))).toBe(true);
  });

  it('stays without b-roll after the cut too', () => {
    let p = approvePlan(planFromBrief(writePlan(fresh(), { ...LIVE, props: [...LIVE.props] }), 'My kitchen at night'));
    for (const s of scenesOf(p)) p = addTake(p, { source: 'record', fromSec: s.section.start, durationSec: s.section.end - s.section.start + 1, scene: s.index });
    p = runAgent({ ...settle(finishShooting(p)), autonomy: 'auto' });
    expect(p.cut.locked).toBe(true);
    expect(p.broll.ideas).toEqual([]);
  });

  it('comes up after the cut and before the b-roll, waits for them, and lets go when they do', () => {
    let p = approvePlan(planFromBrief(writePlan(fresh(), { make: 'music', where: 'real', part: 'snippet', seconds: 20, about: 'Coming up', fixes: ['Take the TV off the wall'] }), 'My kitchen at night'));
    expect(p.planApproved).toBe(true);
    expect(onSet(p)).toBeDefined();
    for (const s of scenesOf(p)) p = addTake(p, { source: 'record', fromSec: s.section.start, durationSec: s.section.end - s.section.start + 1, scene: s.index });
    p = runAgent(settle(finishShooting(p)));
    if (currentStage(p)?.id === 'cut') p = runAgent({ ...p, autonomy: 'auto' });
    expect(currentStage(p)?.id).toBe('broll');
    p = { ...p, owes: undefined };
    expect(fixesUp(p)).toBe(true);
    expect(nextActions(p).primary).toEqual({ label: 'Make the change', open: 'fix' });
    expect(stageIntro(p, 'broll').text).toMatch(/Take the TV off the wall/);
    expect(runAgent({ ...p, autonomy: 'auto' }).job).toBeUndefined();
    expect(summarize(p)).toMatchObject({ fixesNow: true });

    const fix = openFixes(p)[0];
    const at = p.cut.segments[0].start;
    let made = addFill(p, { start: at, end: at + 3, box: BOX, prompt: fix.what });
    expect(made.fills![0].under).toBe(true);
    made = fixMade(made, fix.id, [made.fills![0].id]);
    expect(fixState(made, made.fixes![0])).toBe('making');
    // It lands by itself, so nobody waits on it.
    expect(fixesUp(made)).toBe(false);
    expect(fixesUp(setFillResult(made, made.fills![0].id, { error: 'busy' }))).toBe(true);
    expect(fixState(setFillResult(made, made.fills![0].id, { mediaId: 'm' }), made.fixes![0])).toBe('ready');

    expect(fixesUp(leaveFixes(p))).toBe(false);
    expect(fixesUp(dropFix(p, fix.id))).toBe(false);
    expect(fixesUp(addFix(leaveFixes(p), 'Smoke on the floor'))).toBe(true);
  });

  it('the studio takes the same words the app does', () => {
    expect(cleanPlan({ props: [{ real: ' broom ', as: 'a mic' }, { real: '' }], fixes: [' dancers ', 3], broll: false })).toEqual({ props: [{ real: 'broom', as: 'a mic' }], fixes: ['dancers'], broll: false });
    expect(cleanCommands([{ type: 'addFix', what: 'Smoke' }, { type: 'addFix' }])).toEqual([{ type: 'addFix', what: 'Smoke' }]);
    expect(talk).toBeDefined();
  });
});

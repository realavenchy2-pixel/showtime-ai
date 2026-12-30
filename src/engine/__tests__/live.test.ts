import { describe, expect, it } from 'vitest';

import { addTake, approvePlan, connectLive, createProject, exportCost, exportVideo, failJob, finishShooting, liveStage, lockEdit, setAutonomy, setTakeReview, settle, videoRange } from '../actions';
import { applyCallTurn, applyCommand, respond, settleAuto, type AgentCommand } from '../agent';

import { canChangeFormat, scenesOf, sceneName, setBackgrounds, setShootFormat, switchOpens } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { summarize } from '../summary';
import type { LiveCaps, Project } from '../types';
import { toLiveCaps } from '../../live/client';
import { previewFormat } from '../../media/composition';

const OPEN: LiveCaps = { model: 'switchx-3.0', maxFrames: 360, maxRefs: 4, resolutions: [720, 1080], broll: ['muse'], references: true, director: true };
/** The studio before the switch opens: everything else runs. */
const SOON: LiveCaps = { ...OPEN, references: false, switch: false, switchSoon: 'early January' };

const fresh = (): Project => settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Drill', formats: ['9:16'], pipeline: 'live' }));

describe('a live studio before the switch opens', () => {
  it('shoots every video where the artist is, and says when that changes', () => {
    const p = connectLive(setBackgrounds(fresh(), 'new'), SOON);
    expect(p.pipeline).toBe('live');
    expect(p.backgrounds).toBe('real');
    expect(switchOpens(p)).toBe('early January');
    expect(liveStage(p, 'switch')).toBe(false);
    expect(liveStage(p, 'broll')).toBe(true);
    // It can't be turned on by hand either.
    expect(setBackgrounds(p, 'new')).toBe(p);
    expect(summarize(p).switchOpens).toBe('early January');
  });

  it('opens on its own once the studio has it', () => {
    const p = connectLive(connectLive(fresh(), SOON), OPEN);
    expect(switchOpens(p)).toBeUndefined();
    expect(setBackgrounds(p, 'new').backgrounds).toBe('new');
  });

  it('turns down a place that needs the switch, with the date, and keeps a real spot', () => {
    const p = connectLive(fresh(), SOON);
    const label = scenesOf(p)[0].section.label;
    const away = applyCommand(p, { type: 'setLook', section: label, location: 'beach' });
    expect(away.ok).toBe(false);
    expect(away.project).toBe(p);
    expect(away.note).toContain('early January');
    const here = applyCommand(p, { type: 'setLook', section: label, location: 'custom', prompt: 'By the window in your bedroom.', real: true, spot: 'Bedroom window' });
    expect(here.ok).toBe(true);
    expect(scenesOf(here.project)[0].look?.spot).toBe('Bedroom window');
    expect(applyCommand(p, { type: 'newBackground', scene: 1 }).note).toContain('early January');
  });

  it('answers what it costs with what they can buy today, and nothing that is not open', () => {
    const said = respond(connectLive(fresh(), SOON), 'how much does it cost').messages.at(-1)!.text;
    expect(said).toMatch(/first hook's free.*\$9 for a hook and \$17 for a whole video.*\$6 for 15 seconds and \$10 for 30/);
    expect(said).not.toMatch(/January|\$39/);
    expect(said).toMatch(/touch-ups are free/i);
    // Open, the new places have a price like everything else.
    const open = respond(connectLive(fresh(), { ...SOON, switch: true }), 'how much does it cost').messages.at(-1)!.text;
    expect(open).toContain('$39');
  });

  it('reads the studio with no switch as live, with the date', () => {
    const caps = toLiveCaps({ broll: ['muse'], director: { model: 'x' }, switchSoon: 'early January' } as never)!;
    expect(caps.switch).toBe(false);
    expect(caps.switchSoon).toBe('early January');
    expect(caps.director).toBe(true);
    expect(toLiveCaps({ broll: [] } as never)).toBeUndefined();
  });
});

describe('names of the real spots', () => {
  it('uses the spot when the scene is shot there, and never ends on a loose word', () => {
    let p = connectLive(fresh(), SOON);
    const label = scenesOf(p)[0].section.label;
    p = applyCommand(p, { type: 'setLook', section: label, location: 'custom', prompt: 'By the window in your bedroom, curtains open.' }).project;
    expect(sceneName(scenesOf(p)[0])).toBe('Scene 1 · By the window');
    p = applyCommand(p, { type: 'setLook', section: label, location: 'custom', prompt: 'By the window in your bedroom.', spot: 'Bedroom window' }).project;
    expect(sceneName(scenesOf(p)[0])).toBe('Scene 1 · Bedroom window');
  });
});

describe('the shape the video is shot in', () => {
  it('leads the formats, so the guides, the preview and the export follow it', () => {
    let p = connectLive(fresh(), SOON);
    p = setShootFormat(p, '16:9');
    expect(p.formats).toEqual(['16:9']);
    expect(p.exportState.formats).toEqual(['16:9']);
    expect(previewFormat(p)).toBe('16:9');
    p = approvePlan(p);
    expect(p.guides?.[0].upright).toBeFalsy();
    p = setShootFormat(p, '9:16');
    expect(p.guides?.[0].upright).toBe(true);
  });

  it('is fixed once there is footage', () => {
    let p = approvePlan(connectLive(fresh(), SOON));
    p = addTake(p, { source: 'record', fromSec: videoRange(p).start, durationSec: 20, fps: 24, mediaId: 'm' });
    expect(canChangeFormat(p)).toBe(false);
    expect(setShootFormat(p, '1:1')).toBe(p);
  });
});

describe('a call with the director', () => {
  it('puts both sides in the chat, marked as said out loud, and makes the changes', () => {
    const p = connectLive(fresh(), SOON);
    const commands: AgentCommand[] = [{ type: 'setFxPack', pack: 'dark' }];
    const next = applyCallTurn(p, { said: 'make it darker', reply: "Say less. It's dark now.", commands });
    expect(next.fx.pack).toBe('dark');
    const [heard, said] = next.messages.slice(-2);
    expect(heard).toMatchObject({ from: 'user', text: 'make it darker', call: true });
    expect(said).toMatchObject({ from: 'director', text: "Say less. It's dark now.", call: true });
  });

  it('adds what could not change as its own line, for the director to pass on', () => {
    const p = connectLive(fresh(), SOON);
    const next = applyCallTurn(p, { said: 'put me on a beach', reply: 'A beach, huh.', commands: [{ type: 'setLook', section: 'all', location: 'beach' }] });
    const last = next.messages.at(-1)!;
    expect(last.call).toBeUndefined();
    expect(last.text).toContain('early January');
    expect(next.looks).toEqual(p.looks);
  });

  it('keeps nothing from an empty turn', () => {
    const p = connectLive(fresh(), SOON);
    expect(applyCallTurn(p, { said: ' ', reply: '' })).toBe(p);
  });
});

describe('a take the director watched', () => {
  it('keeps the frame it was talking about with the note', () => {
    let p = approvePlan(connectLive(fresh(), SOON));
    p = addTake(p, { source: 'record', fromSec: videoRange(p).start, durationSec: 20, fps: 24, mediaId: 'm' });
    const next = setTakeReview(p, p.takes[0].id, { verdict: 'again', note: 'Step back two feet, your head is cut off.', frameMediaId: 'f1' });
    expect(next.takes[0].review).toMatchObject({ verdict: 'again', frameMediaId: 'f1' });
    expect(next.messages.at(-1)).toMatchObject({ from: 'director', frameMediaId: 'f1' });
    // No clear verdict is never a silent keep.
    expect(setTakeReview(p, p.takes[0].id, { verdict: null, note: 'hm' })).toBe(p);
  });
});

describe('an export that fails', () => {
  it("leaves the video unpaid, so the next try costs the same", () => {
    let p = connectLive(fresh(), SOON);
    p = { ...p, pipeline: 'demo', live: undefined };
    p = setAutonomy(approvePlan(p), 'auto');
    const range = videoRange(p);
    p = addTake(p, { source: 'record', fromSec: range.start, durationSec: range.end - range.start, fps: 24, mediaId: 'm' });
    p = lockEdit(settleAuto(finishShooting(p)));
    const cost = exportCost(p);
    expect(cost).toBe(17);
    const running = exportVideo(p, cost, { external: true });
    expect(exportCost({ ...running, job: undefined })).toBe(0);
    const failed = failJob(running, 'the render stopped');
    expect(failed.paid).toBeUndefined();
    expect(exportCost(failed)).toBe(cost);
  });
});

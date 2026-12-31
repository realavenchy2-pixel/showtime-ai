import { describe, expect, it } from 'vitest';

import { buildComposition } from '../../media/composition';
import { addBrollIdea, addTake, approvePlan, buildCut, createProject, endAt, setFormat, snippetRange, videoRange, pickPart } from '../actions';
import { bringBack, dropBack, finishByHand, handLook, handPieces, handSteps, oneClip, PIECE_FPS, pickHandTake, setHandLook, setHeld, setRoomShot, shotTakes, wentOut } from '../byHand';
import { bestTake, scenesOf, setBackgrounds } from '../production';
import { currentStage } from '../stages';
import { withScenes } from '../samples';
import type { Project, Song } from '../types';

// One take, out to the switch and back: fifteen seconds of a slow song, five takes of it.

const song: Song = withScenes({ id: 's', title: 'Mine', durationSec: 145.8, bpm: 79, downbeatSec: 10.6, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a' });

function session(seconds = 15, takes = 5): Project {
  let p = setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'band', preset: 'bar' });
  p = approvePlan(setBackgrounds(pickPart(p, 'snippet', snippetRange(song, 10.6, seconds)), 'real'));
  const { start, end } = videoRange(p);
  for (let i = 0; i < takes; i++) p = addTake(p, { source: 'record', scene: 0, fromSec: start - 0.4, durationSec: end - start + 0.9, fps: 30, mediaId: `m${i + 1}` });
  return p;
}

const cutUp = (p: Project): Project => ({ ...p, cut: { ...p.cut, segments: buildCut(p) } });

describe('fifteen seconds goes out as one clip', () => {
  it("doesn't split for a hair more than a pass holds", () => {
    const p = session();
    const range = videoRange(p);
    // Five bars at 79 is 15.2 seconds, and a pass holds 15.
    expect(range.end - range.start).toBeGreaterThan(15.1);
    const pieces = handPieces(p);
    expect(pieces).toHaveLength(1);
    expect(Math.round((pieces[0].end - pieces[0].start) * PIECE_FPS)).toBeLessThanOrEqual(360);
    expect(pieces[0].end - pieces[0].start).toBeGreaterThan(14.8);
    expect(oneClip(p)).toBe(true);
  });

  it('is more than one when it really is', () => {
    const p = session(30);
    expect(handPieces(p).length).toBeGreaterThan(1);
    expect(oneClip(p)).toBe(false);
    expect(oneClip(session(15, 0))).toBe(false);
  });

  it('ends the video where the switched clip ends, so the raw take never flashes up after it', () => {
    const p = cutUp(session());
    const piece = handPieces(p)[0];
    const back = bringBack(p, piece, 'switched');
    expect(videoRange(back).end).toBeCloseTo(piece.end, 2);
    expect(videoRange(back).start).toBe(videoRange(p).start);
    expect(scenesOf(back)[0].section.end).toBeCloseTo(piece.end, 2);
    expect(back.cut.segments.at(-1)!.end).toBeCloseTo(piece.end, 2);
    expect(handPieces(back)).toHaveLength(1);
    expect(handPieces(back)[0].back?.mediaId).toBe('switched');
    // Every moment of it is the switched one.
    expect(buildComposition(back)!.segments.every((s) => s.source?.id === `hand:${back.handSwitches![0].id}`)).toBe(true);
    const gone = dropBack(back, back.handSwitches![0].id);
    expect(gone.handSwitches).toEqual([]);
    expect(handPieces(gone)).toHaveLength(1);
  });

  it('only ever stops a video sooner', () => {
    const p = session();
    const { start, end } = videoRange(p);
    expect(endAt(p, end + 3)).toBe(p);
    expect(endAt(p, start)).toBe(p);
    const short = endAt(p, end - 0.25);
    expect(videoRange(short)).toEqual({ start, end: expect.closeTo(end - 0.25, 3) });
    expect(short.song!.sections.find((s) => s.id === 'after')!.start).toBeCloseTo(end - 0.25, 2);
  });
});

describe('the take they pick', () => {
  it('is the best one until they say, and then the one they said, in the video too', () => {
    const p = session();
    expect(shotTakes(p).map((t) => t.id)).toEqual([bestTake(p, 0)!.id]);
    const third = p.takes[2].id;
    const picked = pickHandTake(p, third);
    expect(shotTakes(picked).map((t) => t.id)).toEqual([third]);
    expect(picked.takes.filter((t) => t.kept).map((t) => t.id)).toEqual([third]);
    // Another take after that doesn't take its place.
    const { start, end } = videoRange(p);
    const more = addTake(picked, { source: 'record', scene: 0, fromSec: start, durationSec: end - start, fps: 30, mediaId: 'm6' });
    expect(shotTakes(more).map((t) => t.id)).toEqual([third]);
    // With a cut already there, it swaps in.
    const cut = pickHandTake(cutUp(p), third);
    expect(new Set(cut.cut.segments.map((s) => s.takeId))).toEqual(new Set([third]));
  });

  it("keeps a finished frame with the take it's of", () => {
    const [one, two] = [session().takes[0].id, session().takes[1].id];
    expect(one).not.toBe(two);
    let p = session();
    const [a, b] = [p.takes[0].id, p.takes[1].id];
    p = setHandLook(pickHandTake(p, a), 'frame-a', a);
    p = pickHandTake(p, b);
    expect(handLook(p, b)).toBeUndefined();
    p = setHandLook(p, 'frame-b', b);
    expect(handLook(pickHandTake(p, a), a)?.mediaId).toBe('frame-a');
    expect(handLook(pickHandTake(pickHandTake(p, a), b), b)?.mediaId).toBe('frame-b');
  });

  it("knows it went out, until there's something new to send", () => {
    const p = session();
    const id = shotTakes(p)[0].id;
    const sent = wentOut(setHandLook(pickHandTake(p, id), 'frame', id));
    expect(sent.byHand?.out).toBe(true);
    expect(setHandLook(sent, 'frame-2', id).byHand?.out).toBeUndefined();
    expect(setRoomShot(sent, 'room').byHand?.out).toBeUndefined();
    expect(setHeld(sent, 'standIn').byHand?.out).toBeUndefined();
    expect(pickHandTake(sent, p.takes[0].id).byHand?.out).toBeUndefined();
  });
});

describe('finishing it', () => {
  it('runs the rest by itself and makes nothing they never asked for', () => {
    let p = addBrollIdea(session(), 'Hands lighting a candle');
    p = { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => ({ ...i, fromInbox: undefined })) } };
    expect(p.broll.ideas.some((i) => i.keep)).toBe(true);
    const back = bringBack(p, handPieces(p)[0], 'switched');
    const done = finishByHand({ ...back, autonomy: 'ask' });
    expect(done.shootLocked).toBe(true);
    expect(done.autonomy).toBe('auto');
    expect(done.job?.stage).toBe('cut');
    expect(done.broll.ideas.some((i) => i.keep)).toBe(false);
    expect(done.skipped).toContain('broll');
    expect(currentStage(done)?.id).toBe('cut');
    expect(finishByHand(done)).toBe(done);
  });

  it('keeps what they did ask for: their own idea, and the hands when they turned them on', () => {
    const p = addBrollIdea(session(), 'My chain on the bar');
    const mine = finishByHand({ ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => (i.keep ? { ...i, fromInbox: true } : i)) } });
    expect(mine.broll.ideas.filter((i) => i.keep).map((i) => i.shot)).toEqual(['My chain on the bar']);
    expect(mine.skipped).not.toContain('broll');
    const hands = { ...session(), format: { ...session().format!, closeUps: true } };
    const on = finishByHand({ ...hands, broll: { ...hands.broll, ideas: hands.broll.ideas.map((i) => ({ ...i, keep: true })) } });
    expect(on.broll.ideas.filter((i) => i.keep).length).toBeGreaterThan(1);
  });

  it('says what to do at the switch in the order it gets done', () => {
    const steps = handSteps(setRoomShot(session(), 'room'), true);
    expect(steps[0]).toMatch(/as the source.*no vocals/);
    expect(steps[1]).toMatch(/Select/);
    expect(steps[2]).toMatch(/first reference and your room as the second/);
    expect(steps[3]).toMatch(/720p.*1080p/);
    expect(steps[4]).toMatch(/MP4/);
  });
});

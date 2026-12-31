import { describe, expect, it } from 'vitest';

import { addBrollIdea, addTake, approvePlan, canFollow, createProject, finishShooting, followShown, moveVideo, pickPart, roomForAll, setFormat, setRange, stopFollowing, videoRange } from '../actions';
import { cutawayWindows } from '../broll';
import { handPieces, switchWords } from '../byHand';
import { moveLine, setCrew } from '../crew';
import { cutsOf, fitOf, layTakes, needsHands, ONE_PASS_SEC, runsFor, takeLines, takesTitle, toYou } from '../follow';
import { guideFor, recordLabel, scenesOf, setBackgrounds, setSceneShot } from '../production';
import { barSec, withScenes } from '../samples';
import { storyboard } from '../storyboard';
import { shownFor, showVideo, videoWatched } from '../shown';
import type { Project, ShownTake, Song } from '../types';

// Shooting theirs like a video they showed: what it breaks down into, and how that lands on their own song.

/** A live session: one camera that never stops moving, and the band in three short cuts. */
const SESSION: ShownTake[] = [
  { who: 'artist', seconds: 7.6, from: 'medium', to: 'close', move: 'push', say: 'Start chest up and walk in to their face.' },
  { who: 'people', seconds: 2.9, from: 'close', to: 'close', move: 'sway', say: 'Close on the bass, drift with it.', player: 'bass' },
  { who: 'artist', seconds: 14.8, from: 'wide', to: 'medium', move: 'push', say: 'Start at their knees, back up to their shoes, then come back in to the waist.' },
  { who: 'people', seconds: 2.9, from: 'medium', to: 'close', move: 'still', say: 'On the drummer, tilt down to the sticks.', player: 'drums' },
  { who: 'artist', seconds: 11, from: 'wide', to: 'medium', move: 'push', say: 'Head to toe, hold it, then walk in slow.' },
  { who: 'people', seconds: 3.4, from: 'close', to: 'medium', move: 'sway', say: 'Off the sticks, over to the keys.', player: 'keys' },
  { who: 'artist', seconds: 8.6, from: 'medium', to: 'medium', move: 'arc', say: "They're chest up. Float around them." },
];
const song = (over: Partial<Song> = {}): Song =>
  withScenes({ id: 's', title: 'Mine', durationSec: 180, bpm: 82, downbeatSec: 0, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a', peaks: Array.from({ length: 360 }, (_, i) => (i > 120 && i < 240 ? 0.95 : 0.35)), ...over });
const shown = (takes: ShownTake[] = SESSION, s = song()): Project => {
  const p = showVideo(createProject({ song: s, formats: ['9:16'], path: 'ai' }), { from: 'clip' });
  return videoWatched(p, p.shown!.id, { saw: ['One camera, always moving'], hits: 'It never stops moving.', picks: [{ label: 'Never stop moving', why: 'x' }], takes });
};
const seconds = (x: { start: number; end: number }) => Math.round((x.end - x.start) * 10) / 10;

describe('the takes over a song', () => {
  it('are whole bars, in order, end to end, each with the cuts that come after it', () => {
    for (const bpm of [68, 82, 97, 140, 168]) {
      const s = song({ bpm });
      const bar = barSec(bpm);
      const laid = layTakes(s, { start: 20, end: 20 + runsFor(s, SESSION) }, SESSION);
      expect(laid).toHaveLength(4);
      expect(laid[0].start).toBe(20);
      laid.forEach((x, i) => {
        if (i) expect(x.start).toBeCloseTo(laid[i - 1].end, 2);
        const bars = (x.end - x.start) / bar;
        if (i < laid.length - 1) expect(Math.abs(bars - Math.round(bars))).toBeLessThan(0.02);
        // The artist's own part of it fits in one pass of the switch, like the take it follows did.
        const cut = x.cuts.at(-1);
        if (i < laid.length - 1) expect((cut?.start ?? x.end) - x.start).toBeLessThanOrEqual(ONE_PASS_SEC);
        if (cut) expect(cut.end).toBeCloseTo(x.end, 2);
      });
      expect(laid.map((x) => x.take.say)).toEqual(SESSION.filter((t) => t.who === 'artist').map((t) => t.say));
    }
  });

  it('stop where a short part stops, go around again for a long one, and end on the artist', () => {
    const s = song();
    const short = layTakes(s, { start: 0, end: 15 }, SESSION);
    expect(short).toHaveLength(2);
    expect(short[1].end).toBe(15);
    expect(short[1].cuts).toEqual([]);
    // A few seconds more than it runs: the last one holds a little longer.
    const over = layTakes(s, { start: 0, end: runsFor(s, SESSION) + 5 }, SESSION);
    expect(over).toHaveLength(4);
    const long = layTakes(s, { start: 0, end: 110 }, SESSION);
    expect(long.length).toBeGreaterThan(6);
    expect(long.at(-1)!.end).toBe(110);
    expect(long.at(-1)!.cuts.every((c) => c.end < 110)).toBe(true);
    // A video that opens on the band: that's the front of their first take.
    const opens = layTakes(s, { start: 0, end: 30 }, [SESSION[1], ...SESSION]);
    expect(opens[0].start).toBe(0);
    expect(opens[0].cuts[0].start).toBe(0);
    expect(layTakes(s, { start: 0, end: 30 }, SESSION.filter((t) => t.who !== 'artist'))).toEqual([]);
  });
});

describe('shooting theirs like it', () => {
  it('lays the scenes out like the takes, over as much of the song as they run', () => {
    const p = shown();
    expect(canFollow(p)).toBe(true);
    const f = followShown(p);
    expect(f.follow).toHaveLength(7);
    expect(f.partPicked).toBe(true);
    const range = videoRange(f);
    expect(range.end - range.start).toBeGreaterThan(48);
    expect(range.end - range.start).toBeLessThan(55);
    // From where the song hits.
    expect(range.start).toBeGreaterThan(40);
    const scenes = scenesOf(f);
    expect(scenes).toHaveLength(4);
    expect(scenes.every((x) => f.looks[x.section.id])).toBe(true);
    expect(cutsOf(f).map((c) => c.take.player)).toEqual(['bass', 'drums', 'keys']);
    // Twice is once.
    expect(followShown(f)).toBe(f);
    // Takes that run get a light hand with the effects, and a fast one keeps what was there.
    expect(p.fx.intensity).toBe('Hype');
    expect(f.fx.intensity).toBe('Clean');
    expect(stopFollowing(f).fx.intensity).toBe('Hype');
    expect(followShown(shown(SESSION.map((t) => ({ ...t, seconds: 2 })))).fx.intensity).toBe('Hype');
  });

  it('keeps the part they picked, and lays it out again when they pick another', () => {
    const picked = pickPart(shown(), 'snippet', { start: 60, end: 60 + 5 * barSec(82) });
    const f = followShown(picked);
    expect(videoRange(f)).toEqual(videoRange(picked));
    expect(scenesOf(f)).toHaveLength(2);
    const wider = setRange(f, { start: 60, end: 60 + 17 * barSec(82) });
    expect(scenesOf(wider)).toHaveLength(4);
    expect(wider.shotCalls!['scene-2'].say).toMatch(/shoes/);
  });

  it('says how much of it fits, and makes room for all of it when they want that', () => {
    const bar = barSec(82);
    const f = followShown(pickPart(shown(), 'snippet', { start: 60, end: 60 + 5 * bar }));
    expect(fitOf(f)).toEqual({ takes: 2, of: 4, seconds: runsFor(f.song!, SESSION) });
    const all = roomForAll(f);
    expect(videoRange(all).start).toBeCloseTo(videoRange(f).start, 1);
    expect(fitOf(all)).toMatchObject({ takes: 4, of: 4 });
    // Picked right at the end of the song: it starts earlier, so there's room.
    const late = roomForAll(followShown(pickPart(shown(), 'snippet', { start: 180 - 5 * bar, end: 180 })));
    expect(fitOf(late)).toMatchObject({ takes: 4 });
    expect(videoRange(late).end).toBeLessThanOrEqual(180);
    expect(fitOf(shown())).toBeUndefined();
    expect(roomForAll(shown()).range).toEqual(shown().range);
    expect(needsHands(SESSION)).toBe(true);
    expect(needsHands([{ ...SESSION[0], move: 'still' }, SESSION[1]])).toBe(false);
  });

  it('gives those cuts to what they asked for first, then to the director, and adds none of its own', () => {
    let p = followShown(shown());
    p = addBrollIdea(p, 'My chain on the table');
    p = approvePlan(setBackgrounds(p, 'real'));
    const kept = p.broll.ideas.filter((i) => i.keep && i.at !== undefined);
    expect(kept).toHaveLength(3);
    expect(kept.map((i) => i.at)).toEqual(cutsOf(p).map((c) => c.start));
    expect(kept[0].shot).toBe('My chain on the table');
    expect(kept.every((i) => i.pin)).toBe(true);
    // Close-ups of the band turned off: the places are there, with nothing in them.
    const off = approvePlan(setBackgrounds(followShown(setFormat(shown(), { mode: 'band', preset: 'bar', closeUps: false })), 'real'));
    expect(off.broll.ideas.map((i) => i.keep)).toEqual([false, false, false]);
    expect(cutawayWindows(off)).toEqual([]);
  });

  it('tells whoever holds the phone what to do, in every scene, and the director leaves it alone', () => {
    let p = approvePlan(setBackgrounds(followShown(shown()), 'real'));
    expect(p.guides).toHaveLength(4);
    expect(p.guides!.map((g) => g.framing)).toEqual(['medium', 'wide', 'wide', 'medium']);
    expect(moveLine(p.guides![0])).toBe('Start chest up and walk in to their face.');
    expect(p.guides![1].steps.join(' ')).toContain('Someone filming: Start at their knees');
    expect(setSceneShot(p, 0, 'close', { by: 'director', why: 'Closer' })).toBe(p);
    // Their own call is theirs: it isn't that take anymore.
    p = setSceneShot(p, 0, 'close', { by: 'artist' });
    expect(p.guides![0].say).toBeUndefined();
    expect(guideFor(scenesOf(p)[1], p).say).toMatch(/shoes/);
  });

  it('is the band in every cut of a live band, right where the takes put it, and it stays there', () => {
    const p = approvePlan(setBackgrounds(followShown(setFormat(shown(), { mode: 'band', preset: 'bar' })), 'real'));
    expect(scenesOf(p)).toHaveLength(4);
    const cuts = cutsOf(p);
    const ideas = p.broll.ideas;
    expect(ideas.map((i) => i.id)).toEqual(['band-bass-1', 'band-drums-2', 'band-keys-3']);
    expect(ideas.map((i) => i.at)).toEqual(cuts.map((c) => c.start));
    expect(ideas.every((i) => i.keep && i.pin)).toBe(true);
    // The whole video slides somewhere else in the song before anything's shot: the cuts come along.
    const moved = moveVideo(p, videoRange(p).start - 4 * barSec(82));
    expect(moved.broll.ideas.map((i) => i.at)).toEqual(cutsOf(moved).map((c) => c.start));
    expect(moved.broll.ideas[0].at).toBeLessThan(ideas[0].at!);
    expect(moved.guides).toHaveLength(4);
  });

  it('is on the board as takes, each with what to do, and the setup says nothing about a phone that never moves', () => {
    const p = approvePlan(setBackgrounds(followShown(setFormat(shown(), { mode: 'band', preset: 'bar' })), 'real'));
    const board = storyboard(p);
    expect(board).toMatchObject({ title: 'Live band', oneTake: false, steps: [] });
    expect(board.line).toMatch(/^0:5\d · 4 takes · 3 cutaways · shot where you are$/);
    expect(board.frames.map((f) => f.title)).toEqual(['Take 1', expect.any(String), 'Take 2', expect.any(String), 'Take 3', expect.any(String), 'Take 4']);
    expect(board.frames[0].what).toBe('Start chest up and walk in to your face.');
    expect(recordLabel(p, 1)).toMatch(/^Take 2 · try 1 · Wide/);
    const steps = p.guides![0].steps.join(' ');
    expect(steps).toContain('A real mic in your hand');
    expect(steps).not.toMatch(/never moves/);
    // One take of it, nothing to follow: like it always was.
    const one = approvePlan(setBackgrounds(setFormat(shown(), { mode: 'band', preset: 'bar' }), 'real'));
    expect(storyboard(one)).toMatchObject({ oneTake: true, frames: expect.arrayContaining([expect.objectContaining({ title: 'Old bar session' })]) });
    expect(one.guides![0].steps.join(' ')).toMatch(/never moves/);
  });

  it('goes out to be switched one take at a time, without what the cuts cover', () => {
    let p = approvePlan(setBackgrounds(followShown(setFormat(shown(), { mode: 'band', preset: 'bar' })), 'real'));
    for (const s of scenesOf(p)) p = addTake(p, { source: 'record', scene: s.index, fromSec: s.section.start, durationSec: s.section.end - s.section.start, fps: 30, mediaId: `m${s.index}` });
    p = finishShooting(p);
    const pieces = handPieces(p);
    expect(pieces).toHaveLength(4);
    for (const x of pieces) expect(x.end - x.start).toBeLessThanOrEqual(ONE_PASS_SEC + 0.01);
    const covered = cutawayWindows(p);
    expect(covered).toHaveLength(3);
    for (const x of pieces) expect(covered.every((w) => w.end <= x.start + 0.05 || w.start >= x.end - 0.05)).toBe(true);
    expect(pieces.map(seconds)).toEqual([8.8, 14.6, 11.7, expect.any(Number)]);
    // The switch is told the camera moves, because it does. On a stand, it's told it doesn't.
    expect(switchWords(p)).toMatch(/camera moves exactly the way it was filmed/);
    const alone = setFormat(shown(), { mode: 'band', preset: 'bar' });
    expect(switchWords(alone)).toMatch(/camera is locked off/);
    expect(switchWords(setCrew(alone, true))).toMatch(/camera moves exactly/);
  });

  it('can be let go of, and nothing of it stays', () => {
    const before = shown();
    const back = stopFollowing(followShown(before));
    expect(back.follow).toBeUndefined();
    expect(back.shotCalls).toBeUndefined();
    expect(back.broll.ideas.some((i) => i.pin)).toBe(false);
    expect(scenesOf(back).every((s) => s.section.end - s.section.start > 12)).toBe(true);
    // Locked, it's the plan.
    const locked = approvePlan(setBackgrounds(followShown(before), 'real'));
    expect(stopFollowing(locked)).toBe(locked);
    expect(canFollow(locked)).toBe(false);
  });
});

describe('said out loud', () => {
  it('is a line for each take, turned around for the artist', () => {
    expect(takesTitle(SESSION)).toBe('4 takes of you, 3 cuts to the band');
    expect(takesTitle([SESSION[0], { ...SESSION[1], who: 'else', player: undefined }])).toBe('1 take of you, 1 cutaway');
    const lines = takeLines(SESSION);
    expect(lines[0]).toEqual({ n: 1, seconds: '8 seconds', say: 'Start chest up and walk in to your face.' });
    expect(lines[1]).toEqual({ seconds: '3 seconds', say: 'Cut to the bass.' });
    expect(lines[3].say).toBe('Cut to the drummer.');
    expect(lines[6]).toMatchObject({ n: 4, say: "You're chest up. Float around you." });
    expect(toYou('They stay put. Circle them.')).toBe('You stay put. Circle you.');
  });

  it('is what the director knows about it', () => {
    const p = shown();
    expect(shownFor(p)).toMatchObject({ takes: expect.arrayContaining(['Take 1, 8 seconds: Start chest up and walk in to your face.', '3 seconds: Cut to the bass.']), following: undefined });
    expect(shownFor(followShown(p))).toMatchObject({ following: true });
  });
});

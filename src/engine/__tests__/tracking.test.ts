import { describe, expect, it } from 'vitest';

import { addTake, approvePlan, createProject, followShown, pickPart, setFormat, videoRange } from '../actions';
import { applyCommand, parseCommands } from '../agent';
import { cueNow, guideNow } from '../bits';
import { switchWords } from '../byHand';
import { filming, friendFilms, onFollowStand, setCrew, setFilming, standFollows, withoutFriend } from '../crew';
import { approvePhone, approveSpot, onSet } from '../onSet';
import { planSoFar } from '../planTalk';
import { lockScene, scenesOf, setBackgrounds } from '../production';
import { withScenes } from '../samples';
import { showVideo, videoWatched } from '../shown';
import { markBoardSeen } from '../storyboard';
import { summarize } from '../summary';
import type { Project, SetGuide, ShownTake, Song } from '../types';

// A stand or a gimbal that turns with their face. It can't come closer, so the artist walks the move, and everything
// they're told is about their feet.

const song: Song = withScenes({ id: 's', title: 'I Need', durationSec: 146, bpm: 79, downbeatSec: 0.02, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'need' });
const TAKES: ShownTake[] = [
  { who: 'artist', seconds: 7.6, from: 'medium', to: 'close', move: 'push', say: 'Walk in to their face.' },
  { who: 'artist', seconds: 14.8, from: 'wide', to: 'medium', move: 'push', say: 'Start at their knees.' },
  { who: 'artist', seconds: 9, from: 'close', to: 'wide', move: 'pull', say: 'Back away from them.' },
];
const band = (seconds = 12.6): Project => pickPart(setBackgrounds(setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'band', preset: 'bar' }), 'real'), 'snippet', { start: 10.6, end: 10.6 + seconds });
const planned = (p: Project) => markBoardSeen(approvePlan(p));

describe('who has the phone', () => {
  it('goes between the three, and remembers the stand and the friend', () => {
    const p = band();
    expect(filming(p)).toBe('stand');
    const on = setFilming(p, 'follows');
    expect([standFollows(on), friendFilms(on), on.crew]).toEqual([true, false, { friend: false, follows: true }]);
    expect(setFilming(on, 'follows')).toBe(on);
    const dre = setFilming(on, 'friend', 'Dre');
    expect(friendFilms(dre)).toBe(true);
    expect(standFollows(dre)).toBe(false);
    // Dre goes home: it's back on the stand they had.
    expect(filming(withoutFriend(dre))).toBe('follows');
    expect(withoutFriend(dre).crew?.name).toBe('Dre');
    expect(filming(setCrew(dre, false))).toBe('stand');
    expect(filming(withoutFriend(setCrew(setCrew(p, true), true)))).toBe('stand');
  });

  it('has them check the frame again when it moves to another stand', () => {
    const p = planned(band());
    const set = approvePhone(approveSpot(p));
    expect(onSet(set)?.step).toBe('roll');
    expect(onSet(setFilming(set, 'follows'))?.step).toBe('phone');
    expect(onSet(approvePhone(setFilming(set, 'follows')))?.step).toBe('roll');
  });
});

describe('a take on it', () => {
  it('makes a still band take one they walk in, from where their shoes are in it to chest up', () => {
    const still = guideNow(planned(band()), 0)!;
    expect(still.walk).toBeUndefined();
    const g = guideNow(planned(setFilming(band(), 'follows')), 0)!;
    expect(g).toMatchObject({ move: 'push', angle: 'level', camera: { x: 0, height: 1.5 }, walk: { from: [0, 0] } });
    // Eight feet, give or take: a level phone at chin height sees the floor from there, and not from closer.
    expect(g.camera.z).toBeGreaterThan(2.2);
    expect(g.camera.z).toBeLessThan(2.8);
    expect(g.camera.height / g.camera.z).toBeLessThan(34.6 / 2 / g.lensMm);
    expect(g.camera.z - g.walk!.to[1]).toBeCloseTo(0.7, 1);
    expect(g.walk!.say).toMatch(/^Start on your mark and walk right at the phone\. It's only about 3 steps.* You end chest up, about 2 feet away\.$/);
    expect(g.walk!.cue).toBe('Walk it in slow, about 3 steps');
    expect(g.why).toMatch(/turns with you/);
  });

  it('says it once, for the stand they have: nothing about a tripod, a friend or a phone that never moves', () => {
    const g = guideNow(planned(setFilming(band(), 'follows')), 0)!;
    const all = g.steps.join(' ');
    expect(all).not.toMatch(/tripod|never moves|Propped up|Someone filming|chest height/);
    expect(g.steps.filter((s) => /^Phone upright on your stand, about 8 feet away, chin height, level\./.test(s))).toHaveLength(1);
    expect(all).toMatch(/A real mic in your hand/);
    expect(all).toMatch(/Two big steps between you and the wall, for the band\./);
    expect(g.steps.indexOf(g.walk!.say)).toBeGreaterThan(g.steps.findIndex((s) => /on your stand/.test(s)));
    // The room it takes is from where this phone goes.
    const room = all.match(/about ([\d.]+) m .*?(clear in front of you|from the wall)/);
    expect(Number(room![1])).toBeGreaterThanOrEqual(Math.round(g.camera.z * 10) / 10);
  });

  it('comes in, backs up and comes in again when it runs long', () => {
    const g = guideNow(planned(setFilming(band(70), 'follows')), 0)!;
    expect(g.walk).toMatchObject({ back: true, cue: 'Come in slow, back up, come in again' });
    expect(g.walk!.say).toMatch(/Save the closest one/);
  });

  it('walks the takes of a video they showed', () => {
    const shown = showVideo(createProject({ song, formats: ['9:16'], path: 'ai' }), { from: 'clip' });
    const p = followShown(setFormat(videoWatched(shown, shown.shown!.id, { saw: ['x'], hits: 'y', picks: [{ label: 'z', why: '' }], takes: TAKES }), { mode: 'band', preset: 'bar' }));
    const own = planned(setFilming(setBackgrounds(p, 'real'), 'follows'));
    const [one, two, three] = scenesOf(own).map((s) => guideNow(own, s.index)!);
    // What was said to somebody holding it isn't said to them.
    for (const g of [one, two, three]) expect(g.say).toBeUndefined();
    expect(one.walk!.say).toMatch(/It's only about a step, so take the whole part to do it\. You end chest up/);
    expect(two.walk!.say).toMatch(/You end waist up, about 4 feet away/);
    expect(three.walk).toMatchObject({ to: [0, 0] });
    expect(three.walk!.say).toMatch(/^Start right up on the phone, about 2 feet away, and back up slow until you're on your mark/);
    expect(switchWords(own)).toMatch(/stands in one spot\. If it turns/);
    expect(switchWords(setFilming(own, 'friend'))).toMatch(/handheld/);
  });

  it("holds still when what's behind them gets made new, here or by hand", () => {
    const real = planned(setFilming(band(), 'follows'));
    expect(guideNow(real, 0)!.walk).toBeDefined();
    // The picture of the bar with the band in it: that take's on its way to the switch.
    const g = guideNow({ ...real, room: { mediaId: 'room-1', words: 'a bar', tries: 1 } }, 0)!;
    expect(g.walk).toBeUndefined();
    expect(g.hold).toMatch(/^Turn the face tracking off for this one/);
    expect(g.steps).toContain(g.hold);
    expect(g.move).toBe('still');
    const away = planned(setFilming(pickPart(setBackgrounds(setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'band', preset: 'bar' }), 'new'), 'snippet', { start: 10, end: 25 }), 'follows'));
    expect(guideNow(away, 0)).toMatchObject({ hold: g.hold });
    expect(onSet(approveSpot({ ...real, room: { mediaId: 'room-1', words: 'a bar', tries: 1 } }))?.phone).toMatch(/Face tracking off for this one\.$/);
  });

  it('leaves them where they are when they sit, and goes side to side or around it', () => {
    const base = guideNow(planned(band()), 0)!;
    const as = (more: Partial<SetGuide>) => onFollowStand({ ...base, ...more }, 15);
    expect(as({ pose: 'sit', move: 'push' }).walk).toMatchObject({ from: [0, 0], to: [0, 0] });
    expect(as({ pose: 'sit', move: 'push' }).walk!.cue).toBeUndefined();
    expect(as({ framing: 'close', move: 'push' }).move).toBe('still');
    expect(as({ move: 'sway' }).walk).toMatchObject({ back: true });
    expect(as({ move: 'arc' }).walk).toMatchObject({ around: true, back: true });
    // Those stay as far from it as they were, so the phone stays as high as it was.
    expect(as({ move: 'arc' }).camera).toEqual(base.camera);
    // Held sideways it sees less of the floor, so it's tipped down for it.
    expect(as({ upright: false, move: 'push' }).steps.join(' ')).toMatch(/tipped down until your shoes are in/);
  });

  it('is never walked in a setup where the phone holds still for all of its bits', () => {
    const p = planned({ ...setFilming(setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'snippet', preset: 'white' }), 'follows'), range: { start: 10, end: 25 } });
    expect(guideNow(p, 0)).toMatchObject({ bit: { id: 'walk' } });
    expect(guideNow(p, 0)!.walk).toBeUndefined();
  });
});

describe('the director knows', () => {
  it('on set, on the plan, and what stays up while it rolls', () => {
    const p = planned(setFilming(band(), 'follows'));
    const now = onSet(approveSpot(p))!;
    expect(now.step).toBe('phone');
    expect(now.phone).toMatch(/on your stand.*Get it locked on your face before the song starts\.$/);
    expect(now.move).toMatch(/walk right at the phone/);
    expect(cueNow(p, 0)).toBe('Walk it in slow, about 3 steps');
    expect(cueNow(planned(band()), 0)).toBeUndefined();
    expect(cueNow(setFilming(p, 'friend'), 0)).toBeTruthy();
    expect(summarize(p).crew).toEqual({ filming: 'a stand that turns with their face' });
    expect(planSoFar(setFilming(band(), 'follows')).find((x) => x.id === 'crew')?.value).toBe('Just you, on a stand that turns with you');
  });

  it('hears it said', () => {
    const p = band();
    for (const said of ["it's on my gimbal", 'I got a stand that follows my face', 'the tripod tracks me', 'using face tracking']) expect(parseCommands(said, p), said).toContainEqual({ type: 'setCrew', friend: false, follows: true });
    expect(parseCommands('follow the beat harder', p).some((c) => c.type === 'setCrew')).toBe(false);
    const done = applyCommand(p, { type: 'setCrew', friend: false, follows: true });
    expect(standFollows(done.project)).toBe(true);
    expect(done.note).toMatch(/you do the walking/);
    expect(applyCommand(done.project, { type: 'setCrew', friend: false, follows: true }).note).toBe('');
  });

  it('keeps the takes when it changes', () => {
    let p = planned(band());
    p = lockScene(addTake(p, { source: 'record', scene: 0, fromSec: videoRange(p).start, durationSec: 12, fps: 30, mediaId: 'm' }), 0);
    expect(setFilming(p, 'follows').takes).toBe(p.takes);
  });
});

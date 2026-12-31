import { describe, expect, it } from 'vitest';

import { buildComposition } from '../../media/composition';
import { addTake, approvePlan, buildCut, createProject, finishShooting, followShown, setFormat, updateBroll, videoRange } from '../actions';
import { bandCutTitle, handsOf, playedOver, startsIn } from '../bandShots';
import { handLook, handLooks, handSteps, placeWords, roomShot, setHandLook, setHandRoom, setHandWords, setHeld, setRoomShot, shotTakes, switchWords } from '../byHand';
import { cutawayWindows } from '../broll';
import { lockScene, scenesOf, setBackgrounds } from '../production';
import { barSec, withScenes } from '../samples';
import { showVideo, videoWatched } from '../shown';
import type { Project, ShownTake, Song } from '../types';

// One picture of the room, and everything that comes from it: a finished frame for every take, and the band's hands
// played to the song.

const TAKES: ShownTake[] = [
  { who: 'artist', seconds: 7.6, from: 'medium', to: 'close', move: 'push', say: 'Walk in to their face.' },
  { who: 'people', seconds: 2.9, from: 'close', to: 'close', move: 'sway', say: 'On the bass.', player: 'bass' },
  { who: 'artist', seconds: 14.8, from: 'wide', to: 'medium', move: 'push', say: 'Start at their knees.' },
  { who: 'people', seconds: 2.9, from: 'medium', to: 'close', move: 'still', say: 'On the drummer.', player: 'drums' },
  { who: 'artist', seconds: 11, from: 'wide', to: 'medium', move: 'push', say: 'Head to toe.' },
];
const song: Song = withScenes({ id: 's', title: 'Mine', durationSec: 120, bpm: 82, downbeatSec: 0.3, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a' });
/** Three takes of a band session, shot. */
function session(): Project {
  let p = showVideo(createProject({ song, formats: ['9:16'], path: 'ai' }), { from: 'clip' });
  p = videoWatched(p, p.shown!.id, { saw: ['x'], hits: 'y', picks: [{ label: 'z', why: '' }], takes: TAKES });
  p = approvePlan(setBackgrounds(followShown(setFormat(p, { mode: 'band', preset: 'bar' })), 'real'));
  for (const s of scenesOf(p)) p = lockScene(addTake(p, { source: 'record', scene: s.index, fromSec: s.section.start, durationSec: s.section.end - s.section.start, fps: 30, mediaId: `m${s.index}` }), s.index);
  return finishShooting(p);
}

describe('the picture of the room', () => {
  it('is good for this place and these players, and no other', () => {
    const p = session();
    expect(roomShot(p)).toBeUndefined();
    const made = setRoomShot(p, 'room-1');
    expect(roomShot(made)).toMatchObject({ mediaId: 'room-1', tries: 1 });
    expect(roomShot(setHandRoom(made, 'loft'))).toBeUndefined();
    expect(roomShot(setHandWords(made, 'A church basement with one bulb'))).toBeUndefined();
    // Somebody new in the band isn't in the picture.
    expect(roomShot({ ...made, format: { ...made.format!, band: ['drums', 'horns'] } })).toBeUndefined();
    // Typed back to what it was, it's good again.
    expect(roomShot(setHandWords(setHandWords(made, 'A church basement'), placeWords(made)))).toBeDefined();
  });

  it('goes with every finished frame, and a new one lets go of the frames made from the old one', () => {
    const p = setRoomShot(session(), 'room-1');
    expect(switchWords(session())).not.toContain('@Image');
    expect(switchWords(p)).toMatch(/^@Image1 is how this shot looks finished\. @Image2 is the same room and the same band/);
    expect(handSteps(p).join(' ')).toMatch(/first reference and your room as the second/);
    expect(handSteps(session()).join(' ')).toMatch(/Add the finished frame as the reference/);
    const [one, two] = shotTakes(p).map((t) => t.id);
    const framed = setHandLook(setHandLook(p, 'frame-1', one), 'frame-2', two);
    expect(handLooks(framed)).toEqual(['frame-1', 'frame-2']);
    expect(handLooks(setRoomShot(framed, 'room-2'))).toEqual([]);
    expect(setRoomShot(framed, 'room-2').room).toMatchObject({ mediaId: 'room-2', tries: 2 });
  });
});

describe('a finished frame for each take', () => {
  it('is kept by take, and counted by take', () => {
    const p = session();
    const [one, two, three] = shotTakes(p).map((t) => t.id);
    let q = setHandLook(p, 'a', one);
    q = setHandLook(q, 'b', two);
    q = setHandLook(q, 'c', two);
    expect(handLook(q, one)).toEqual({ mediaId: 'a', tries: 1 });
    expect(handLook(q)).toEqual({ mediaId: 'a', tries: 1 });
    expect(handLook(q, two)).toEqual({ mediaId: 'c', tries: 2 });
    expect(handLook(q, three)).toBeUndefined();
    // What's in their hand changed: none of them fit.
    expect(handLooks(setHeld(q, 'standIn'))).toEqual([]);
    expect(handLooks(setHandRoom(q, 'loft'))).toEqual([]);
  });
});

describe('the hands, played to the song', () => {
  it('are named by whose they are, however many times they come up', () => {
    expect(handsOf({ id: 'band-drums' })).toBe('drums');
    expect(handsOf({ id: 'band-keys-3' })).toBe('keys');
    expect(handsOf({ id: 'band-kazoo-1' })).toBeUndefined();
    expect(handsOf({ id: 'broll-1' })).toBeUndefined();
    expect(bandCutTitle({ id: 'band-dj-2' })).toBe('The DJ');
  });

  it('get a little of the song on both sides, in whole seconds, and know where the beat falls', () => {
    const over = playedOver(song, { at: 20, durationSec: 2.93 });
    expect(over.seconds).toBe(5);
    expect(over.from).toBeCloseTo(18.965, 2);
    expect(over.beats.length).toBeGreaterThanOrEqual(6);
    const beat = 60 / 82;
    over.beats.forEach((b, i) => {
      const inSong = over.from + b.t - song.downbeatSec;
      expect(Math.abs(inSong / beat - Math.round(inSong / beat))).toBeLessThan(0.02);
      expect(b.one).toBe(Math.round(inSong / beat) % 4 === 0);
      if (i) expect(b.t).toBeGreaterThan(over.beats[i - 1].t);
    });
    expect(over.beats.every((b) => b.t >= 0 && b.t < 5)).toBe(true);
    // At the very top of the song, and at the very end, there's nothing on the other side.
    expect(playedOver(song, { at: 0, durationSec: 2.9 }).from).toBe(0);
    const last = playedOver(song, { at: 117.1, durationSec: 2.9 });
    expect(last.from + last.seconds).toBeLessThanOrEqual(120);
    expect(playedOver(song, { at: 20, durationSec: 0.8 }).seconds).toBe(3);
  });

  it('start in their own file wherever that puts them on the beat', () => {
    const idea = { at: 20, durationSec: 2.9 };
    expect(startsIn(idea, 18.965, 5)).toBeCloseTo(1.035, 3);
    // It came back a fifth of a second late on the song.
    expect(startsIn(idea, 18.765, 5)).toBeCloseTo(1.235, 3);
    // Never past either end of it.
    expect(startsIn(idea, 21, 5)).toBe(0);
    expect(startsIn(idea, 10, 5)).toBeCloseTo(2.1, 3);

    let p = session();
    p = { ...p, cut: { ...p.cut, segments: buildCut(p), locked: true } };
    const cut = p.broll.ideas.find((i) => i.at !== undefined && handsOf(i))!;
    p = { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => (i.id === cut.id ? { ...i, status: 'clip' as const } : i)) } };
    const shown = (q: Project) => buildComposition(q)!.segments.find((s) => s.kind === 'broll' && s.source?.id === `broll:${cut.id}`)!;
    expect(shown(updateBroll(p, cut.id, { mediaId: 'clip' })).source!.mediaAt).toBe(0);
    const played = shown(updateBroll(p, cut.id, { mediaId: 'clip', inAt: 0.9 }));
    expect(played.source!.mediaAt).toBeCloseTo(0.9, 3);
    expect(played.start).toBeCloseTo(cut.at!, 2);
    expect(cutawayWindows(p).length).toBeGreaterThan(0);
    expect(videoRange(p).end - videoRange(p).start).toBeGreaterThan(10 * barSec(82));
  });
});

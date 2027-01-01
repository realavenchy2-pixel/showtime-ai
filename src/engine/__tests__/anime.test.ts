import { describe, expect, it } from 'vitest';

import { createProject, exportVideo, settle, videoRange } from '../actions';
import { runAgent } from '../agent';
import {
  animeAims,
  animeBusy,
  animeCues,
  animeLine,
  animeMedia,
  animeNeeds,
  animePart,
  animeProgress,
  animeSays,
  animeSlots,
  animeStarted,
  animeStep,
  animeStopped,
  animeWords,
  animeWriteFailed,
  animeWriting,
  boardAsk,
  heroCheck,
  heroDrawn,
  heroFailed,
  heroMaking,
  holdShot,
  redoHero,
  redoShotOf,
  relineAnime,
  rethinkAnime,
  seePicturesFirst,
  setAnimeBoard,
  setAnimeLyrics,
  setAnimeSetup,
  setAnimeWords,
  settleAnime,
  shotDrawn,
  shotFailed,
  shotMaking,
  shotMoved,
  shotStarted,
  shotWritten,
  startAnime,
  swapShot,
  wordsIn,
} from '../anime';
import { energyIn } from '../energy';
import { kindOf, priceLine, videoPrice } from '../pricing';
import { barSec, DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import type { Project, Song } from '../types';
import { versionSlug } from '../versions';

const demo = () => withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true });
/** An uploaded song: a downbeat that isn't at zero, no words yet, and the loudest stretch near the end. */
const upload = (over: Partial<Song> = {}): Song =>
  withScenes({ id: 's', title: 'Mine', durationSec: 180, bpm: 140, downbeatSec: 0.37, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a', peaks: Array.from({ length: 360 }, (_, i) => (i > 200 && i < 260 ? 0.95 : 0.35)), ...over });
const project = (song: Song = demo()): Project => createProject({ song, formats: ['9:16'], path: 'vision' });
const started = (song?: Song, seconds = 15) => startAnime(project(song), { seconds });

const written = (n: number) => ({ beat: `Beat ${n}`, frame: `Frame ${n}`, motion: `Motion ${n}`, camera: 'Low, push in' });
const boarded = (p = started()) => setAnimeBoard(p, { title: 'Red coat', hero: 'Tall, long locs', world: 'A city of bridges', note: 'You run it.', shots: p.anime!.shots.map((_, i) => written(i + 1)) });
const drawn = (p = boarded()) => p.anime!.shots.reduce((q, s, i) => shotDrawn(q, s.id, { mediaId: `art-${i}` }), heroDrawn(p, { mediaId: 'hero' }));
const alive = (p = drawn()) => p.anime!.shots.reduce((q, s, i) => shotMoved(q, s.id, { mediaId: `clip-${i}` }), p);

describe('where the shots cut', () => {
  const songs: [string, Song][] = [
    ['fast', upload()],
    ['slow', upload({ bpm: 70, downbeatSec: 1.1 })],
    ['odd tempo', upload({ bpm: 97.3, downbeatSec: 2.21 })],
    ['demo', demo()],
  ];
  it.each(songs)('on the beat, end to end, never too short to read or too long to hold: %s', (_, song) => {
    for (const seconds of [15, 30]) {
      const part = animePart(song, seconds);
      expect(Math.abs(part.end - part.start - seconds)).toBeLessThan(barSec(song.bpm));
      const slots = animeSlots(song, part);
      expect(slots.length).toBeGreaterThanOrEqual(4);
      expect(slots.length).toBeLessThanOrEqual(10);
      expect(slots[0].start).toBe(part.start);
      expect(slots.at(-1)!.end).toBe(part.end);
      const half = barSec(song.bpm) / 2;
      slots.forEach((s, i) => {
        if (i) expect(s.start).toBe(slots[i - 1].end);
        const along = (s.start - song.downbeatSec) / half;
        expect(Math.abs(along - Math.round(along))).toBeLessThan(0.01);
        expect(s.end - s.start).toBeGreaterThan(1.4);
        expect(s.end - s.start).toBeLessThan(5.2);
      });
      // It opens on something and lands on something.
      const lengths = slots.map((s) => s.end - s.start);
      expect(lengths.at(-1)!).toBeGreaterThanOrEqual(Math.max(...lengths) - 0.01);
    }
  });

  it('takes the part they picked, and the hardest one when they did not', () => {
    const song = upload();
    expect(animePart(song, 15).start).toBeGreaterThan(95);
    expect(Math.abs(animePart(song, 15, 42).start - 42)).toBeLessThanOrEqual(barSec(140) / 2 + 0.001);
    // Near the end it slides back to fit.
    const late = animePart(song, 30, 178);
    expect(late.end).toBeLessThanOrEqual(180);
    expect(late.end - late.start).toBeGreaterThan(28);
    // A song shorter than the snippet is all of it.
    expect(animePart(upload({ durationSec: 14 }), 15)).toEqual({ start: 0, end: 14 });
  });
});

describe('setting it up', () => {
  it('turns a new project into a snippet that costs $6, or $10 for half a minute, and has nothing to shoot', () => {
    const p = started();
    expect(p.anime).toMatchObject({ style: 'gloss', seconds: 15, hero: { who: 'made' } });
    expect([kindOf(p), videoPrice(p), priceLine(p, { free: true })]).toEqual(['anime', 6, '$6: 15 seconds of anime, a couple of redos included']);
    const long = setAnimeSetup(p, { seconds: 30, style: 'game' });
    expect([kindOf(long), videoPrice(long), priceLine(long)]).toEqual(['anime30', 10, '$10: 30 seconds of game, a couple of redos included']);
    expect(animeStep(p.anime!)).toBe('setup');
    // The autopilot has nothing to do here: no plan, no cut, no b-roll.
    expect(runAgent(p)).toBe(p);
    expect(p.messages.length).toBe(project().messages.length);
  });

  it("keeps what they've put in when the length or the part changes, and lays the shots out again", () => {
    let p = setAnimeSetup(started(upload()), { style: 'ink', idea: 'Racing a storm', who: 'me', photoId: 'selfie', asked: 'Give me a sword' });
    const six = p.anime!.shots.length;
    p = setAnimeSetup(p, { seconds: 30 });
    expect(p.anime!.shots.length).toBeGreaterThan(six);
    expect(p.anime).toMatchObject({ style: 'ink', idea: 'Racing a storm', seconds: 30, hero: { who: 'me', photoId: 'selfie', asked: 'Give me a sword' } });
    p = setAnimeSetup(p, { from: 20 });
    expect(Math.abs(videoRange(p).start - 20)).toBeLessThan(1);
    expect(p.anime!.shots[0].start).toBe(videoRange(p).start);
    p = setAnimeSetup(p, { photoId: null, who: 'made' });
    expect(p.anime!.hero.photoId).toBeUndefined();
  });

  it('needs their word that the photo is them, and again for another photo', () => {
    let p = started();
    expect(animeNeeds(p.anime!)).toBeUndefined();
    p = setAnimeSetup(p, { who: 'me' });
    expect(animeNeeds(p.anime!)).toMatch(/photo/);
    p = setAnimeSetup(p, { photoId: 'one' });
    expect(animeNeeds(p.anime!)).toMatch(/box/);
    p = setAnimeSetup(p, { mine: true });
    expect(animeNeeds(p.anime!)).toBeUndefined();
    expect(animeNeeds(setAnimeSetup(p, { photoId: 'two' }).anime!)).toMatch(/box/);
    expect(animeNeeds(setAnimeSetup(p, { who: 'made' }).anime!)).toBeUndefined();
  });

  it('is settled once something has been drawn', () => {
    const p = drawn();
    expect(animeStarted(p.anime!)).toBe(true);
    expect(setAnimeSetup(p, { style: 'neon' })).toBe(p);
    expect(rethinkAnime(p)).toBe(p);
  });

  it('goes back to the setup from the storyboard with their picks still in', () => {
    const p = rethinkAnime(boarded(setAnimeSetup(started(), { idea: 'On the moon', style: 'neon' })));
    expect(animeStep(p.anime!)).toBe('setup');
    expect(p.anime).toMatchObject({ idea: 'On the moon', style: 'neon' });
    expect(p.anime!.hero.look).toBeUndefined();
  });
});

describe('the words', () => {
  it('each shot gets what is sung over it, and nothing is said twice or lost', () => {
    const p = started(demo(), 30);
    const all = wordsIn(p.song!, videoRange(p).start, videoRange(p).end);
    expect(all.length).toBeGreaterThan(20);
    expect(p.anime!.shots.map((s) => s.line).filter(Boolean).join(' ')).toBe(all);
  });

  it('typed in, they are spread over the part and reach the shots', () => {
    let p = started(upload());
    expect(p.anime!.shots.every((s) => !s.line)).toBe(true);
    p = setAnimeWords(p, 'Came up from nothing now\nthey know my name\n\nrun it up run it up');
    expect(animeWords(p)).toBe('Came up from nothing now\nthey know my name\nrun it up run it up');
    expect(p.anime!.shots.map((s) => s.line).filter(Boolean).join(' ')).toBe('Came up from nothing now they know my name run it up run it up');
    const range = videoRange(p);
    for (const l of p.song!.lyrics) for (const w of l.words) expect(w.t >= range.start && w.t < range.end).toBe(true);
  });

  it('fixing a word keeps the line where it was heard, and the rest of the song as it was', () => {
    let p = started(demo(), 30);
    const before = p.song!.lyrics;
    const lines = animeWords(p).split('\n');
    p = setAnimeWords(p, [lines[0].replace(/\w+$/, 'mudd'), ...lines.slice(1)].join('\n'));
    expect(animeWords(p).split('\n')[0]).toMatch(/mudd$/);
    const range = videoRange(p);
    const starts = (song: Song) => song.lyrics.map((l) => l.words[0].t);
    // Within a hundredth: the line starts where it did.
    const was = starts({ ...p.song!, lyrics: before });
    expect(starts(p.song!)).toHaveLength(was.length);
    starts(p.song!).forEach((t, i) => expect(Math.abs(t - was[i])).toBeLessThan(0.02));
    expect(p.song!.lyrics.filter((l) => l.words.at(-1)!.t < range.start - 0.1)).toEqual(before.filter((l) => l.words.at(-1)!.t < range.start - 0.1));
    // Nothing changed: nothing happens.
    expect(setAnimeWords(p, animeWords(p))).toBe(p);
  });

  it('come in late from the listen and still land', () => {
    const p = started(upload());
    const range = videoRange(p);
    const heard = relineAnime({ ...p, song: { ...p.song!, lyrics: [{ sectionId: 'x', words: [{ text: 'Finally', t: range.start + 0.5 }] }] } });
    expect(heard.anime!.shots[0].line).toBe('Finally');
    // A project with a shoot isn't touched.
    const shoot = project();
    expect(relineAnime(shoot)).toBe(shoot);
  });
});

describe('the storyboard', () => {
  it('asks with everything the director needs, and knows where it hits', () => {
    const p = setAnimeSetup(started(demo()), { idea: '  Racing a storm ' });
    const ask = boardAsk(p);
    expect(ask).toMatchObject({ style: 'gloss', idea: 'Racing a storm', song: { title: 'Out the Mud', bpm: 142 } });
    expect(ask.song.words).toContain('Out the mud');
    expect(ask.shots).toHaveLength(p.anime!.shots.length);
    expect(ask.shots[0].seconds).toBeGreaterThan(1);
    const song = upload();
    expect(energyIn(song, 110, 114)).toBeGreaterThan(0.95);
    expect(energyIn(song, 10, 14)).toBeLessThan(0.5);
  });

  it('fills every shot, and half a storyboard is no storyboard', () => {
    const p = animeWriting(started());
    expect(animeStep(p.anime!)).toBe('writing');
    expect(setAnimeBoard(p, { title: 't', hero: 'h', world: 'w', note: '', shots: [written(1)] })).toBe(p);
    const full = boarded(p);
    expect(animeStep(full.anime!)).toBe('board');
    expect(full.anime!.shots[2]).toMatchObject({ beat: 'Beat 3', frame: 'Frame 3' });
    expect(animeStep(animeWriteFailed(p, 'No answer').anime!)).toBe('setup');
  });

  it("lets go of a photo it can't use, and says why", () => {
    const p = setAnimeSetup(started(), { who: 'me', photoId: 'selfie' });
    const out = setAnimeBoard(p, { title: 't', hero: 'h', world: 'w', note: '', shots: p.anime!.shots.map((_, i) => written(i)), photoProblem: 'Send me one with the light on you.' });
    expect(out.anime!.hero).toMatchObject({ who: 'made', error: 'Send me one with the light on you.' });
    expect(out.anime!.hero.photoId).toBeUndefined();
  });
});

describe('drawing it and bringing it to life', () => {
  it('goes setup, board, drawing, drawn, moving, ready, and says so', () => {
    const steps = [boarded(), heroMaking(boarded()), drawn(), shotStarted(drawn(), drawn().anime!.shots[0].id, 'x')].map((p) => animeStep(p.anime!));
    expect(steps.slice(0, 3)).toEqual(['board', 'drawing', 'drawn']);
    const d = drawn();
    const moving = shotStarted(shotMaking(d, d.anime!.shots[0].id, 'clip'), d.anime!.shots[0].id, 'remote-1');
    expect(animeStep(moving.anime!)).toBe('moving');
    expect(animeBusy(moving.anime!)).toBe(true);
    const ready = alive();
    expect(animeStep(ready.anime!)).toBe('ready');
    expect(animeBusy(ready.anime!)).toBe(false);
    for (const p of [started(), animeWriting(started()), boarded(), heroMaking(boarded()), d, moving, ready]) {
      expect(animeLine(p).length).toBeGreaterThan(5);
      expect(animeSays(p).length).toBeGreaterThan(10);
      expect(`${animeLine(p)} ${animeSays(p)}`).not.toMatch(/undefined|NaN/);
    }
  });

  it('has a bar that runs through the drawing and the moving, and never goes back', () => {
    const [b, d] = [boarded(), drawn()];
    const ids = d.anime!.shots.map((s) => s.id);
    const on = (p: Project) => animeAims(p, 'clip');
    // The first ones move while the last ones are still being drawn.
    const half = b.anime!.shots.slice(0, 3).reduce((p, s, i) => shotDrawn(p, s.id, { mediaId: `a${i}` }), heroDrawn(b, { mediaId: 'h' }));
    const first = shotMoved(half, half.anime!.shots[0].id, { mediaId: 'c0' });
    const some = shotMoved(shotMaking(d, ids[1], 'clip'), ids[0], { mediaId: 'c' });
    const bars = [heroMaking(b), half, first, d, some, alive()].map((p) => animeProgress(on(p).anime!));
    expect(bars.map((x) => x.share)).toEqual(bars.map((x) => x.share).toSorted((x, y) => x - y));
    expect(bars[0].share).toBeGreaterThan(0);
    expect(bars.at(-1)!.share).toBe(1);
    expect(bars.map((x) => x.label)).toEqual(['Making the character', 'Drawing it', 'Drawing it', 'Making it move', 'Making it move', 'Making it move']);
    expect(bars[4]).toMatchObject({ done: 1, of: ids.length });
    // All of that is one step to them.
    for (const p of [heroMaking(b), shotMaking(half, half.anime!.shots[4].id, 'art')]) expect(animeStep(on(p).anime!)).toBe('moving');
    expect(animeLine(on(shotMaking(half, half.anime!.shots[4].id, 'art')))).toBe(`Drawing it, 3 of ${ids.length}`);
    // Only the pictures were asked for: the bar's full when they're in.
    expect(animeProgress(animeAims(d, 'art').anime!)).toMatchObject({ label: 'Drawing it', done: ids.length, share: 1 });
  });

  it('remembers they wanted the pictures first', () => {
    const p = seePicturesFirst(boarded(), true);
    expect(p.anime!.picturesFirst).toBe(true);
    expect(seePicturesFirst(p, true)).toBe(p);
    expect(seePicturesFirst(p, false).anime!.picturesFirst).toBeUndefined();
    expect(seePicturesFirst({ ...boarded(), anime: undefined }, true).anime).toBeUndefined();
  });

  it('is talked about as a game when that is the look, and never as a drawing', () => {
    const game = (p: Project): Project => ({ ...p, anime: { ...p.anime!, style: 'game' } });
    const d = drawn();
    const said = [started(), animeWriting(started()), boarded(), heroMaking(boarded()), heroCheck(heroDrawn(boarded(), { mediaId: 'h' })), { ...d, anime: { ...d.anime!, shots: d.anime!.shots.map((s, i) => (i ? { ...s, art: undefined, making: 'art' as const } : s)) } }, d, shotStarted(shotMaking(d, d.anime!.shots[0].id, 'clip'), d.anime!.shots[0].id, 'x'), alive()]
      .map(game)
      .flatMap((p) => [animeLine(p), animeSays(p)])
      .join(' ');
    expect(said).not.toMatch(/anime|draw/i);
    for (const word of [/Video game/, /Building it/, /Built\./, /Your mission/]) expect(said).toMatch(word);
  });

  it('is a finished edit the moment the last shot lands, and exports like any other', () => {
    const d = drawn();
    const [first, ...rest] = d.anime!.shots;
    let p = rest.reduce((q, s, i) => shotMoved(q, s.id, { mediaId: `c${i}` }), d);
    expect(p.final.locked).toBe(false);
    p = shotMoved(p, first.id, { mediaId: 'c-last' });
    expect(p.final).toMatchObject({ builds: 1, locked: true });
    const out = settle(exportVideo(p));
    expect(out.versions).toHaveLength(1);
    expect(out.versions![0]).toMatchObject({ part: 'snippet', title: 'Red coat' });
    expect(versionSlug('Mine', out.versions![0])).toBe('mine-red-coat');
    expect(animeLine(out)).toBe('Ready to post');
  });

  it("one that won't move can stay a drawing", () => {
    const d = drawn();
    const stuck = d.anime!.shots[1];
    let p = d.anime!.shots.filter((s) => s.id !== stuck.id).reduce((q, s, i) => shotMoved(q, s.id, { mediaId: `c${i}` }), d);
    p = shotFailed(p, stuck.id, "It didn't come out");
    expect(p.final.locked).toBe(false);
    expect(p.anime!.shots[1]).toMatchObject({ error: "It didn't come out", tries: 1 });
    p = holdShot(p, stuck.id);
    expect(p.final.locked).toBe(true);
    // Nothing drawn yet: there's nothing to hold.
    const b = boarded();
    expect(holdShot(b, b.anime!.shots[0].id).anime!.shots[0].held).toBeUndefined();
  });

  it('a redo opens the video again, keeps the one before, and a failed redo gives it back', () => {
    const done = settle(exportVideo(alive()));
    const id = done.anime!.shots[2].id;
    const was = done.anime!.shots[2];
    let p = redoShotOf(done, id, 'art');
    expect(p.final.locked).toBe(false);
    expect(p.exportState.done).toBe(false);
    expect(p.anime!.shots[2]).toMatchObject({ art: undefined, clip: undefined, before: { art: was.art, clip: was.clip } });
    const failed = shotFailed(p, id, 'No luck');
    expect(failed.anime!.shots[2]).toMatchObject({ art: was.art, clip: was.clip, error: 'No luck' });
    expect(failed.final.locked).toBe(true);
    // It worked: the new one's in, and the old one is a tap away, both ways.
    p = shotMoved(shotDrawn(p, id, { mediaId: 'art-new' }), id, { mediaId: 'clip-new' });
    expect(p.final.locked).toBe(true);
    const back = swapShot(p, id);
    expect(back.anime!.shots[2]).toMatchObject({ art: was.art, clip: was.clip, before: { clip: { mediaId: 'clip-new' } } });
    expect(back.final.locked).toBe(true);
    expect(swapShot(back, id).anime!.shots[2].clip).toEqual({ mediaId: 'clip-new' });
    // Only what changed is named in the next version.
    const v2 = settle(exportVideo(p));
    expect(v2.versions![1]).toMatchObject({ changes: ['New shot 3'], title: 'Red coat 2' });
  });

  it("a drawing they threw out doesn't come back when the new one won't move", () => {
    const d = drawn();
    const id = d.anime!.shots[2].id;
    const p = shotDrawn(redoShotOf(d, id, 'art'), id, { mediaId: 'better' });
    const failed = shotFailed(shotMaking(p, id, 'clip'), id, "It wouldn't move");
    expect(failed.anime!.shots[2]).toMatchObject({ art: { mediaId: 'better' }, error: "It wouldn't move" });
    // Asking for new words that never came changes nothing either.
    const done = shotMoved(shotDrawn(redoShotOf(alive(), alive().anime!.shots[0].id, 'art'), 'x', { mediaId: 'x' }), 'x', { mediaId: 'x' });
    expect(shotFailed(shotMaking(done, 'x', 'words'), 'x', 'no').anime!.shots.length).toBe(done.anime!.shots.length);
  });

  it('when it all stops, nothing is left spinning and what was being redone comes back', () => {
    const full = alive();
    const id = full.anime!.shots[1].id;
    const p = animeStopped(shotMaking(redoShotOf(full, id, 'clip'), id, 'clip'), "That's all for today.");
    expect(p.anime!.error).toBe("That's all for today.");
    expect(p.anime!.shots[1]).toMatchObject({ clip: { mediaId: 'clip-1' }, making: undefined });
    expect(p.final.locked).toBe(true);
    // One that's running on the studio is still waited on.
    const d = drawn();
    const running = shotStarted(d, d.anime!.shots[0].id, 'remote');
    expect(animeStopped(running).anime!.shots[0]).toMatchObject({ making: 'clip', remoteId: 'remote' });
    // Out of credits before anything was drawn: the setup's still open.
    const broke = animeStopped(heroMaking(boarded()));
    expect(animeStarted(broke.anime!)).toBe(false);
    expect(animeStep(broke.anime!)).toBe('board');
  });

  it('new words for a shot drop the drawing of the old ones', () => {
    const p = alive();
    const id = p.anime!.shots[0].id;
    const next = shotWritten(p, id, written(9));
    expect(next.anime!.shots[0]).toMatchObject({ beat: 'Beat 9', art: undefined, clip: undefined, before: { beat: 'Beat 1' } });
    expect(next.anime!.shots[0].tries).toBe(1);
  });

  it('a new hero means every shot goes again', () => {
    expect(redoHero(alive(), ' a white  coat ').anime!.hero.look).toBe('Tall, long locs Different this time: a white coat');
    const p = redoHero(alive());
    expect(p.anime!.hero.art).toBeUndefined();
    expect(p.anime!.shots.every((s) => !s.art && !s.clip && !s.before)).toBe(true);
    expect(p.final.locked).toBe(false);
    expect(animeStarted(p.anime!)).toBe(true);
    expect(heroFailed(p, 'x').anime!.hero).toMatchObject({ error: 'x', tries: 2 });
  });

  it('the page closed halfway: what was lost can be asked for again, and what is still running is waited on', () => {
    const d = drawn();
    const [a, b] = d.anime!.shots;
    const p = settleAnime(shotMaking(shotStarted(d, a.id, 'remote-1'), b.id, 'clip'));
    expect(p.anime!.shots[0]).toMatchObject({ making: 'clip', remoteId: 'remote-1' });
    expect(p.anime!.shots[1].making).toBeUndefined();
    expect(settleAnime(animeWriting(started())).anime!.writing).toBeUndefined();
    expect(settleAnime(d)).toBe(d);
  });

  it('knows every file it uses, the one before included', () => {
    const p = shotDrawn(redoShotOf(alive(), alive().anime!.shots[0].id, 'art'), 'none', { mediaId: 'zzz' });
    expect(animeMedia(p)).toContain('hero');
    const one = alive();
    const redone = redoShotOf(one, one.anime!.shots[0].id, 'art');
    expect(animeMedia(redone)).toEqual(expect.arrayContaining(['art-0', 'clip-0', 'art-1', 'clip-1', 'hero']));
    expect(animeMedia(undefined)).toEqual([]);
  });
});

describe('the effects', () => {
  it('a flash on every cut, hits through the whole part wherever it is in the song, and words they can turn off', () => {
    const p = alive(drawn(boarded(started(upload(), 30))));
    const cues = animeCues(p);
    const flashes = cues.filter((c) => c.fx === 'flash').map((c) => c.t);
    expect(flashes).toEqual(p.anime!.shots.slice(1).map((s) => s.start));
    const range = videoRange(p);
    for (const c of cues) expect(c.t >= range.start - 0.01 && c.t < range.end).toBe(true);
    expect(cues.filter((c) => c.fx === 'punchIn').length).toBeGreaterThan(5);
    const quiet = setAnimeLyrics(settle(exportVideo(p)), false);
    expect(quiet.fx.effects.kineticLyrics).toBe(false);
    // Still finished, and it can be saved again as the next one.
    expect(quiet.final.locked).toBe(true);
    expect(quiet.exportState.done).toBe(false);
    expect(setAnimeLyrics(quiet, false)).toBe(quiet);
  });
});

import { describe, expect, it } from 'vitest';

import { createProject, exportVideo, settle } from '../actions';
import { actionOf, animeStarted, boardAsk, heroDrawn, redoShotOf, setAnimeBoard, setAnimeSetup, setGameRadio, setGameScreen, shotDrawn, shotMoved, shotWritten, startAnime, swapShot } from '../anime';
import { cashAt, chance, cleanPlay, counted, dollars, farTo, GAME_ACTIONS, GAME_CITIES, GAME_MODES, gameMap, gameScreen, momentAt, playsOf, whereAt, type GameScreen } from '../game';
import { withScenes } from '../samples';
import type { AnimeStyleId, GamePlay, Project, Song } from '../types';

const song = (over: Partial<Song> = {}): Song =>
  withScenes({ id: 's', title: 'Mine', durationSec: 180, bpm: 150, downbeatSec: 0.02, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a', peaks: Array.from({ length: 360 }, (_, i) => (i > 200 && i < 260 ? 0.95 : 0.35)), ...over });
const started = (style: AnimeStyleId = 'game', s = song()) => startAnime(createProject({ song: s, formats: ['9:16'], path: 'vision' }), { seconds: 15, style });

const play = (mode: GamePlay['mode'], task = '', heat = 0, cash = 0): GamePlay => ({ mode, task, heat, cash });
const MISSION = [play('drive', 'Get to the block'), play('foot', '', 0, 5000), play('scene', '', 2), play('chase', 'Lose them', 4), play('stunt', 'Make the jump', 5, 20000), play('scene', '', 0, 250000)];
const shot = (n: number, extra: { beat?: string; play?: GamePlay } = {}) => ({ beat: `Beat ${n}`, frame: `Frame ${n}`, motion: `Motion ${n}`, camera: 'Low', ...extra });
const boarded = (p = started(), plays: (GamePlay | undefined)[] = MISSION): Project =>
  setAnimeBoard(p, { title: 'Big Keefing', hero: 'Red jacket', world: 'A lakefront city', note: '', shots: p.anime!.shots.map((_, i) => shot(i + 1, { play: plays[Math.min(i, plays.length - 1)] })) });
const alive = (p = boarded()): Project => p.anime!.shots.reduce((q, s, i) => shotMoved(q, s.id, { mediaId: `clip-${i}` }), p.anime!.shots.reduce((q, s, i) => shotDrawn(q, s.id, { mediaId: `art-${i}` }), heroDrawn(p, { mediaId: 'hero' })));
const screen = (p = boarded()): GameScreen => gameScreen(p)!;

describe("the game's screen", () => {
  it('is only on a game, and not when it is switched off', () => {
    expect(screen().title).toBe('Big Keefing');
    expect(gameScreen(boarded(started('gloss')))).toBeUndefined();
    expect(gameScreen(setGameScreen(alive(), false))).toBeUndefined();
    expect(gameScreen({ ...boarded(), anime: undefined })).toBeUndefined();
  });

  it('keeps the task through a cutscene, and brings a new one in on its cut', () => {
    const { moments } = screen();
    expect(moments.map((m) => m.task)).toEqual(['Get to the block', 'Get to the block', 'Get to the block', 'Lose them', 'Make the jump', 'Make the jump']);
    expect(moments.map((m) => m.fresh)).toEqual([true, false, false, true, true, false]);
    expect(moments.map((m) => m.start)).toEqual(boarded().anime!.shots.map((s) => s.start));
  });

  it('adds the money up, and knows how much heat there was a moment ago', () => {
    const g = screen();
    expect(g.moments.map((m) => [m.cashFrom, m.cashTo])).toEqual([[0, 0], [0, 5000], [5000, 5000], [5000, 5000], [5000, 25000], [25000, 275000]]);
    expect(g.moments.map((m) => [m.heatWas, m.heat])).toEqual([[0, 0], [0, 0], [0, 2], [2, 4], [4, 5], [5, 0]]);
    expect(g.done.paid).toBe(275000);
  });

  it('counts the money up on the beat and lands on the number', () => {
    const g = screen();
    const beat = g.bar / 4;
    const paid = g.moments[1];
    expect(cashAt(paid, paid.start + beat * 0.9, beat)).toBe(0);
    const seen = Array.from({ length: 40 }, (_, i) => cashAt(paid, paid.start + (i / 40) * (paid.end - paid.start), beat));
    expect(new Set(seen).size).toBeGreaterThan(4);
    seen.forEach((n, i) => i && expect(n).toBeGreaterThanOrEqual(seen[i - 1]));
    expect(cashAt(paid, paid.start + beat * 3, beat)).toBe(5000);
    expect(counted(-1, beat)).toBe(0);
    expect(counted(60, beat)).toBe(1);
    expect(dollars(275000)).toBe('$275,000');
  });

  it("the mission's name goes on a beat or with the first cut, the radio comes on in the car, and it's done on the last shot", () => {
    for (const bpm of [70, 97.3, 150, 200]) {
      const p = boarded(started('game', song({ bpm })), [play('foot', 'Get up'), play('drive', 'Get to the car'), ...MISSION.slice(2)]);
      const g = screen(p);
      const [first, drive] = g.moments;
      const last = g.moments.at(-1)!;
      expect(g.openUntil - first.start).toBeGreaterThan(1);
      expect(g.openUntil).toBeLessThanOrEqual(first.end + 1e-6);
      expect(g.radio).toMatchObject({ car: true });
      expect(g.radio.at).toBeGreaterThan(drive.start);
      expect(g.radio.until).toBeGreaterThan(g.radio.at + 1);
      expect(g.radio.until).toBeLessThanOrEqual(g.done.at);
      expect(g.done.at).toBeGreaterThan(last.start);
      expect(g.done.at).toBeLessThan(last.end - 1);
    }
    // Nobody drives: the song still gets its name up, just not on a radio.
    expect(screen(boarded(started(), [play('foot', 'Run')])).radio.car).toBe(false);
  });

  it('works a storyboard out from its own words when it came without any of this', () => {
    const p = started();
    const n = p.anime!.shots.length;
    const beats = ['Close-up on your eyes', 'You cruise the low rider past the block', 'Police lights everywhere, they chase you', 'You jump the bridge', ...Array(n).fill('You count it on the balcony')];
    const old = setAnimeBoard(p, { title: 'T', hero: 'h', world: 'w', note: '', shots: p.anime!.shots.map((_, i) => shot(i, { beat: beats[i] })) });
    expect(old.anime!.shots.every((s) => !s.play)).toBe(true);
    const plays = playsOf(old);
    // It never opens on a cutscene, and it always ends on one that pays.
    expect(plays[0].mode).toBe('foot');
    expect(plays.slice(1, 4).map((x) => x.mode)).toEqual(['drive', 'chase', 'stunt']);
    expect(plays[2]).toMatchObject({ task: 'Lose them' });
    expect(plays[2].heat).toBeGreaterThanOrEqual(2);
    expect(plays.at(-1)).toMatchObject({ mode: 'scene', heat: 0 });
    expect(screen(old).done.paid).toBeGreaterThan(0);
  });

  it("only takes what the screen can say from the director", () => {
    expect(cleanPlay({ mode: 'chase', task: '  Lose   them! ', heat: 9, cash: -4 })).toEqual({ mode: 'chase', task: 'Lose them', heat: 5, cash: 0 });
    expect(cleanPlay({ mode: 'fly' as never, task: 'x', heat: 1, cash: 1 })).toBeUndefined();
    expect(cleanPlay({ mode: 'toString' as never, task: 'x', heat: 1, cash: 1 })).toBeUndefined();
    expect(cleanPlay(undefined)).toBeUndefined();
    expect(cleanPlay({ mode: 'foot', task: 'x'.repeat(90), heat: Number.NaN, cash: 12.6 })).toMatchObject({ heat: 0, cash: 13 });
    expect(cleanPlay({ mode: 'foot', task: 'x'.repeat(90) } as GamePlay)!.task).toHaveLength(36);
    // A text and a place, tidied up, and nothing where there's nothing.
    const said = cleanPlay({ ...play('foot'), from: ' Big  Cuz ', text: `They   outside ${'x'.repeat(90)}`, area: ' ' })!;
    expect(said).toMatchObject({ from: 'Big Cuz', text: expect.stringMatching(/^They outside x+$/) });
    expect(said.text!.length).toBeLessThanOrEqual(64);
    expect(said).not.toHaveProperty('area');
  });

  it('brings a new job in as a text, one at a time, once the name of the mission is gone', () => {
    const g = screen(boarded(started(), [{ ...play('drive', 'Get to the block'), from: 'Cuz', text: 'Everybody outside. Pull up' }, play('foot', '', 0, 5000), play('scene', '', 2), play('chase', 'Lose them', 4), { ...play('stunt', 'Make the jump', 5), from: 'Mom', text: 'You eat yet?' }, play('scene', '', 0, 250000)]));
    expect(g.texts.map((x) => [x.from, x.says])).toEqual([['Cuz', 'Everybody outside. Pull up'], [undefined, 'Lose them'], ['Mom', 'You eat yet?']]);
    expect(g.texts[0].at).toBeGreaterThan(g.openUntil);
    g.texts.forEach((x, i) => {
      // Up long enough to read, and gone before the next one.
      expect(x.until - x.at).toBeGreaterThan(1);
      expect(x.until).toBeLessThanOrEqual(Math.min(g.done.at, g.texts[i + 1]?.at ?? Infinity));
    });
    // Nobody texts in a cutscene.
    expect(screen(boarded(started(), [play('foot', 'Go'), { ...play('scene'), from: 'Cuz', text: 'Yo' }, ...MISSION.slice(2)])).texts.map((x) => x.says)).not.toContain('Yo');
  });

  it("the radio waits for a text that's up, when there's time after it", () => {
    for (const bpm of [70, 97.3, 150]) {
      const g = screen(boarded(started('game', song({ bpm })), [{ ...play('drive', 'Get to the block'), from: 'Cuz', text: 'Pull up' }, play('foot'), play('scene'), play('foot'), play('foot'), play('scene', '', 0, 1000)]));
      if (g.texts[0].until < g.done.at - 2) expect(g.radio.at).toBeGreaterThan(g.texts[0].until);
      expect(g.radio.until - g.radio.at).toBeGreaterThan(1);
    }
  });

  it('says where they are when they get there, once, and after a cutscene when that is where it changed', () => {
    const at = (plays: GamePlay[], city?: 'lake' | 'song') => screen(boarded(setAnimeSetup(started(), { city }), plays));
    const g = at([{ ...play('drive', 'Go'), area: 'Lakeside' }, { ...play('foot'), area: 'Lakeside' }, { ...play('scene'), area: 'The Low End' }, play('chase', 'Lose them', 4), play('foot'), play('scene', '', 0, 1000)]);
    expect(g.areas.map((x) => x.name)).toEqual(['Lakeside', 'The Low End']);
    expect(g.areas.map((x) => x.at)).toEqual([g.moments[0].start, g.moments[3].start]);
    for (const x of g.areas) expect(x.until).toBeGreaterThan(x.at + 1);
    // One written before there were names has the city's own, when they picked one.
    expect(at(MISSION, 'lake').areas.map((x) => x.name)).toEqual(['Lakefront']);
    expect(at(MISSION, 'song').areas).toEqual([]);
  });
});

describe('the map', () => {
  const g = screen();
  const map = gameMap(g);

  it('says how far it is, counting down until they get there', () => {
    const miles = (said: string) => (said.endsWith('ft') ? Number(said.slice(0, -3)) / 5280 : Number(said.slice(0, -3)));
    for (const [i, m] of g.moments.slice(0, -1).entries()) {
      let last = Infinity;
      for (let t = m.start; t < m.end; t += 1 / 24) {
        const said = farTo(g, map, t);
        expect(said).toMatch(/^(\d\.\d\d mi|\d{1,3} ft)$/);
        // Rounded two ways, it can wobble by less than anybody sees.
        expect(miles(said)).toBeLessThanOrEqual(last + 0.006);
        last = miles(said);
      }
      if (g.moments[i + 1].fresh) expect(last).toBeLessThan(0.05);
    }
  });

  it('takes them through real streets, never straight back, and the same way every time', () => {
    for (const seed of [1, 7, 99, 12345]) {
      const game = { ...g, seed };
      const { way, streets, shore } = gameMap(game);
      expect(gameMap(game)).toEqual(gameMap(game));
      way.slice(1).forEach((c, i) => {
        const from = way[i];
        expect(Math.abs(c.turn - from.turn)).toBeLessThanOrEqual(1);
        // One direction at a time, along streets that are there.
        const [dx, dy] = [c.x - from.x, c.y - from.y];
        expect(dx === 0 || dy === 0).toBe(true);
        for (let n = 0; n < Math.abs(dx + dy); n++) {
          const [sx, sy] = [Math.sign(dx), Math.sign(dy)];
          const [x, y] = [from.x + sx * n, from.y + sy * n];
          expect(streets.has(dx ? `h:${Math.min(x, x + sx)}:${y}` : `v:${x}:${Math.min(y, y + sy)}`)).toBe(true);
        }
        expect(c.x).toBeLessThan(shore);
      });
    }
  });

  it('moves with them: farther in a chase than on foot, standing in a cutscene, and never jumping', () => {
    const far = (i: number) => {
      const m = g.moments[i];
      const [a, b] = [whereAt(g, map, m.start), whereAt(g, map, m.end - 1e-3)];
      return (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) / ((m.end - m.start) / g.bar);
    };
    expect(far(2)).toBeCloseTo(0);
    expect(far(3)).toBeGreaterThan(far(1));
    let last = whereAt(g, map, g.moments[0].start);
    for (let t = g.moments[0].start; t < g.moments.at(-1)!.end; t += 1 / 60) {
      const now = whereAt(g, map, t);
      expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(0.1);
      expect(Math.abs(now.turn - last.turn)).toBeLessThan(0.15);
      last = now;
    }
  });

  it('puts the marker where they are when the task is done', () => {
    for (const [i, m] of g.moments.slice(0, -1).entries()) {
      if (!g.moments[i + 1].fresh) continue;
      const at = whereAt(g, map, m.end);
      // The corner nearest them. Right in between two, either one is.
      expect(Math.max(Math.abs(map.way[m.goal].x - at.x), Math.abs(map.way[m.goal].y - at.y))).toBeLessThan(0.51);
    }
    // There's always a line to follow, even past the last one.
    for (const m of g.moments) expect(m.goal).toBeLessThan(map.way.length);
  });

  it('is the same street for the same place, and an even spread of them', () => {
    expect(chance(5, 2, 3)).toBe(chance(5, 2, 3));
    const all = Array.from({ length: 2000 }, (_, i) => chance(11, i % 50, Math.floor(i / 50)));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all)).toBeLessThan(1);
    expect(all.reduce((a, b) => a + b, 0) / all.length).toBeCloseTo(0.5, 1);
  });

  it('knows which moment it is at both ends', () => {
    expect(momentAt(g, -5)).toBe(g.moments[0]);
    expect(momentAt(g, g.moments[1].start)).toBe(g.moments[1]);
    expect(momentAt(g, 9999)).toBe(g.moments.at(-1));
  });
});

describe('a game snippet from the setup on', () => {
  it('asks the director for the city they picked, and only in a game', () => {
    const p = setAnimeSetup(started(), { city: 'lake' });
    expect(boardAsk(p)).toMatchObject({ style: 'game', city: 'lake' });
    expect(boardAsk(setAnimeSetup(p, { style: 'ink' })).city).toBeUndefined();
    // Their ride goes along, in a game only, and into the next one from the same song.
    const mine = setAnimeSetup(p, { ride: `  Candy red box on 26s ${'x'.repeat(400)}` });
    expect(boardAsk(mine).ride).toMatch(/^Candy red box on 26s x+$/);
    expect(boardAsk(mine).ride!.length).toBeLessThanOrEqual(160);
    expect(boardAsk(setAnimeSetup(mine, { style: 'ink' })).ride).toBeUndefined();
    expect(boardAsk(setAnimeSetup(mine, { ride: ' ' })).ride).toBeUndefined();
    expect(setAnimeSetup(mine, { seconds: 30 }).anime!.ride).toBe(mine.anime!.ride);
    // Moving the part or the length keeps it.
    expect(setAnimeSetup(p, { seconds: 30 }).anime!.city).toBe('lake');
    expect(new Set(GAME_CITIES.map((c) => c.id)).size).toBe(GAME_CITIES.length);
    for (const m of Object.values(GAME_MODES)) expect(m.name.length).toBeGreaterThan(3);
  });

  it('goes nonstop instead of by the words when they say so, in a game only', () => {
    const p = setAnimeSetup(started(), { action: 'chase' });
    expect(boardAsk(p).action).toBe('chase');
    expect(actionOf(p.anime!)).toBe('chase');
    // It stays through another length, a different city and a new idea.
    expect(actionOf(setAnimeSetup(setAnimeSetup(p, { seconds: 30 }), { city: 'hills', idea: 'a tank' }).anime!)).toBe('chase');
    expect(boardAsk(setAnimeSetup(p, { style: 'ink' })).action).toBeUndefined();
    // Trying another look and coming back, it's still what they picked.
    expect(actionOf(setAnimeSetup(setAnimeSetup(p, { style: 'ink' }), { style: 'game' }).anime!)).toBe('chase');
    expect(boardAsk(setAnimeSetup(p, { action: null })).action).toBeUndefined();
    expect(boardAsk(started()).action).toBeUndefined();
    expect(new Set(GAME_ACTIONS.map((x) => x.id)).size).toBe(GAME_ACTIONS.length);
  });

  it('keeps what is played with its shot, and drops it when the look is drawn', () => {
    const p = boarded();
    expect(p.anime!.shots.map((s) => s.play)).toEqual(MISSION);
    expect(boarded(started('cel')).anime!.shots.every((s) => s.play === undefined)).toBe(true);
    const id = p.anime!.shots[3].id;
    const again = shotWritten(alive(p), id, shot(9, { play: play('foot', 'Run for the train', 3) }));
    expect(again.anime!.shots[3].play).toMatchObject({ mode: 'foot', task: 'Run for the train' });
    // One that came back without it doesn't keep the old one's.
    expect(shotWritten(alive(p), id, shot(9)).anime!.shots[3].play).toBeUndefined();
    // The one before comes back with everything it said.
    const swapped = swapShot(shotDrawn(again, id, { mediaId: 'new' }), id);
    expect(swapped.anime!.shots[3].play).toEqual(MISSION[3]);
    expect(redoShotOf(p, id, 'art').anime!.shots[3].play).toEqual(MISSION[3]);
  });

  it('can lose the screen after it is finished, and the next save says so', () => {
    const done = settle(exportVideo(alive()));
    expect(animeStarted(done.anime!)).toBe(true);
    const off = setGameScreen(done, false);
    expect(off.final.locked).toBe(true);
    expect(off.exportState.done).toBe(false);
    expect(settle(exportVideo(off)).versions!.at(-1)!.changes).toEqual(['No game screen']);
    expect(settle(exportVideo(setGameScreen(settle(exportVideo(off)), true))).versions!.at(-1)!.changes).toEqual(['Game screen on']);
    // Nothing to switch on an anime, and nothing happens twice.
    expect(setGameScreen(done, true)).toBe(done);
    const drawn = boarded(started('gloss'));
    expect(setGameScreen(drawn, false)).toBe(drawn);
  });

  it('says the song and the artist on the radio the way they typed it, even after it is saved', () => {
    const done = settle(exportVideo(alive()));
    expect(screen(done)).toMatchObject({ song: 'Mine' });
    expect(screen(done).artist).toBeUndefined();
    const named = setGameRadio(setGameRadio(done, { song: '  Big   Keefing ' }), { artist: 'Avery Osby' });
    expect(screen(named)).toMatchObject({ song: 'Big Keefing', artist: 'Avery Osby' });
    expect(named.final.locked).toBe(true);
    expect(settle(exportVideo(named)).versions!.at(-1)!.changes).toEqual(['New names on the radio']);
    // Emptied, the song goes back to its own name. The same thing twice is nothing new.
    expect(screen(setGameRadio(named, { song: ' ' }))).toMatchObject({ song: 'Mine', artist: 'Avery Osby' });
    expect(setGameRadio(named, { artist: 'Avery Osby' })).toBe(named);
    // The next one starts with it, and moving the part keeps it.
    const next = startAnime(createProject({ song: song(), formats: ['9:16'], path: 'vision' }), { style: 'game', radio: { artist: 'Avery Osby' } });
    expect(setAnimeSetup(next, { seconds: 30 }).anime!.radio).toEqual({ artist: 'Avery Osby' });
  });
});

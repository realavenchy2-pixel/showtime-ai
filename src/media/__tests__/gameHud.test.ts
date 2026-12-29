import { describe, expect, it, vi } from 'vitest';

import { createProject } from '@/engine/actions';
import { setAnimeBoard, startAnime } from '@/engine/anime';
import { gameMap, gameScreen } from '@/engine/game';
import { withScenes } from '@/engine/samples';
import type { GamePlay, Song } from '@/engine/types';

import { drawDone, drawHud, drawOpening, gameCard, hudShare, hudUp } from '../gameHud';

vi.mock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));
class Path {
  moveTo(x: number, y: number) {
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  }
  lineTo(x: number, y: number) {
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  }
  closePath() {}
}
vi.stubGlobal('Path2D', Path);

const song: Song = withScenes({ id: 's', title: 'Mine', durationSec: 120, bpm: 150, downbeatSec: 0, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'a' });
const play = (mode: GamePlay['mode'], task = '', heat = 0, cash = 0): GamePlay => ({ mode, task, heat, cash });
const MISSION = [{ ...play('drive', 'Get to the block'), from: 'Cuz', text: 'Everybody outside already. Pull up', area: 'The Low End' }, play('foot', '', 0, 5000), play('scene', '', 2), play('chase', 'Lose every last one of them tonight', 5), play('stunt', 'Make the jump', 5, 20000), play('scene', '', 0, 250000)];
const p = startAnime(createProject({ song, formats: ['9:16'], path: 'vision' }), { seconds: 15, style: 'game', from: 0 });
const board = (title: string) => setAnimeBoard(p, { title, hero: 'h', world: 'w', note: '', shots: p.anime!.shots.map((_, i) => ({ beat: 'b', frame: 'f', motion: 'm', camera: 'c', play: MISSION[Math.min(i, MISSION.length - 1)] })) });
const game = gameScreen(board('Big Keefing'))!;
const map = gameMap(game);
const [first, last] = [game.moments[0], game.moments.at(-1)!];

/** A page that only remembers the words put on it: what, where, how big, how see-through. */
function page() {
  const words: { text: string; x: number; y: number; px: number; align: string }[] = [];
  const state = { font: '10px x', align: 'left', at: [0, 0] as [number, number], scale: 1 };
  const kept: (typeof state)[] = [];
  const px = () => Number(/([\d.]+)px/.exec(state.font)![1]) * state.scale;
  const own: Record<string, unknown> = {
    save: () => kept.push({ ...state, at: [...state.at] }),
    restore: () => Object.assign(state, kept.pop()),
    translate: (x: number, y: number) => (state.at = [state.at[0] + x * state.scale, state.at[1] + y * state.scale]),
    scale: (x: number) => (state.scale *= x),
    measureText: (t: string) => ({ width: t.length * 0.6 * (px() / state.scale) }),
    fillText: (text: string, x: number, y: number) => {
      const word = { text, x: state.at[0] + x * state.scale, y: state.at[1] + y * state.scale, px: px(), align: state.align };
      // Words over the picture go on twice: their shade, then their edge.
      if (JSON.stringify(words.at(-1)) !== JSON.stringify(word)) words.push(word);
    },
    createLinearGradient: () => ({ addColorStop: (_: number, c: string) => expect(c).not.toMatch(/NaN|undefined/) }),
    createRadialGradient: () => ({ addColorStop: (_: number, c: string) => expect(c).not.toMatch(/NaN|undefined/) }),
  };
  const g = new Proxy(own, {
    get: (o, k) => (k in o ? o[k as string] : k === 'font' ? state.font : () => undefined),
    set: (_, k, v) => {
      if (k === 'font') state.font = v;
      if (k === 'textAlign') state.align = v;
      if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { g, words };
}
const side = (w: { text: string; x: number; px: number; align: string }) => {
  const wide = w.text.length * 0.6 * w.px;
  const left = w.align === 'right' ? w.x - wide : w.align === 'center' ? w.x - wide / 2 : w.x;
  return [left, left + wide];
};
const SHAPES = [[1080, 1920], [540, 960], [1920, 1080], [1080, 1350]] as const;

describe("the game's screen, drawn", () => {
  it.each(SHAPES)('stays on the picture and in its own strip, start to finish: %d by %d', (w, h) => {
    for (let t = first.start; t < game.done.at; t += 1 / 12) {
      const { g, words } = page();
      drawHud(g, game, map, t, w, h);
      expect(words.length).toBeGreaterThan(1);
      for (const word of words) {
        expect(word.y).toBeLessThan(h * hudShare(w, h));
        expect(word.y - word.px).toBeGreaterThan(0);
        const [a, b] = side(word);
        // A task slides in from the edge.
        expect(a).toBeGreaterThan(-w * 0.03);
        expect(b).toBeLessThan(w);
      }
    }
  });

  it.each(SHAPES)('keeps what comes in on its own side, one thing under the other: %d by %d', (w, h) => {
    // Everything at once: a text, the radio, money and trouble.
    const busy = { ...game, moments: game.moments.map((m) => ({ ...m, heatWas: 1, heat: 4, cashFrom: 5000, cashTo: 25000 })), radio: { ...game.radio, at: first.start, until: game.done.at } };
    for (let t = game.openUntil; t < game.done.at; t += 1 / 12) {
      const { g, words } = page();
      drawHud(g, busy, map, t, w, h);
      const s = Math.min(w, h);
      const mapEnds = (w / h < 0.7 ? w * 0.055 : w * 0.035) + s * 0.42;
      const rows = words.filter((x) => side(x)[0] > mapEnds);
      const says = (re: RegExp) => rows.filter((x) => re.test(x.text)).map((x) => x.y);
      const [radio, heatRow] = [says(/^(Mine|On the radio)$/), says(/^Heat$/)];
      if (heatRow.length && radio.length) expect(Math.min(...heatRow)).toBeGreaterThan(Math.max(...radio));
      // The card's under all of it.
      const card = says(/^(Everybody|Pull up|already|Lose|Make|Mission|Cuz)/);
      if (card.length) expect(Math.min(...card)).toBeGreaterThan(Math.max(...radio, ...heatRow, 0));
    }
  });

  it("upright, it's clear of the top where the apps put their own words, and of the lyrics", () => {
    const { g, words } = page();
    drawHud(g, game, map, first.start + 1, 1080, 1920);
    for (const word of words) expect(word.y - word.px).toBeGreaterThanOrEqual(1920 * 0.1);
    expect(hudShare(1080, 1920)).toBeLessThan(0.45);
  });

  it('is up while they play, gone in a cutscene and once it is done', () => {
    expect(hudUp(game, first.start)).toBe(1);
    const cutscene = game.moments[2];
    expect(hudUp(game, cutscene.start + 0.5)).toBe(0);
    // It flickers back on after one, and it's all the way up right after.
    expect(hudUp(game, cutscene.end + 0.01)).toBeLessThan(1);
    expect(hudUp(game, cutscene.end + 0.3)).toBe(1);
    expect(hudUp(game, game.done.at + 0.1)).toBe(0);
  });

  it('says what it has to say and goes: the map is the only thing that stays', () => {
    const said = (t: number) => {
      const { g, words } = page();
      drawHud(g, game, map, t, 1080, 1920);
      return words.map((x) => x.text).join(' ');
    };
    // The place, from the first frame. The job, once the mission's name is gone, from whoever's sending them.
    expect(said(first.start + 0.4)).toMatch(/The Low End/);
    expect(said(game.openUntil - 0.05)).not.toMatch(/Everybody outside/);
    expect(said(game.texts[0].at + 0.4)).toMatch(/Cuz Everybody outside already\. Pull up/);
    // With nobody's name on it, it's the mission.
    expect(said(game.texts[1].at + 0.4)).toMatch(/Mission Lose every last one of them tonight/);
    expect(said(game.moments[3].start + 0.6)).toMatch(/Heat/);
    expect(said(game.radio.at + 0.4)).toMatch(/Mine On the radio/);
    // Money while it's coming in, and not before.
    expect(said(game.moments[1].start + 0.05)).not.toMatch(/\$/);
    expect(said(game.moments[1].start + 0.9)).toMatch(/\+\$5,000/);
    // How far it is, always.
    for (let t = first.start; t < game.done.at; t += 0.2) expect(said(t)).toMatch(/\d (mi|ft)\b/);
  });

  it('never leaves one word of a text by itself, when there is a better way to break it', () => {
    const { g, words } = page();
    drawHud(g, { ...game, texts: [{ at: 0, until: 999, from: 'Cuz', says: 'They behind you. Go under the tracks' }] }, map, game.openUntil + 1, 1080, 1920);
    const lines = words.filter((x) => /They|tracks/.test(x.text)).map((x) => x.text);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.split(' ').length).toBeGreaterThan(2);
  });

  it('fits the longest name on the radio next to the map', () => {
    const long = { ...game, song: 'The longest song name anybody ever put on a record', artist: 'Somebody with a lot of names, and friends' };
    for (const [w, h] of SHAPES) {
      const { g, words } = page();
      drawHud(g, long, map, game.radio.at + 1, w, h);
      const radio = words.filter((x) => /^(The long|Somebody)/.test(x.text));
      expect(radio).toHaveLength(2);
      const s = Math.min(w, h);
      const mapEnds = (w / h < 0.7 ? w * 0.055 : w * 0.035) + s * 0.42;
      for (const word of radio) {
        expect(side(word)[0]).toBeGreaterThan(mapEnds);
        expect(side(word)[1]).toBeLessThan(w);
      }
    }
  });

  it('puts the name of the mission up from the first frame, however long it is', () => {
    for (const title of ['Up', 'Big Keefing', 'The long way home from everything', 'Supercalifragilisticexpialidocious']) {
      const long = gameScreen(board(title))!;
      for (const [w, h] of SHAPES) {
        const { g, words } = page();
        drawOpening(g, long, long.moments[0].start + 0.5, w, h);
        expect(words.map((x) => x.text).join(' ')).toBe(`Mission ${title}`);
        for (const word of words) expect(side(word)[1]).toBeLessThan(w);
        expect(Math.max(...words.map((x) => x.y))).toBeLessThan(h * 0.66);
      }
    }
    expect(gameCard(game, first.start)).toMatch(/^open/);
  });

  it('ends on one card: complete, what it paid, and who directed it when it is signed', () => {
    const credit = { at: last.end - 1.7, by: 'Nova', where: 'showtimeai.app/nova' };
    const said = (t: number, c?: typeof credit) => {
      const { g, words } = page();
      drawDone(g, game, t, 1080, 1920, c);
      return words;
    };
    const end = said(last.end - 0.1, credit);
    expect(end.map((x) => x.text)).toEqual(['Big Keefing', 'Mission complete', '+$275,000', 'Directed by Nova', 'showtimeai.app/nova']);
    end.slice(1).forEach((x, i) => expect(x.y).toBeGreaterThan(end[i].y));
    for (const x of end) expect(side(x)[1]).toBeLessThan(1080);
    // It leaves the face alone, up top, and it's over by where the lyrics are. They're gone once it's signed.
    const plain = said(last.end - 0.1);
    expect(plain.map((x) => x.text)).not.toContain('Directed by Nova');
    expect(plain[0].y).toBeGreaterThan(1920 * 0.46);
    expect(plain.at(-1)!.y).toBeLessThan(1920 * 0.64);
    expect(end.at(-1)!.y).toBeLessThan(1920 * 0.76);
  });

  it('only draws the big page again when something on it changes', () => {
    const keys = (from: number, to: number) => new Set(Array.from({ length: 200 }, (_, i) => gameCard(game, from + ((to - from) * i) / 200)));
    expect(keys(game.openUntil + 0.01, game.done.at - 0.01)).toEqual(new Set(['']));
    expect(keys(first.start + 0.4, game.openUntil - 0.3).size).toBe(1);
    expect(keys(last.end - 0.6, last.end).size).toBe(1);
  });
});

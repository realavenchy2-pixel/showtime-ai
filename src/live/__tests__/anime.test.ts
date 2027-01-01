import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject } from '@/engine/actions';
import { animeStep, heroYes, setAnimeSetup, settleAnime, startAnime } from '@/engine/anime';
import { DEMO_TRACKS, songFromDemo, withScenes } from '@/engine/samples';
import type { Project } from '@/engine/types';

import { bringAnime, redoShot, redoTheHero, resumeAnime, rewriteShot, writeStoryboard } from '../anime';
import { gate } from '../runner';

// The maker of anime snippets against a pretend studio: what it asks for, in what order, what it never asks
// for twice, and what's left standing when something goes wrong.

const files = vi.hoisted(() => ({ kept: new Map<string, string>(), gone: [] as string[], n: 0 }));
vi.mock('@/media/library', () => ({
  saveMedia: async (_: unknown, kind: string) => {
    const id = `${kind}-${++files.n}`;
    files.kept.set(id, id);
    return id;
  },
  mediaBlob: async (id: string) => (files.kept.has(id) ? new Blob([id]) : undefined),
  removeMedia: async (id: string) => {
    files.kept.delete(id);
    files.gone.push(id);
  },
}));
vi.mock('@/media/pictures', () => ({
  pictureData: async (source: Blob | string) => `data:image/jpeg;base64,${btoa(typeof source === 'string' ? source : await source.text())}`,
  keepPicture: async (_: string, opts: { thumb?: boolean }) => {
    const mediaId = `art-${++files.n}`;
    files.kept.set(mediaId, mediaId);
    return { mediaId, ...(opts.thumb ? { thumb: 'small' } : {}) };
  },
}));

const cfg = { url: 'https://studio.test/api', session: 's', project: 'p', anime: true };
let project: Project;
const host = {
  project: () => project,
  apply: (_: string, fn: (p: Project) => Project) => {
    project = fn(project);
  },
};
let asked: { path: string; body: Record<string, unknown> }[];
let answer: Record<string, (body: Record<string, unknown>, n: number) => { status?: number; body?: unknown }>;
let most: number;

const shot = (n: number | string) => ({ beat: `Beat ${n}`, frame: `Frame ${n}`, motion: `Motion ${n}`, camera: 'Low' });
const of = (path: string) => asked.filter((a) => a.path === path);
const plain = (data: unknown) => atob(String(data).split(',')[1]);
const setup = () => {
  project = startAnime(createProject({ song: withScenes({ ...songFromDemo(DEMO_TRACKS[0]), analyzed: true }), formats: ['9:16'], path: 'vision' }), { seconds: 15 });
};

beforeEach(() => {
  files.kept.clear();
  files.gone.length = 0;
  asked = [];
  most = 0;
  let now = 0;
  setup();
  answer = {
    '/v1/anime/board': (b) => (b.change ? { body: { shot: shot('new'), note: 'Done.' } } : { body: { title: 'T', hero: 'Locs and a red coat', world: 'Bridges', note: 'N', shots: (b.shots as unknown[]).map((_, i) => shot(i + 1)) } }),
    '/v1/anime/draw': () => ({ body: { dataUrl: 'data:image/jpeg;base64,AAAA' } }),
    '/v1/anime/move': (_, n) => ({ body: { id: `f:${n}`, status: 'queued' } }),
    '/v1/broll': (_, n) => ({ body: { id: 'x', status: 'ready', url: `https://v3.fal.media/${n}.mp4` } }),
    '/v1/fetch': () => ({ body: 'file' }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const full = new URL(url).pathname.replace('/api', '');
    const path = full.startsWith('/v1/broll/') ? '/v1/broll' : full;
    const body = { ...(typeof init.body === 'string' ? JSON.parse(init.body) : {}), at: decodeURIComponent(full.split('/').pop()!) };
    asked.push({ path, body });
    const nth = of(path).length;
    now += 1;
    most = Math.max(most, now);
    await new Promise((r) => setTimeout(r, 2));
    now -= 1;
    const out = (answer[path] ?? (() => ({ status: 404, body: {} })))(body, nth);
    return new Response(out.body === 'file' ? new Blob(['mp4']) : JSON.stringify(out.body ?? {}), { status: out.status ?? 200, headers: { 'content-type': out.body === 'file' ? 'video/mp4' : 'application/json' } });
  });
});

const run = async (goal: 'art' | 'clip') => {
  await writeStoryboard(host, cfg, 'p');
  return bringAnime(host, cfg, 'p', goal, { pollMs: 1 });
};
const step = () => animeStep(project.anime!);

describe('from the song to a finished snippet', () => {
  it('writes it, draws one hero, then every shot with that hero, the first one before the rest', async () => {
    expect(await run('art')).toBe('done');
    expect(step()).toBe('drawn');
    const draws = of('/v1/anime/draw').map((d) => d.body);
    const n = project.anime!.shots.length;
    expect(draws).toHaveLength(n + 1);
    expect(draws[0]).toMatchObject({ what: 'hero', hero: 'Locs and a red coat', redo: false });
    const hero = project.anime!.hero.art!.mediaId;
    draws.slice(1).forEach((d) => expect(plain(d.heroArt)).toBe(hero));
    // The first shot shows the others what the place looks like.
    expect(draws[1].seen).toBeUndefined();
    draws.slice(2).forEach((d) => expect(plain(d.seen)).toBe(project.anime!.shots[0].art!.mediaId));
    expect(most).toBeLessThanOrEqual(3);
    // A small copy only where the home screen needs one.
    expect(project.anime!.shots.map((s) => !!s.art!.thumb)).toEqual([true, ...Array(n - 2).fill(false), true]);
  });

  it('brings every drawing to life for as long as its shot runs, and the edit is done', async () => {
    expect(await run('clip')).toBe('done');
    expect(step()).toBe('ready');
    expect(project.final.locked).toBe(true);
    const moves = of('/v1/anime/move').map((m) => m.body);
    expect(moves).toHaveLength(project.anime!.shots.length);
    for (const s of project.anime!.shots) {
      const mine = moves.find((m) => plain(m.still) === s.art!.mediaId)!;
      expect(mine.seconds).toBeCloseTo(s.end - s.start + 0.2, 1);
      expect(mine).toMatchObject({ motion: s.motion, aspect: '9:16', backup: false });
    }
    // Done is done: asked again, nothing runs.
    const before = asked.length;
    expect(await bringAnime(host, cfg, 'p', 'clip', { pollMs: 1 })).toBe('done');
    expect(asked).toHaveLength(before);
  });

  it('each one moves as soon as it is drawn, with the rest still on their way', async () => {
    const steps = new Set<string>();
    const apply = host.apply;
    host.apply = (id, fn) => {
      apply(id, fn);
      if (project.anime?.goal === 'clip') steps.add(step());
    };
    expect(await run('clip')).toBe('done');
    host.apply = apply;
    const paths = asked.map((a) => a.path);
    expect(paths.indexOf('/v1/anime/move')).toBeLessThan(paths.lastIndexOf('/v1/anime/draw'));
    // One thing to them, not a back and forth between drawing and moving.
    expect(steps).toEqual(new Set(['board', 'moving', 'ready']));
  });

  it("sends the artist's photo for the storyboard and the hero, and nowhere else", async () => {
    files.kept.set('selfie', 'selfie');
    project = setAnimeSetup(project, { who: 'me', photoId: 'selfie' });
    await run('clip');
    expect(plain(of('/v1/anime/board')[0].body.photo)).toBe('selfie');
    const draws = of('/v1/anime/draw').map((d) => d.body);
    expect(plain(draws[0].photo)).toBe('selfie');
    draws.slice(1).forEach((d) => expect(d.photo).toBeUndefined());
  });

  it("a photo that can't be used is dropped, off the device too", async () => {
    files.kept.set('selfie', 'selfie');
    project = setAnimeSetup(project, { who: 'me', photoId: 'selfie' });
    const board = answer['/v1/anime/board'];
    answer['/v1/anime/board'] = (b, n) => ({ body: { ...(board(b, n).body as object), photoProblem: 'Send one with the light on you.' } });
    await writeStoryboard(host, cfg, 'p');
    expect(project.anime!.hero).toMatchObject({ who: 'made', error: 'Send one with the light on you.' });
    expect(files.gone).toContain('selfie');
  });

  it('two taps are one job', async () => {
    await writeStoryboard(host, cfg, 'p');
    await Promise.all([bringAnime(host, cfg, 'p', 'art', { pollMs: 1 }), bringAnime(host, cfg, 'p', 'art', { pollMs: 1 })]);
    expect(of('/v1/anime/draw')).toHaveLength(project.anime!.shots.length + 1);
    expect(new Set(of('/v1/anime/draw').map((d) => d.body.jobId)).size).toBe(of('/v1/anime/draw').length);
  });
});

describe('a few at a time', () => {
  it('lets so many through at once, in order, and one that breaks makes room like any other', async () => {
    const through = gate(2);
    let now = 0;
    let peak = 0;
    const order: number[] = [];
    const out = await Promise.allSettled(
      [1, 2, 3, 4, 5].map((n) =>
        through(async () => {
          order.push(n);
          peak = Math.max(peak, (now += 1));
          await new Promise((r) => setTimeout(r, 3));
          now -= 1;
          if (n === 2) throw new Error('no');
          return n;
        }),
      ),
    );
    expect(peak).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
    expect(out.map((x) => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
  });
});

describe('when something goes wrong', () => {
  it("a shot the first engine can't finish goes to the other one before anyone hears about it", async () => {
    await run('art');
    let failed = false;
    answer['/v1/broll'] = (_, n) => (failed ? { body: { id: 'x', status: 'ready', url: `https://v3.fal.media/${n}.mp4` } } : ((failed = true), { body: { id: 'x', status: 'failed', error: 'No luck' } }));
    expect(await bringAnime(host, cfg, 'p', 'clip', { pollMs: 1 })).toBe('done');
    const moves = of('/v1/anime/move').map((m) => m.body);
    expect(moves).toHaveLength(project.anime!.shots.length + 1);
    expect(moves.filter((m) => m.backup)).toHaveLength(1);
    expect(project.anime!.shots.every((s) => !s.error)).toBe(true);
  });

  it('one that fails twice says why, the rest still come in, and going again only makes that one', async () => {
    await run('art');
    const bad = project.anime!.shots[2].motion;
    const ids: string[] = [];
    answer['/v1/anime/move'] = (b, n) => {
      if (b.motion === bad) ids.push(`f:${n}`);
      return { body: { id: `f:${n}`, status: 'queued' } };
    };
    const fine = answer['/v1/broll'];
    answer['/v1/broll'] = (b, n) => (ids.includes(String(b.at)) ? { body: { status: 'failed', error: 'Kling said no' } } : fine(b, n));
    expect(await bringAnime(host, cfg, 'p', 'clip', { pollMs: 1 })).toBe('failed');
    const stuck = project.anime!.shots[2];
    expect(stuck.clip).toBeUndefined();
    expect(stuck.error).toBeTruthy();
    // White label: they never hear whose engine it was.
    expect(stuck.error).not.toMatch(/kling/i);
    expect(project.anime!.shots.filter((s) => s.clip)).toHaveLength(project.anime!.shots.length - 1);
    answer['/v1/broll'] = fine;
    const before = of('/v1/anime/move').length;
    expect(await bringAnime(host, cfg, 'p', 'clip', { pollMs: 1 })).toBe('done');
    expect(of('/v1/anime/move')).toHaveLength(before + 1);
    expect(project.final.locked).toBe(true);
  });

  it('out of credits, it stops at the first one with nothing marked as broken', async () => {
    await writeStoryboard(host, cfg, 'p');
    answer['/v1/anime/draw'] = () => ({ status: 402, body: { error: { message: 'Get credits', code: 'NO_CREDITS' } } });
    expect(await bringAnime(host, cfg, 'p', 'art', { pollMs: 1 })).toBe('unpaid');
    expect(of('/v1/anime/draw')).toHaveLength(1);
    expect(step()).toBe('board');
    expect(project.anime!.hero).toMatchObject({ making: undefined, error: undefined });
    expect(project.anime!.begun).toBeUndefined();
  });

  it("past what a video comes with, it says so once and keeps what's made", async () => {
    await writeStoryboard(host, cfg, 'p');
    answer['/v1/anime/draw'] = (_, n) => (n > 3 ? { status: 429, body: { error: { message: "That's all the AI work this video comes with.", code: 'SPEND_LIMIT' } } } : { body: { dataUrl: 'data:image/jpeg;base64,AAAA' } });
    expect(await bringAnime(host, cfg, 'p', 'art', { pollMs: 1 })).toBe('spent');
    expect(project.anime!.error).toMatch(/all the AI work/);
    expect(project.anime!.shots.filter((s) => s.art)).toHaveLength(2);
    expect(project.anime!.shots.every((s) => !s.error && !s.making)).toBe(true);
  });

  it('the page closed in the middle of drawing: it carries on by itself, from what was drawn', async () => {
    await writeStoryboard(host, cfg, 'p');
    // Two drawings in, the tab's gone: what's saved is this.
    let saved: Project | undefined;
    const draw = answer['/v1/anime/draw'];
    answer['/v1/anime/draw'] = (b, n) => {
      if (n === 4) saved = JSON.parse(JSON.stringify(project));
      return draw(b, n);
    };
    await bringAnime(host, cfg, 'p', 'art', { pollMs: 1 });
    expect(project.anime!.goal).toBeUndefined();
    answer['/v1/anime/draw'] = draw;
    project = settleAnime(saved!);
    const had = project.anime!.shots.filter((s) => s.art).length;
    expect(project.anime!.goal).toBe('art');
    const before = of('/v1/anime/draw').length;
    resumeAnime(host, cfg, project);
    resumeAnime(host, cfg, project);
    await vi.waitFor(() => expect(step()).toBe('drawn'), 10_000);
    expect(of('/v1/anime/draw')).toHaveLength(before + project.anime!.shots.length - had);
    await vi.waitFor(() => expect(project.anime!.goal).toBeUndefined());
  });

  it('the page closed while it was being written: the same ask, by the same name', async () => {
    let saved: Project | undefined;
    const board = answer['/v1/anime/board'];
    answer['/v1/anime/board'] = (b, n) => {
      saved = JSON.parse(JSON.stringify(project));
      return board(b, n);
    };
    await writeStoryboard(host, cfg, 'p');
    project = settleAnime(saved!);
    expect(step()).toBe('setup');
    resumeAnime(host, cfg, project);
    await vi.waitFor(() => expect(step()).toBe('board'));
    const [one, two] = of('/v1/anime/board').map((x) => x.body.jobId);
    expect(two).toBe(one);
    // Asked again on purpose, it's another one.
    await writeStoryboard(host, cfg, 'p');
    expect(of('/v1/anime/board')[2].body.jobId).not.toBe(one);
  });

  it('the page closed while shots were moving: it waits for those, and asks for nothing twice', async () => {
    await run('art');
    const [a, b] = project.anime!.shots;
    project = settleAnime({ ...project, anime: { ...project.anime!, shots: project.anime!.shots.map((s) => (s.id === a.id ? { ...s, making: 'clip' as const, remoteId: 'f:old' } : s.id === b.id ? { ...s, making: 'art' as const } : s)) } });
    resumeAnime(host, cfg, project);
    resumeAnime(host, cfg, project);
    await vi.waitFor(() => expect(project.anime!.shots[0].clip).toBeTruthy(), 10_000);
    expect(of('/v1/anime/move')).toHaveLength(0);
    expect(of('/v1/broll').every((x) => x.body.at === 'f:old')).toBe(true);
    expect(project.anime!.shots[1].making).toBeUndefined();
  }, 15_000);
});

describe('changing one thing', () => {
  it('a new drawing of one shot moves too, once the rest do, and the old one is still there to go back to', async () => {
    await run('clip');
    const old = project.anime!.shots[1];
    const before = asked.length;
    expect(await redoShot(host, cfg, 'p', old.id, 'art', { pollMs: 1 })).toBe('done');
    const since = asked.slice(before).map((x) => x.path);
    expect(since.filter((x) => x === '/v1/anime/draw')).toHaveLength(1);
    expect(since.filter((x) => x === '/v1/anime/move')).toHaveLength(1);
    const now = project.anime!.shots[1];
    expect(now.art!.mediaId).not.toBe(old.art!.mediaId);
    expect(now.before).toMatchObject({ art: old.art, clip: old.clip });
    expect(files.gone).not.toContain(old.clip!.mediaId);
    // A second look at it goes to the other painter first, and it's still the best engine that moves it.
    expect(asked.slice(before)[0].body.redo).toBe(true);
    expect(of('/v1/anime/move').at(-1)!.body.backup).toBe(false);
    // Redone once more, the oldest one is cleared off the device.
    await redoShot(host, cfg, 'p', old.id, 'clip', { pollMs: 1 });
    expect(of('/v1/anime/move').at(-1)!.body.backup).toBe(true);
    expect(files.gone).toContain(old.clip!.mediaId);
    expect(project.final.locked).toBe(true);
  });

  it('another idea for one shot is written, drawn and moved, with the storyboard around it', async () => {
    await run('clip');
    const id = project.anime!.shots[3].id;
    expect(await rewriteShot(host, cfg, 'p', id, 'make it rain fire', { pollMs: 1 })).toBe('done');
    const change = of('/v1/anime/board')[1].body;
    expect(change).toMatchObject({ change: { n: 4, said: 'make it rain fire' }, hero: 'Locs and a red coat' });
    expect(change.board).toHaveLength(project.anime!.shots.length);
    expect(of('/v1/anime/draw').at(-1)!.body).toMatchObject({ frame: 'Frame new', redo: false });
    expect(project.anime!.shots[3]).toMatchObject({ beat: 'Beat new', clip: expect.anything(), before: { beat: 'Beat 4' } });
  });

  it('before anything is drawn, a new idea is only words', async () => {
    await writeStoryboard(host, cfg, 'p');
    await rewriteShot(host, cfg, 'p', project.anime!.shots[0].id, undefined, { pollMs: 1 });
    expect(of('/v1/anime/draw')).toHaveLength(0);
    expect(project.anime!.shots[0].beat).toBe('Beat new');
  });

  it('a new hero goes into every shot, drawn again', async () => {
    await run('art');
    const was = project.anime!.hero.art!.mediaId;
    const before = of('/v1/anime/draw').length;
    expect(await redoTheHero(host, cfg, 'p', 'a white coat')).toBe('done');
    // Only them: the shots wait for a yes.
    expect(of('/v1/anime/draw')).toHaveLength(before + 1);
    expect(animeStep(project.anime!)).toBe('hero');
    project = heroYes(project);
    await run('art');
    const draws = of('/v1/anime/draw').map((d) => d.body);
    const again = draws.slice(project.anime!.shots.length + 1);
    // Asked for something new, it's the best painter's again. Only "a different one" goes to the other.
    expect(again[0]).toMatchObject({ what: 'hero', redo: false, hero: 'Locs and a red coat Different this time: a white coat' });
    expect(again).toHaveLength(project.anime!.shots.length + 1);
    expect(plain(again[1].heroArt)).toBe(project.anime!.hero.art!.mediaId);
    expect(files.gone).toContain(was);
    const count = of('/v1/anime/draw').length;
    await redoTheHero(host, cfg, 'p');
    expect(of('/v1/anime/draw')[count].body).toMatchObject({ what: 'hero', redo: true });
  });
});

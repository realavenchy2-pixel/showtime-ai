import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject, settle, videoRange } from '@/engine/actions';
import { DEMO_TRACKS, songFromDemo } from '@/engine/samples';
import type { BrollIdea, Project } from '@/engine/types';

import { StudioError } from '../client';
import { JobFailed, jobName, startOnce } from '../jobs';
import { runBroll } from '../runner';

const rig = vi.hoisted(() => ({ begins: undefined as number | undefined, cut: [] as number[][], kept: 0, heard: [] as string[], apart: [] as number[][] }));
vi.mock('@/media/library', () => ({ saveMedia: async () => 'clip-1', mediaBlob: async (id: string) => (id.startsWith('room') ? new Blob(['room']) : undefined), removeMedia: async () => undefined }));
vi.mock('@/media/audio', () => ({ cutPart: async (_: unknown, from: number, to: number) => (rig.cut.push([from, to]), new Blob(['part'], { type: 'audio/wav' })) }));
vi.mock('@/media/lineUp', () => ({ lineUp: async () => rig.begins }));
vi.mock('@/media/pictures', () => ({ pictureData: async () => 'data:image/jpeg;base64,cm9vbQ==', keepPicture: async () => ({ mediaId: `room-${(rig.kept += 1)}` }) }));
vi.mock('@/media/parts', () => ({
  cutOf: async (song: { parts?: unknown }, which: string, from: number, to: number) => (song.parts ? (rig.heard.push(which), rig.cut.push([from, to]), new Blob([which], { type: 'audio/wav' })) : undefined),
  toTakeApart: async (_: unknown, from: number, to: number) => (rig.apart.push([from, to]), new Blob(['whole'], { type: 'audio/wav' })),
}));
vi.mock('../trim', () => ({ trimShot: async () => undefined }));

// What a dropped connection can and can't cost: the studio knows each job by name.

describe('naming a job', () => {
  it('is the same for the same ask, and different the moment anything about it changes', () => {
    const ask = { model: 'muse', prompt: 'rain on a window', durationSec: 5 };
    expect(jobName('idea1', ask)).toBe(jobName('idea1', { ...ask }));
    const names = [jobName('idea1', ask), jobName('idea2', ask), jobName('idea1', { ...ask, prompt: 'snow' }), jobName('idea1', { ...ask, model: 'omni' }), jobName('idea1', ask, 1)];
    expect(new Set(names).size).toBe(5);
    // The studio keeps letters, numbers and these marks.
    for (const n of names) expect(n).toMatch(/^[\w:.-]+$/);
  });
});

describe('starting a job once', () => {
  const lost = () => new StudioError('gone', 0, 'UNREACHABLE');
  it('asks again when the answer got lost or it is still being started, and takes no for an answer', async () => {
    const answers = [lost(), new StudioError('one moment', 409, 'JOB_STARTING'), { id: 'j', status: 'queued' as const }];
    const start = vi.fn(async () => {
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    });
    expect(await startOnce(start, () => true, 1)).toEqual({ id: 'j', status: 'queued' });
    expect(start).toHaveBeenCalledTimes(3);
    const no = vi.fn(async () => {
      throw new StudioError('That is all for today.', 429, 'SPEND_LIMIT');
    });
    await expect(startOnce(no, () => true, 1)).rejects.toThrow('That is all for today.');
    expect(no).toHaveBeenCalledTimes(1);
  });

  it('stops when nobody is waiting anymore, or the studio stays gone', async () => {
    const gone = vi.fn(async () => {
      throw lost();
    });
    await expect(startOnce(gone, () => true, 1)).rejects.toThrow('gone');
    expect(gone).toHaveBeenCalledTimes(5);
    await expect(startOnce(gone, () => false, 1)).rejects.toThrow('gone');
    expect(gone).toHaveBeenCalledTimes(6);
  });
});

describe('b-roll over a bad connection', () => {
  /** A studio that remembers jobs by name, on a line that drops the first answer to every start. */
  function studio(opts: { drop?: boolean; fails?: number; limit?: number } = {}) {
    const jobs = new Map<string, string>();
    const paid: string[] = [];
    const heard = new Set<string>();
    let failing = opts.fails ?? 0;
    const answer = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'POST' && url.endsWith('/v1/broll')) {
        const { jobId } = JSON.parse(String(init.body));
        if (opts.limit !== undefined && !jobs.has(jobId) && paid.length >= opts.limit) return answer({ error: { message: "That's all the AI work this video comes with. Everything you have is saved.", code: 'SPEND_LIMIT' } }, 429);
        if (!jobs.has(jobId)) {
          jobs.set(jobId, `r${jobs.size + 1}`);
          paid.push(jobId);
        }
        if (opts.drop && !heard.has(jobId)) {
          heard.add(jobId);
          throw new TypeError('Failed to fetch');
        }
        return answer({ id: jobs.get(jobId), status: 'queued' });
      }
      if (url.includes('/v1/broll/')) return answer(failing-- > 0 ? { id: 'x', status: 'failed', error: 'no luck' } : { id: 'x', status: 'ready', url: 'https://v3b.fal.media/files/x/clip.mp4' });
      return new Response(new Blob(['clip'], { type: 'video/mp4' }));
    });
    return { paid };
  }
  const idea = (id: string): BrollIdea => ({ id, lyric: '', shot: `Shot of ${id}`, at: 4, durationSec: 3, status: 'idea', keep: true, model: 'muse' });
  let p: Project;
  const host = { project: () => p, apply: (_: string, fn: (x: Project) => Project) => void (p = fn(p)) };
  const run = async () => {
    p = { ...p, job: { id: 'j1', stage: 'broll', label: '', progress: 0, elapsedMs: 0, durationMs: 1, external: true } as Project['job'] };
    await runBroll(host, { url: 'https://studio.test' }, p.id, 'j1', 1);
  };
  beforeEach(() => {
    const made = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Drill', formats: ['9:16'], pipeline: 'live' }));
    p = { ...made, broll: { approved: false, ideas: [idea('a'), idea('b')] } };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('pays for each clip once, however many times it had to ask', async () => {
    const { paid } = studio({ drop: true });
    await run();
    expect(paid).toHaveLength(2);
    expect(p.broll.ideas.map((i) => i.mediaId)).toEqual(['clip-1', 'clip-1']);
    expect(p.job).toBeUndefined();
  });

  it('a clip that came back with nothing is a new job the next time, not the same dead one', async () => {
    const { paid } = studio({ fails: 1 });
    await run();
    const dropped = p.broll.ideas.find((i) => !i.keep)!;
    expect(dropped).toMatchObject({ tries: 1, remoteId: undefined });
    p = { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => (i.id === dropped.id ? { ...i, keep: true } : { ...i, status: 'clip' as const })) } };
    await run();
    expect(paid).toHaveLength(3);
    expect(new Set(paid).size).toBe(3);
    expect(p.broll.ideas.find((i) => i.id === dropped.id)!.mediaId).toBe('clip-1');
  });

  it('says it plainly when the video runs into its limit, and keeps what was made', async () => {
    studio({ limit: 1 });
    await run();
    expect(p.broll.ideas.filter((i) => i.mediaId)).toHaveLength(1);
    expect(p.messages.map((m) => m.text).join(' ')).toContain("That's all the AI work this video comes with.");
  });
});

describe("the band's close-ups", () => {
  const hands = (id: string, at: number): BrollIdea => ({ id, lyric: '', shot: "Close on a drummer's hands", at, durationSec: 2.9, status: 'idea', keep: true, model: 'muse' });
  type Ask = { played?: { room: string; audioUrl: string; bpm: number; beats: { t: number }[] }; durationSec: number; prompt: string };
  let p: Project;
  const host = { project: () => p, apply: (_: string, fn: (x: Project) => Project) => void (p = fn(p)) };
  /** A studio that takes the song's part and draws rooms, unless it's told not to. */
  const run = async (opts: { noRoom?: boolean; noSplit?: boolean } = {}) => {
    const asks: Ask[] = [];
    const rooms: Record<string, unknown>[] = [];
    const splits: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const answer = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/v1/look')) return rooms.push(JSON.parse(String(init.body))), opts.noRoom ? answer({ error: { message: 'no' } }, 502) : answer({ dataUrl: 'data:image/jpeg;base64,cm9vbQ==' });
      if (url.endsWith('/v1/song/upload')) return answer({ uploadUrl: 'https://up.test/part', fileUrl: 'https://v3.fal.media/files/part.wav' });
      if (url === 'https://up.test/part') return new Response('ok');
      if (url.endsWith('/v1/song/split')) return splits.push(JSON.parse(String(init.body))), opts.noSplit ? answer({ error: { message: 'no' } }, 502) : answer({ id: 's1', status: 'queued' });
      if (url.includes('/v1/song/split/')) return answer({ id: 's1', status: 'ready', parts: { drums: 'https://v3b.fal.media/d.wav', bass: 'https://v3b.fal.media/b.wav', other: 'https://v3b.fal.media/o.wav', vocals: 'https://v3b.fal.media/v.wav' } });
      if (init.method === 'POST' && url.endsWith('/v1/broll')) return asks.push(JSON.parse(String(init.body))), answer({ id: `r${asks.length}`, status: 'queued' });
      if (url.includes('/v1/broll/')) return answer({ id: 'x', status: 'ready', url: 'https://v3b.fal.media/files/x/clip.mp4' });
      return new Response(new Blob(['clip'], { type: 'video/mp4' }));
    });
    p = { ...p, job: { id: 'j1', stage: 'broll', label: '', progress: 0, elapsedMs: 0, durationMs: 1, external: true } as Project['job'] };
    await runBroll(host, { url: 'https://studio.test' }, p.id, 'j1', 1);
    return { asks, rooms, splits };
  };
  beforeEach(() => {
    const made = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Drill', formats: ['9:16'], pipeline: 'live' }));
    p = { ...made, live: { ...made.live!, room: true }, format: { mode: 'band', preset: 'bar' }, broll: { approved: false, ideas: [hands('band-drums-1', 20), hands('band-keys-2', 30)] } };
    Object.assign(rig, { begins: undefined, cut: [], kept: 0, heard: [], apart: [] });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('get one picture of the room made first, and every one of them is played to its own part of the song', async () => {
    rig.begins = 18.8;
    const { asks, rooms } = await run();
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ what: 'room', words: expect.stringMatching(/small old bar.*drummer/s) });
    expect(p.room?.mediaId).toBe('room-1');
    expect(asks).toHaveLength(2);
    for (const a of asks) {
      expect(a).toMatchObject({ durationSec: 5, prompt: "Close on a drummer's hands", played: { room: expect.stringMatching(/^data:image/), audioUrl: 'https://v3.fal.media/files/part.wav', bpm: p.song!.bpm } });
      expect(a.played!.beats.length).toBeGreaterThan(4);
    }
    expect(rig.cut.map(([from, to]) => Math.round((to - from) * 10) / 10)).toEqual([5, 5]);
    // Its own sound says it began on 18.8, so what belongs at 20 is 1.2 seconds in.
    expect(p.broll.ideas[0]).toMatchObject({ mediaId: 'clip-1', inAt: 1.2 });
    // They're there already: nothing's drawn again.
    p = { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => ({ ...i, status: 'idea' as const, remoteId: undefined })) } };
    expect((await run()).rooms).toHaveLength(0);
  });

  it('each hear only their own part, once the song is taken apart, and it is only taken apart once', async () => {
    p = { ...p, live: { ...p.live!, split: true } };
    const { splits } = await run();
    const range = videoRange(p);
    expect(splits).toHaveLength(1);
    expect(splits[0]).toMatchObject({ audioUrl: 'https://v3.fal.media/files/part.wav', jobId: expect.stringMatching(/^split:/) });
    // The part this video's made of, and a little around it.
    expect(rig.apart[0][0]).toBeLessThanOrEqual(range.start);
    expect(rig.apart[0][1]).toBeGreaterThanOrEqual(Math.min(range.end, p.song!.durationSec) - 0.1);
    expect(p.song!.parts).toMatchObject({ from: rig.apart[0][0], to: rig.apart[0][1], drums: 'clip-1' });
    expect(rig.heard.sort()).toEqual(['drums', 'other']);
    p = { ...p, broll: { ...p.broll, ideas: [hands('band-bass-1', 12)] } };
    expect((await run()).splits).toHaveLength(0);
    expect(rig.heard.at(-1)).toBe('bass');
  });

  it('hear the whole song when it would not come apart', async () => {
    p = { ...p, live: { ...p.live!, split: true } };
    const { asks, splits } = await run({ noSplit: true });
    expect(splits).toHaveLength(1);
    expect(p.song!.parts).toBeUndefined();
    expect(rig.heard).toEqual([]);
    expect(asks.every((a) => a.played?.audioUrl)).toBe(true);
  });

  it('are taken at their word when they come back without the song on them, and come without a room when there is none', async () => {
    const { asks } = await run();
    expect(p.broll.ideas[0].inAt).toBeCloseTo(20 - rig.cut[0][0], 2);
    expect(asks[0].played).toBeDefined();
    p = { ...p, room: undefined, broll: { approved: false, ideas: [hands('band-bass-1', 12), { ...hands('b', 40), shot: 'Rain on a window' }] } };
    const none = await run({ noRoom: true });
    expect(none.asks.map((a) => a.played)).toEqual([undefined, undefined]);
    expect(none.asks.some((a) => /^Rain on a window/.test(a.prompt))).toBe(true);
    expect(p.broll.ideas.every((i) => i.mediaId === 'clip-1')).toBe(true);
    // Somebody whose studio doesn't make rooms never asks for one.
    p = { ...p, live: { ...p.live!, room: undefined }, broll: { approved: false, ideas: [hands('band-bass-1', 12)] } };
    expect((await run()).rooms).toHaveLength(0);
  });
});

it('tells a dead job from a dropped line', () => expect(new JobFailed('x')).toBeInstanceOf(Error));

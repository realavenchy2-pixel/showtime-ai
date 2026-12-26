import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject, settle } from '@/engine/actions';
import { DEMO_TRACKS, songFromDemo } from '@/engine/samples';
import type { BrollIdea, Project } from '@/engine/types';

import { StudioError } from '../client';
import { JobFailed, jobName, startOnce } from '../jobs';
import { runBroll } from '../runner';

vi.mock('@/media/library', () => ({ saveMedia: async () => 'clip-1', mediaBlob: async () => undefined }));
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

it('tells a dead job from a dropped line', () => expect(new JobFailed('x')).toBeInstanceOf(Error));

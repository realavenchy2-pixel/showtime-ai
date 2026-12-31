import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject } from '@/engine/actions';
import { fixHook, hookBehind, setUpHook } from '@/engine/hook';
import { songFromImport } from '@/engine/samples';
import { useApp } from '@/engine/store';
import type { Project, Take } from '@/engine/types';
import { setPartWords } from '@/engine/words';
import { behindThem } from '@/engine/whiteRoom';
import { buildComposition } from '@/media/composition';

const files = new Map<string, Blob>();
/** Every time it's asked to make one: how to finish it, and whether it got called off. */
const asked: { finish: () => void; signal: AbortSignal; progress: (f: number) => void }[] = [];

vi.mock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));
vi.mock('@/live/account', () => ({ refreshAccount: async () => {} }));
/** Who's directing, once somebody has said. */
let nova: { id: string; name: string } | undefined;
let lineup: () => Promise<unknown> = async () => [];
vi.mock('@/live/cast', () => ({ director: () => nova, loadCast: () => lineup() }));
vi.mock('@/live/client', () => ({ chargeVideoNow: async () => {}, StudioError: Error }));
vi.mock('@/live/memory', () => ({ catchUp: () => {} }));
vi.mock('@/live/ownDirector', () => ({ OWN_ID: 'own' }));
vi.mock('@/live/session', () => ({ forProject: () => undefined, paidOnServer: () => false, upscaleServer: () => undefined, useServer: { getState: () => ({}) } }));
vi.mock('@/live/upscale', () => ({ upscaleVideo: async () => {} }));
vi.mock('@/media/keepAudio', () => ({ keepAudio: async () => {} }));
vi.mock('../awake', () => ({ stayAwake: () => () => {} }));
vi.mock('@/media/library', () => ({
  mediaBlob: async (id: string) => files.get(id),
  removeMedia: async (id: string) => void files.delete(id),
  saveMedia: async (blob: Blob) => {
    const id = `file-${files.size + 1}`;
    files.set(id, blob);
    return id;
  },
}));
vi.mock('@/media/audio', () => ({ songUrl: async () => 'blob:song' }));
vi.mock('@/media/exporter', () => ({
  canExport: () => true,
  canWriteAt: async () => true,
  exportComposition: (_comp: unknown, _url: string, opts: { signal: AbortSignal; onProgress: (f: number) => void }) =>
    new Promise((resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error('called off')));
      asked.push({ finish: () => resolve({ blob: new Blob(['video']), extension: 'mp4' }), signal: opts.signal, progress: opts.onProgress });
    }),
}));

const { exportOver, makeAhead, markOf, runExport } = await import('../exportRun');

const song = () => songFromImport({ audioId: 'a1', title: 'Broke', durationSec: 120, bpm: 120, downbeatSec: 0, peaks: [], sections: [] }, true);
const heard = [{ start: 40.4, end: 41.9, text: 'came up from nothing', or: ['came up from mudd'] }, { start: 43, end: 44, text: 'run it up' }];
/** A hook that's shot, cut and ready to be made. */
function ready(): Project {
  const p = setUpHook(createProject({ song: song(), formats: ['9:16'], path: 'ai' }), { from: 40, seconds: 15 });
  return { ...setPartWords(p, p.range!, heard), final: { builds: 1, locked: true }, exportState: { ...p.exportState, formats: ['9:16'] } };
}
const now = (id: string) => useApp.getState().projects[id];
const put = (p: Project) => useApp.setState((s) => ({ projects: { ...s.projects, [p.id]: p }, order: [p.id, ...s.order] }));
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('making it before they sign in', () => {
  beforeEach(() => {
    files.clear();
    asked.length = 0;
    nova = undefined;
    lineup = async () => [];
  });

  it('is there the moment they are, and is made once', async () => {
    const p = ready();
    put(p);
    const made = makeAhead(p.id);
    void makeAhead(p.id);
    await settle();
    expect(asked).toHaveLength(1);
    // Nothing says it's working on it: nobody asked for it yet.
    expect(now(p.id).job).toBeUndefined();
    asked[0].finish();
    await made;
    expect(now(p.id).exportState).toMatchObject({ done: false, ahead: { mediaId: 'file-1', extension: 'mp4' } });
    // Looked at again: it's still that one.
    await makeAhead(p.id);
    expect(asked).toHaveLength(1);

    expect(await runExport(p.id)).toBe('done');
    expect(asked).toHaveLength(1);
    expect(now(p.id).exportState).toMatchObject({ done: true, files: [{ format: '9:16', mediaId: 'file-1', extension: 'mp4' }] });
    expect(now(p.id).exportState.ahead).toBeUndefined();
    expect([...files.keys()]).toEqual(['file-1']);
  });

  it('is still that video when the page is back before anybody said who directed it', async () => {
    const p = ready();
    put(p);
    nova = { id: 'n', name: 'Nova' };
    const made = makeAhead(p.id);
    await settle();
    asked[0].finish();
    await made;
    // They went off to sign in: the page starts over, and the lineup's on its way.
    nova = undefined;
    let here = () => {};
    lineup = () => new Promise((r) => (here = () => r((nova = { id: 'n', name: 'Nova' }))));
    const out = runExport(p.id);
    await settle();
    expect(now(p.id).job).toBeDefined();
    here();
    expect(await out).toBe('done');
    expect(asked).toHaveLength(1);
    expect(now(p.id).exportState.files?.[0].mediaId).toBe('file-1');
  });

  it("is waited for when it's nearly there", async () => {
    const p = ready();
    put(p);
    void makeAhead(p.id);
    await settle();
    asked[0].progress(0.6);
    const out = runExport(p.id);
    await settle();
    expect(now(p.id).job?.progress).toBeCloseTo(0.6, 2);
    asked[0].finish();
    expect(await out).toBe('done');
    expect(asked).toHaveLength(1);
  });

  it('starts over when something on it changes, and only then', async () => {
    const p = ready();
    put(p);
    void makeAhead(p.id);
    await settle();
    // They looked at the words, and that's what they say: it's the same video.
    useApp.getState().apply(p.id, (x) => fixHook(x, { lines: heard.map((h) => h.text) }));
    void makeAhead(p.id);
    await settle();
    expect(asked).toHaveLength(1);
    // Two changes, one after the other: the last one gets made.
    useApp.getState().apply(p.id, (x) => fixHook(x, { lines: ['came up from mudd', 'run it up'] }));
    void makeAhead(p.id);
    useApp.getState().apply(p.id, (x) => hookBehind(x, x.fx.spotlight ? undefined : 'light'));
    const last = makeAhead(p.id);
    await settle();
    await settle();
    expect(asked[0].signal.aborted).toBe(true);
    expect(asked).toHaveLength(2);
    asked[1].finish();
    await last;
    const { exportState, ...rest } = now(p.id);
    expect(exportState.ahead?.mediaId).toBe('file-1');
    // The old one's no use when it changed after: it's made the usual way.
    put({ ...rest, exportState, title: 'Other name' });
    const out = runExport(p.id);
    await settle();
    await settle();
    expect(asked).toHaveLength(3);
    asked[2].finish();
    expect(await out).toBe('done');
    expect(now(p.id).exportState.files?.[0].mediaId).toBe('file-2');
  });

  it('knows one video from another by what is on it', () => {
    const p: Project = { ...ready(), takes: [{ id: 't1', start: 40, end: 56, kept: true, mediaId: 'm1', mediaOffsetSec: 0 } as Take] };
    const of = (x: Project) => markOf(buildComposition(x, { format: '9:16', effects: true })!);
    expect(of(p)).toBe(of({ ...p, song: { ...p.song!, lyrics: p.song!.lyrics.map(({ sectionId, words }) => ({ sectionId, words })) } }));
    expect(of(p)).not.toBe(of(hookBehind(p, p.fx.spotlight ? undefined : 'light')));
    expect(of(p)).not.toBe(of(fixHook(p, { lines: ['came up from mudd', 'run it up'] })));
  });
});

describe('changing it while it is being made', () => {
  beforeEach(() => {
    files.clear();
    asked.length = 0;
  });

  it('gets the change in before the next one starts by itself', async () => {
    const p = ready();
    put(p);
    // The post starts one whenever there's none running and none done.
    const stop = useApp.subscribe(() => {
      const x = now(p.id);
      if (!x.job && !x.exportState.done) void Promise.resolve().then(() => runExport(p.id));
    });
    void runExport(p.id);
    await settle();
    expect(asked).toHaveLength(1);
    const was = behindThem(now(p.id).fx);
    await exportOver(p.id, () => useApp.getState().apply(p.id, (x) => hookBehind(x, 'white')));
    await settle();
    expect(was).not.toBe('white');
    expect(asked[0].signal.aborted).toBe(true);
    expect(behindThem(now(p.id).fx)).toBe('white');
    expect(asked).toHaveLength(2);
    asked[1].finish();
    await settle();
    expect(now(p.id).exportState.done).toBe(true);
    stop();
  });

  it('just does it when nothing is running', async () => {
    const p = ready();
    put(p);
    await exportOver(p.id, () => useApp.getState().apply(p.id, (x) => hookBehind(x, 'white')));
    expect(behindThem(now(p.id).fx)).toBe('white');
  });
});

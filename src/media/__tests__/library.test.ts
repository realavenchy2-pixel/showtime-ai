import Module from 'node:module';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lostByLeaving, originalName, unsavedLine, useUnsaved } from '../unsaved';

vi.mock('expo-asset', () => ({ Asset: {} }));
// The demo beats are bundled files: a number each, the way the app's bundler hands them over.
(Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions['.mp3'] = (m) => void (m.exports = 1);

/** The browser's storage, with the ways it lets you down: full, closed in the background, not there at all, or no files (a private Safari tab). */
function browser() {
  const disk = new Map<string, unknown>();
  const state = { full: false, dead: false, blocked: false, noFiles: false, opens: 0 };
  const later = (fn?: (() => void) | null) => setTimeout(() => fn?.(), 0);
  const open = () => {
    state.opens += 1;
    const req: Record<string, any> = {};
    const mine = { dead: false };
    if (state.blocked) return later(() => req.onerror?.()), req;
    // Whatever killed the last connection doesn't reach the next one.
    mine.dead = state.dead;
    req.result = {
      transaction: (_: string, mode: string) => {
        if (mine.dead) {
          state.dead = false;
          throw Object.assign(new Error('The database connection is closing.'), { name: 'InvalidStateError' });
        }
        const t: Record<string, any> = {};
        const writes: (() => void)[] = [];
        let refused = false;
        const request = (result: unknown) => {
          const r: Record<string, any> = { result };
          later(() => r.onsuccess?.());
          return r;
        };
        t.objectStore = () => ({
          get: (id: string) => request(disk.get(id)),
          put: (b: unknown, id: string) => ((refused ||= state.noFiles && b instanceof Blob), writes.push(() => disk.set(id, b)), request(id)),
          delete: (id: string) => (writes.push(() => disk.delete(id)), request(undefined)),
        });
        // Each request says it worked. Whether any of it stuck is only known when the transaction ends.
        if (mode === 'readwrite') setTimeout(() => (state.full || refused ? t.onabort?.() : (writes.forEach((w) => w()), t.oncomplete?.())), 1);
        return t;
      },
    };
    later(() => req.onsuccess?.());
    return req;
  };
  return { disk, state, open };
}

let world: ReturnType<typeof browser>;
let library: typeof import('../library.web');
let leaving: ((e: { preventDefault: () => void }) => void)[] = [];
const take = () => new Blob(['frames'], { type: 'video/mp4' });

beforeEach(async () => {
  world = browser();
  leaving = [];
  vi.stubGlobal('indexedDB', { open: () => world.open() });
  vi.stubGlobal('window', { addEventListener: (_: string, fn: never) => leaving.push(fn), removeEventListener: (_: string, fn: never) => (leaving = leaving.filter((x) => x !== fn)) });
  vi.resetModules();
  library = await import('../library.web');
  ({ useUnsaved: store } = await import('../unsaved'));
  store.setState({ items: [] });
});
let store: typeof useUnsaved;
afterEach(() => vi.unstubAllGlobals());

describe('keeping footage', () => {
  it('counts as saved only when it is really on the disk', async () => {
    const id = await library.saveMedia(take(), 'take');
    expect(world.disk.has(id)).toBe(true);
    expect(store.getState().items).toEqual([]);
    expect(leaving).toHaveLength(0);
    expect((await library.mediaBlob(id))?.size).toBe(6);
  });

  it('says so when there was no room, keeps it for this tab, and checks before they leave', async () => {
    world.state.full = true;
    const id = await library.saveMedia(take(), 'take');
    expect(world.disk.size).toBe(0);
    expect(store.getState().items).toMatchObject([{ id, kind: 'take' }]);
    // Going to sign in or to pay would lose it.
    expect(lostByLeaving(store.getState().items)).toHaveLength(1);
    // Still there to play, cut and hand over.
    expect((await library.mediaBlob(id))?.size).toBe(6);
    const stay = vi.fn();
    leaving.forEach((fn) => fn({ preventDefault: stay }));
    expect(stay).toHaveBeenCalledTimes(1);
    // No room yet. Then there is.
    expect(await library.storeAgain()).toBe(1);
    world.state.full = false;
    expect(await library.storeAgain()).toBe(0);
    expect(world.disk.has(id)).toBe(true);
    expect(leaving).toHaveLength(0);
  });

  it('opens the storage again when the phone closed it in the background', async () => {
    world.state.dead = true;
    const id = await library.saveMedia(take(), 'take');
    expect(world.state.opens).toBe(2);
    expect(world.disk.has(id)).toBe(true);
    expect(store.getState().items).toEqual([]);
  });

  it('gets a take through signing in or paying in a private Safari tab, which stores bytes but no files', async () => {
    world.state.noFiles = true;
    const id = await library.saveMedia(take(), 'take');
    // Closing the tab still loses it, and it says so. Going to another page and coming back doesn't.
    expect(store.getState().items).toMatchObject([{ id, kind: 'take', tab: true }]);
    expect(lostByLeaving(store.getState().items)).toEqual([]);
    vi.resetModules();
    const back = await import('../library.web');
    const file = await back.mediaBlob(id);
    expect([file?.size, file?.type]).toEqual([6, 'video/mp4']);
    // The same file every time, not another copy of the whole take.
    expect(await back.mediaBlob(id)).toBe(file);
  });

  it('has a private window covered, and does not fuss over pictures the app can make again', async () => {
    world.state.blocked = true;
    await library.saveMedia(take(), 'ref');
    expect(store.getState().items).toEqual([]);
    const id = await library.saveMedia(take(), 'song');
    expect(store.getState().items).toMatchObject([{ id, kind: 'song' }]);
    await library.removeMedia(id);
    expect(store.getState().items).toEqual([]);
  });

  it('closing the share sheet is a no, not a download', async () => {
    const link = vi.fn();
    vi.stubGlobal('document', { createElement: link });
    const phone = (share: () => Promise<void>) => vi.stubGlobal('navigator', { userAgent: 'iPhone', canShare: () => true, share });
    phone(() => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' })));
    expect(await library.saveToDevice(take(), 'x.mp4')).toBe('cancelled');
    expect(link).not.toHaveBeenCalled();
    phone(() => Promise.resolve());
    expect(await library.saveToDevice(take(), 'x.mp4')).toBe('shared');
  });

  it('names what it is about', () => {
    const at = new Date(2026, 11, 25, 18, 4, 9).getTime();
    expect(unsavedLine([{ id: 'a', kind: 'take', at }])).toBe('This take is only in this tab');
    expect(unsavedLine([{ id: 'a', kind: 'take', at }, { id: 'b', kind: 'song', at }])).toBe('2 files are only in this tab');
    expect(originalName({ id: 'a', kind: 'take', at }, 'video/webm;codecs=vp9')).toBe('showtime-take-180409.webm');
    expect(originalName({ id: 'a', kind: 'export', at }, 'video/mp4')).toBe('showtime-video-180409.mp4');
  });
});

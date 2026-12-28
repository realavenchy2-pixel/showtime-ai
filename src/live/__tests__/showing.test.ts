import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject } from '@/engine/actions';
import { DEMO_TRACKS, songFromDemo } from '@/engine/samples';
import { useApp } from '@/engine/store';

import { StudioError } from '../client';
import { useServer } from '../session';
import { clipOf, showDirector, useClip } from '../showing';

// Showing the director a video, against a pretend studio: what gets sent, what lands on the project, and what
// they're told when it can't be watched.

const rig = vi.hoisted(() => ({
  connected: true,
  asked: [] as Record<string, unknown>[],
  answer: (async () => ({ title: 'Night Drive', plays: true, saw: ['One take'], hits: 'Nobody cuts away.', picks: [{ label: 'One take', why: 'Your hallway.' }] })) as (n: number) => Promise<unknown>,
  look: undefined as { wide: boolean } | undefined,
  /** What went up, and what stops it. */
  up: [] as { name: string; type: string; size: number }[],
  noUp: undefined as Error | undefined,
  /** What the project said about it while it was only just open. */
  early: undefined as unknown,
}));
vi.mock('../session', async () => {
  const { create } = await import('zustand');
  return { studioFor: () => (rig.connected ? { url: 'x' } : undefined), useServer: create(() => ({ status: 'on' })) };
});
vi.mock('../client', async (original) => ({
  ...(await original<typeof import('../client')>()),
  watchVideo: async (_: unknown, input: Record<string, unknown>) => (rig.asked.push(input), rig.answer(rig.asked.length)),
  clipUpload: async (_: unknown, { filename, contentType }: { filename: string; contentType: string }) => {
    if (rig.noUp) throw rig.noUp;
    rig.up.push({ name: filename, type: contentType, size: 0 });
    return { uploadUrl: 'https://up', fileUrl: 'https://v3.fal.media/files/clip' };
  },
  putFile: async (_: unknown, __: string, blob: Blob) => void (rig.up.at(-1)!.size = blob.size),
}));
vi.mock('@/media/frames', () => ({
  lookOver: async (_: unknown, onOpen?: (wide: boolean) => void) => {
    if (rig.look) onOpen?.(rig.look.wide);
    rig.early = shown();
    return rig.look;
  },
}));

const OUT = rig.answer;
let id: string;
const shown = () => useApp.getState().projects[id].shown;
const CLIP = { clip: { blob: new Blob(['x']), uri: 'blob:one' } };

beforeEach(() => {
  const p = createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai' });
  id = p.id;
  useApp.setState({ projects: { [id]: p }, order: [id] });
  Object.assign(rig, { connected: true, asked: [], up: [], noUp: undefined, answer: OUT, early: undefined, look: { frames: ['a', 'b', 'c', 'd'], seconds: 31, wide: false, thumb: 'small' } });
  useClip.setState({ id: undefined, uri: undefined });
  useServer.setState({ caps: { director: { watches: true, links: true, moving: false } } } as never);
});
/** A studio that watches a clip as the video it is. */
const moving = () => useServer.setState({ caps: { director: { watches: true, links: true, moving: true } } } as never);

describe('showing the director a video', () => {
  it('sends a link as its one plain address, with a picture of it to look at meanwhile', async () => {
    const going = showDirector(id, { link: 'yo look https://youtu.be/dQw4w9WgXcQ?si=x' });
    expect(shown()).toMatchObject({ from: 'link', watching: true, wide: true, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' });
    expect(await going).toBe(true);
    expect(rig.asked).toHaveLength(1);
    expect(rig.asked[0]).toMatchObject({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(rig.asked[0]).not.toHaveProperty('images');
    expect(shown()).toMatchObject({ title: 'Night Drive', hits: 'Nobody cuts away.', watching: undefined });
    await showDirector(id, { link: 'https://www.youtube.com/shorts/dQw4w9WgXcQ' });
    expect(shown()!.wide).toBe(false);
  });

  it('sends moments of a clip, and keeps the clip itself on this page to play', async () => {
    expect(await showDirector(id, CLIP)).toBe(true);
    expect(rig.asked[0]).toMatchObject({ images: ['a', 'b', 'c', 'd'], seconds: 31 });
    expect(rig.asked[0]).not.toHaveProperty('url');
    expect(shown()).toMatchObject({ from: 'clip', wide: false, thumb: 'small' });
    // Which way up it is comes first, so it never plays in the wrong shape.
    expect(rig.early).toMatchObject({ wide: false, watching: true });
    expect(rig.early).not.toHaveProperty('thumb', 'small');
    expect(clipOf(shown()!.id, useClip.getState())).toBe('blob:one');
    // Another one takes its place, and the last one is let go of.
    const old = shown()!.id;
    await showDirector(id, { link: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(clipOf(shown()!.id, useClip.getState())).toBeUndefined();
    expect(clipOf(old, useClip.getState())).toBeUndefined();
  });

  it('puts a clip up whole where it can be watched moving, with its sound', async () => {
    moving();
    const mov = { clip: { blob: new Blob(['a real clip'], { type: 'video/quicktime' }), uri: 'blob:two' } };
    expect(await showDirector(id, mov)).toBe(true);
    expect(rig.up).toEqual([{ name: 'clip.mov', type: 'video/quicktime', size: 11 }]);
    expect(rig.asked).toHaveLength(1);
    expect(rig.asked[0]).toMatchObject({ clipUrl: 'https://v3.fal.media/files/clip', mime: 'video/quicktime', seconds: 31 });
    expect(rig.asked[0]).not.toHaveProperty('images');
    expect(rig.asked[0]).not.toHaveProperty('filmed');
    // Off another screen, the watcher knows to look past the glare.
    const film = new Blob(['filmed'], { type: 'video/webm;codecs=vp9,opus' });
    expect(await showDirector(id, { frames: ['a', 'b', 'c', 'd'], said: 'the light', film, seconds: 12.4 })).toBe(true);
    expect(rig.up[1]).toEqual({ name: 'clip.webm', type: 'video/webm', size: 6 });
    expect(rig.asked[1]).toMatchObject({ clipUrl: 'https://v3.fal.media/files/clip', mime: 'video/webm', filmed: true, said: 'the light', seconds: 12.4 });
  });

  it("sends the stills when the clip can't go up or can't be watched, and stops when that wouldn't help", async () => {
    moving();
    rig.noUp = new Error('offline');
    expect(await showDirector(id, CLIP)).toBe(true);
    expect(rig.asked).toEqual([expect.objectContaining({ images: ['a', 'b', 'c', 'd'], seconds: 31 })]);
    rig.noUp = undefined;
    rig.asked = [];
    rig.answer = (n) => (n === 1 ? Promise.reject(new StudioError('That clip could not be opened.', 502)) : OUT(n));
    expect(await showDirector(id, CLIP)).toBe(true);
    expect(rig.asked.map((x) => Object.keys(x).filter((k) => k === 'clipUrl' || k === 'images'))).toEqual([['clipUrl'], ['images']]);
    // Out of time with the director: asking again another way costs them the same.
    rig.asked = [];
    rig.answer = async () => {
      throw new StudioError('You two are out of time for today.', 402);
    };
    expect(await showDirector(id, CLIP)).toBe(false);
    expect(rig.asked).toHaveLength(1);
    expect(shown()!.error).toMatch(/out of time/);
    // Too big to go up in the time it takes to care.
    rig.asked = [];
    rig.up = [];
    rig.answer = OUT;
    const big = { clip: { blob: Object.defineProperty(new Blob(['x'], { type: 'video/mp4' }), 'size', { value: 200 * 1024 * 1024 }), uri: 'blob:big' } };
    expect(await showDirector(id, big)).toBe(true);
    expect(rig.up).toEqual([]);
    expect(rig.asked[0]).toHaveProperty('images');
  });

  it('sends what the camera caught with what they said, unless it was only a second of it', async () => {
    expect(await showDirector(id, { frames: ['a', 'b', 'c', 'd'], said: 'the light' })).toBe(true);
    expect(rig.asked[0]).toMatchObject({ images: ['a', 'b', 'c', 'd'], said: 'the light' });
    expect(await showDirector(id, { frames: ['a', 'b'] })).toBe(false);
    expect(rig.asked).toHaveLength(1);
    expect(shown()!.error).toMatch(/only caught a second/);
  });

  it("says why it couldn't be watched in words that name nobody, and never the studio's own trouble", async () => {
    rig.answer = async () => {
      throw new StudioError("That one's private or gone, so I can't watch it.", 404, 'CANT_WATCH');
    };
    expect(await showDirector(id, { link: 'https://youtu.be/dQw4w9WgXcQ' })).toBe(false);
    expect(shown()).toMatchObject({ error: "That one's private or gone, so I can't watch it.", watching: undefined });
    rig.answer = async () => {
      throw new StudioError('Gemini answered 503', 502);
    };
    await showDirector(id, { link: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(shown()!.error).toMatch(/couldn't get that one to play/);
    rig.look = undefined;
    await showDirector(id, CLIP);
    expect(shown()!.error).toMatch(/couldn't get that one to play/);
  });

  it('only listens for the last one they put on', async () => {
    let first: (x: unknown) => void = () => {};
    rig.answer = (n) => (n === 1 ? new Promise((go) => (first = go)) : OUT(n));
    const one = showDirector(id, { link: 'https://youtu.be/dQw4w9WgXcQ' });
    await showDirector(id, { link: 'https://youtu.be/aaaaaaaaaaa' });
    first({ title: 'The first one', saw: ['x'], hits: 'x', picks: [{ label: 'x', why: '' }] });
    expect(await one).toBe(false);
    expect(shown()!.title).toBe('Night Drive');
  });

  it('needs somebody signed in, and a link it can open', async () => {
    rig.connected = false;
    expect(await showDirector(id, { link: 'https://youtu.be/dQw4w9WgXcQ' })).toBe('signIn');
    rig.connected = true;
    expect(await showDirector(id, { link: 'https://www.tiktok.com/@a/video/1' })).toBe(false);
    expect(shown()).toBeUndefined();
    expect(rig.asked).toHaveLength(0);
  });
});

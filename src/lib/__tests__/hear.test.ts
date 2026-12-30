import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createProject, videoRange } from '@/engine/actions';
import { animeWords, heroDrawn, setAnimeSetup, setAnimeWords, startAnime } from '@/engine/anime';
import { songFromImport } from '@/engine/samples';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { knownOver } from '@/engine/words';

/** Every part that was sent to be listened to, and how to answer. */
const heard: { from: number; to: number; answer: (lines: unknown[]) => void; fail: () => void }[] = [];
let cut: { from: number; to: number }[] = [];

vi.mock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));
vi.mock('@/live/client', () => ({
  sameOriginServer: () => 'https://x.app/api',
  hearWords: (_: unknown, _wav: unknown, ask: { from: number; to: number }) => new Promise((answer, reject) => void heard.push({ ...ask, answer: (lines) => answer({ lines }), fail: () => reject(new Error('no')) })),
}));
vi.mock('@/live/session', () => ({ readSong: () => {}, useServer: { getState: () => ({ status: 'off' }) } }));
vi.mock('@/media/audio', () => ({ cutPart: async (_: unknown, from: number, to: number) => (cut.push({ from, to }), new Uint8Array(4)) }));

const { hearPart } = await import('../hear');

const now = (id: string) => useApp.getState().projects[id];
const settled = () => new Promise((r) => setTimeout(r, 0));

/** A game of a song nobody's listened to yet, on this phone. */
function game(): Project {
  const song = songFromImport({ title: 'Mine', durationSec: 180, audioId: 'a1', bpm: 120, downbeatSec: 0, sections: [{ id: 'all', kind: 'verse', label: 'Verse', start: 0, end: 180 }] }, true);
  const p = startAnime(createProject({ song, formats: ['9:16'], path: 'vision', approveEachStep: false }), { style: 'game', from: 60, seconds: 15 });
  useApp.setState({ projects: { [p.id]: p }, order: [p.id], preview: false });
  return p;
}

beforeEach(() => {
  heard.length = 0;
  cut = [];
});

describe('the words of a game or an anime', () => {
  it('come from its own part, with some of the song around it, and every shot gets the ones over it', async () => {
    const { id } = game();
    const over = videoRange(now(id));
    hearPart(id);
    expect(now(id).partRead).toBe('reading');
    await settled();
    // Asked again while it's listening, it's the same one.
    hearPart(id);
    expect(heard).toHaveLength(1);
    expect(cut[0].from).toBeLessThan(over.start);
    expect(heard[0]).toMatchObject({ from: over.start - cut[0].from, to: over.end - cut[0].from });
    heard[0].answer([{ text: 'I might cop a Harley', start: 0.5, end: 2 }, { text: 'picture me gnarly', start: 13, end: 14.5 }]);
    await settled();
    expect(now(id).partRead).toBeUndefined();
    expect(animeWords(now(id))).toBe('I might cop a Harley\npicture me gnarly');
    expect(now(id).anime!.shots[0].line).toMatch(/^I might cop/);
    expect(now(id).anime!.shots.at(-1)!.line).toMatch(/gnarly$/);
    expect(knownOver(now(id).song!, over)).toBe(true);
    // Known now: nobody has to listen again.
    hearPart(id);
    expect(heard).toHaveLength(1);
  });

  it('go after the part when it was moved, and never over what the artist typed', async () => {
    const { id } = game();
    const { apply } = useApp.getState();
    hearPart(id);
    await settled();
    apply(id, (p) => setAnimeSetup(p, { from: 100 }));
    const moved = videoRange(now(id));
    expect(moved.start).toBeGreaterThan(90);
    // They were quicker than the listening.
    apply(id, (p) => setAnimeWords(p, 'my own words\nright here'));
    heard[0].answer([{ text: 'the old part', start: 1, end: 3 }]);
    await settled();
    expect(animeWords(now(id))).toBe('my own words\nright here');
    expect(heard).toHaveLength(1);
    // Moved again with nothing typed there: it gets a listen of its own.
    apply(id, (p) => setAnimeSetup(p, { from: 20 }));
    hearPart(id);
    await settled();
    expect(heard).toHaveLength(2);
  });

  it('stop being asked for once something has been drawn from them', async () => {
    const { id } = game();
    const { apply } = useApp.getState();
    apply(id, (p) => heroDrawn(p, { mediaId: 'h' }));
    hearPart(id);
    await settled();
    expect(heard).toHaveLength(0);
    expect(now(id).partRead).toBeUndefined();
  });

  it('that never came can be asked for again', async () => {
    const { id } = game();
    hearPart(id);
    await settled();
    heard[0].fail();
    await settled();
    expect(now(id).partRead).toBe('failed');
    hearPart(id);
    expect(now(id).partRead).toBe('reading');
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('@nuancelabs/js-sdk', () => ({ createNuanceConversation: () => ({}) }));
vi.mock('../session', async () => {
  const { create } = await import('zustand');
  return { useServer: create(() => ({ caps: undefined })), sameOriginServer: () => undefined };
});
const { notePieces, notesFor, whyNot, wontHelp } = await import('../liveDirector.web');

describe('the live one in the lineup', () => {
  it('is only there when the server says so, is the same one every time, and gives way when they go', async () => {
    const { useServer } = await import('../session');
    const { director, isLiveOne, pickDirector, useCast } = await import('../cast');
    useCast.setState({ cast: [{ id: 'p1', name: 'Dre' }] as never });
    pickDirector('live-nova');
    expect(director()?.name).toBe('Dre');
    useServer.setState({ caps: { ok: true, switch: null, broll: [], liveDirector: { id: 'live-nova', name: 'Nova' } } as never });
    expect(director()).toMatchObject({ id: 'live-nova', name: 'Nova' });
    expect(director()).toBe(director());
    expect(isLiveOne('live-nova')).toBe(true);
    expect(isLiveOne('p1')).toBe(false);
    useServer.setState({ caps: undefined });
    expect(director()?.name).toBe('Dre');
  });
});

describe('keeping the live director told', () => {
  it('sends only what changed, a note for each part of it', () => {
    const a = { title: 'I Need', plan: { has: {} }, song: { words: ['x'] } };
    expect(notesFor(undefined, a)).toEqual(['App note. project.title: I Need\nproject.plan: {"has":{}}\nproject.song: {"words":["x"]}']);
    expect(notesFor(undefined, { a: 'x'.repeat(1500), b: 'y'.repeat(1500) })).toHaveLength(2);
    expect(notesFor(a, { ...a, switch: { model: 'z' } })).toEqual([]);
    expect(notesFor(a, { ...a })).toEqual([]);
    expect(notesFor(a, { ...a, plan: { has: { part: '0:10' } } })).toEqual(['App note. project.plan: {"has":{"part":"0:10"}}']);
    expect(notesFor(a, { title: 'I Need', plan: a.plan })).toEqual(['App note. project.song is gone now.']);
    expect(notesFor(a, undefined)).toEqual(['App note. There is no project up right now.']);
  });
  it("doesn't report a render's every percent", () => {
    expect(notesFor({ job: { label: 'Cutting', percent: 10 } }, { job: { label: 'Cutting', percent: 12 } })).toEqual([]);
  });
  it('breaks up what one note cannot hold, and loses none of it', () => {
    const long = 'a bar of the song '.repeat(300);
    const pieces = notePieces('project.song', long);
    expect(pieces.length).toBe(3);
    expect(pieces.every((x) => x.length < 2000)).toBe(true);
    expect(pieces.map((x) => x.replace(/^App note\. project\.song, part \d of 3: /, '')).join('')).toBe(long);
  });
});

describe("a call that never started", () => {
  it('keeps the reason they gave', () => {
    const err = Object.assign(new Error('Your balance is spent'), { name: 'ApiError', status: 429, code: 'credits_spent' });
    expect(whyNot({ type: 'session-ended', reason: 'refused', message: err.message, error: err })).toBe('refused / 429 / credits_spent / ApiError / Your balance is spent');
    expect(whyNot(Object.assign(new Error('no mic'), { name: 'MediaAccessError' }))).toBe('MediaAccessError / no mic');
    expect(whyNot(undefined)).toBe('');
  });
  it('is only tried again when that could help', () => {
    expect(wontHelp('refused / 429 / credits_spent')).toBe(true);
    expect(wontHelp('refused / 403 / legal_required')).toBe(true);
    expect(wontHelp('refused / 503 / unavailable')).toBe(false);
    expect(wontHelp('refused / 401 / not_authenticated')).toBe(false);
  });
});

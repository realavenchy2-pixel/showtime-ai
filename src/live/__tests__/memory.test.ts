import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create, type StoreApi } from 'zustand';

import type { Memory } from '@/engine/memory';
import { useApp } from '@/engine/store';

// The director's memory on this device and on their account: what's kept, what's sent, and what signing in and out does to it.

const rig = vi.hoisted(() => ({ sent: [] as Memory[], session: 's' as string | undefined, shelf: new Map<string, string>() }));
vi.stubGlobal('localStorage', { getItem: (k: string) => rig.shelf.get(k) ?? null, setItem: (k: string, v: string) => void rig.shelf.set(k, v), removeItem: (k: string) => void rig.shelf.delete(k) });
interface Account {
  status: string;
  user?: { name?: string; memory?: Memory };
}
vi.mock('../account', () => ({ useAccount: create<Account>(() => ({ status: 'out' })) }));
vi.mock('../client', () => ({ sameOriginServer: () => 'https://x', savedSession: () => rig.session, putMemory: async (_: unknown, m: Memory) => void rig.sent.push(m) }));

const { useAccount } = (await import('../account')) as unknown as { useAccount: StoreApi<Account> };
const { catchUp, forgetEverything, forgetOne, keepInMind, knownNow } = await import('../memory');

const theirs: Memory = { name: 'Avery', namedAt: 5, videos: [{ id: 'old', title: 'Big Keefing', kind: 'hook', at: Date.now() - 86_400_000, saved: true, fix: 'Chin up a little' }], notes: [] };

beforeEach(() => {
  vi.useFakeTimers({ now: Date.now() });
  useAccount.setState({ status: 'in', user: {} }, true);
  useAccount.setState({ status: 'out' }, true);
  forgetEverything();
  vi.advanceTimersByTime(1000);
  rig.sent = [];
  useApp.setState({ projects: {}, order: [] });
});

describe("the director's memory of somebody", () => {
  it('is on this device before they ever sign in, and goes to their account when they do', () => {
    keepInMind({ note: 'Shoots in his basement' });
    vi.advanceTimersByTime(2000);
    expect(knownNow()).toEqual({ videos: [], notes: ['Shoots in his basement'] });
    expect(rig.shelf.get('showtime:memory')).toContain('basement');
    expect(rig.sent).toEqual([]);
    useAccount.setState({ status: 'in', user: { name: 'Ave' } }, true);
    vi.advanceTimersByTime(2000);
    expect(rig.sent.at(-1)!.notes.map((n) => n.text)).toEqual(['Shoots in his basement']);
    // What Google calls them, until they say what they go by.
    expect(knownNow()!.name).toBe('Ave');
    keepInMind({ name: 'Avery Osby' });
    expect(knownNow()!.name).toBe('Avery Osby');
  });

  it('comes from their account on a phone that has never seen them', () => {
    vi.setSystemTime(Date.now() + 5000);
    useAccount.setState({ status: 'in', user: { memory: theirs } }, true);
    // Everything was forgotten here a moment ago, on purpose: nothing from before that comes back.
    expect(knownNow()).toBeUndefined();
    const newer = { ...theirs, namedAt: Date.now(), videos: [{ ...theirs.videos[0], at: Date.now() }] };
    useAccount.setState({ status: 'in', user: { memory: newer } }, true);
    expect(knownNow()).toMatchObject({ name: 'Avery', videos: [{ title: 'Big Keefing', kind: 'hook', when: 'earlier today', fix: 'Chin up a little' }] });
  });

  it("doesn't send back what it was just given", () => {
    vi.setSystemTime(Date.now() + 5000);
    const memory = { ...theirs, namedAt: Date.now(), videos: [], clearedAt: undefined };
    useAccount.setState({ status: 'in', user: { memory } }, true);
    vi.advanceTimersByTime(2000);
    const both = rig.sent.at(-1)!;
    rig.sent = [];
    useAccount.setState({ status: 'in', user: { memory: both } }, true);
    catchUp();
    vi.advanceTimersByTime(2000);
    expect(rig.sent).toEqual([]);
  });

  it('leaves with them when they sign out, and forgets when it is told to', () => {
    vi.setSystemTime(Date.now() + 5000);
    useAccount.setState({ status: 'in', user: {} }, true);
    keepInMind({ name: 'Avery', note: 'Hates smiling on camera' });
    keepInMind({ note: 'Drives a red box Chevy' });
    forgetOne('hates smiling on camera');
    expect(knownNow()!.notes).toEqual(['Drives a red box Chevy']);
    useAccount.setState({ status: 'out' }, true);
    expect(knownNow()).toBeUndefined();
    expect(rig.shelf.get('showtime:memory')).not.toContain('Chevy');
  });
});

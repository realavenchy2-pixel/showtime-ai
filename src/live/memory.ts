import { create } from 'zustand';

import { forget, forgetAll, known, mergeMemory, NOTHING, remember, shownMemory, withVideos, type Known, type Memory } from '@/engine/memory';
import { useApp } from '@/engine/store';

import { useAccount } from './account';
import { putMemory, sameOriginServer, savedSession } from './client';

// Where the director's memory of somebody is kept: on this device, and on their account when they're signed in, so it's
// the same director on their laptop. The videos on this device are always in it, whether anybody wrote them down or not.

const KEY = 'showtime:memory';

/** Only something that's shaped like one. */
const asMemory = (raw: unknown): Memory => {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Partial<Memory>;
  return mergeMemory({ ...NOTHING, ...m, videos: Array.isArray(m.videos) ? m.videos : [], notes: Array.isArray(m.notes) ? m.notes : [] }, NOTHING);
};

function saved(): Memory {
  try {
    return asMemory(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return NOTHING;
  }
}

const useKept = create<{ memory: Memory }>(() => ({ memory: saved() }));

function keep(memory: Memory): void {
  useKept.setState({ memory });
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Remembered for this visit, and on their account.
  }
}

const mine = () => {
  const { projects, order } = useApp.getState();
  return order.map((id) => projects[id]).filter(Boolean);
};
const all = (): Memory => withVideos(useKept.getState().memory, mine());

/** On to the account, when there is one. It's a nice thing to have, so nobody hears about it when it doesn't get there. */
let sending: ReturnType<typeof setTimeout> | undefined;
function send(): void {
  clearTimeout(sending);
  sending = setTimeout(() => {
    const [url, session] = [sameOriginServer(), savedSession()];
    if (url && session && useAccount.getState().status === 'in') void putMemory({ url, session }, useKept.getState().memory).catch(() => undefined);
  }, 800);
}

/** Who the director's talking to. `projectId`: the video they're on, which isn't news to either of them. */
export const knownNow = (projectId?: string): Known | undefined => known(all(), { now: Date.now(), except: projectId, name: useAccount.getState().user?.name });

/** What they go by, when the director knows. */
export function useTheirName(): string | undefined {
  const own = useKept((s) => s.memory.name);
  const account = useAccount((a) => a.user?.name);
  return own ?? account;
}

/** They've made something with the director before. */
export const useMetBefore = (): boolean => {
  const kept = useKept((s) => s.memory);
  const projects = useApp((s) => s.projects);
  return shownMemory(withVideos(kept, Object.values(projects))).videos.length > 0;
};

/** Everything it remembers, to look at. */
export function useMemory(): Pick<Memory, 'name' | 'videos' | 'notes'> {
  const kept = useKept((s) => s.memory);
  const projects = useApp((s) => s.projects);
  return shownMemory(withVideos(kept, Object.values(projects)));
}

/** They said something worth knowing next time. */
export function keepInMind(said: { name?: string; note?: string }): void {
  keep(remember(all(), said, Date.now()));
  send();
}

/** A video got finished, or a call ended: what's on this device goes in, so their account has it too. */
export function catchUp(): void {
  const now = all();
  if (JSON.stringify(now) === JSON.stringify(useKept.getState().memory)) return;
  keep(now);
  send();
}

export function forgetOne(id: string): void {
  keep(forget(all(), id, Date.now()));
  send();
}

export function forgetEverything(): void {
  keep(forgetAll(Date.now()));
  send();
}

useAccount.subscribe((s, was) => {
  // Signed in: their account's half and this device's, put together on both sides.
  if (s.status === 'in' && s.user && s.user !== was.user) {
    const theirs = asMemory(s.user.memory);
    const both = mergeMemory(all(), theirs);
    keep(both);
    if (JSON.stringify(both) !== JSON.stringify(theirs)) send();
  } else if (was.status === 'in' && s.status === 'out') {
    // Signed out: what they told the director goes with their account. The videos on this device are still here, so those are still known.
    clearTimeout(sending);
    keep(NOTHING);
  }
});

import { create } from 'zustand';

import { getCast, sameOriginServer, type CastMember } from './client';
import { useServer } from './session';

// The director the artist works with: the lineup, and who they picked. The lineup is public, so
// their faces are on every screen before anyone signs in; talking to them needs an account.

interface CastState {
  cast: CastMember[];
  /** When the lineup was read: its picture links stop working after about an hour. */
  at: number;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  pickedId?: string;
}

const KEY = 'showtime:director';
const STALE_MS = 40 * 60 * 1000;

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function savedPick(): string | undefined {
  try {
    const raw = storage()?.getItem(KEY);
    return raw ? (JSON.parse(raw) as { castId?: string }).castId : undefined;
  } catch {
    return undefined;
  }
}

export const useCast = create<CastState>(() => ({ cast: [], at: 0, state: 'idle', pickedId: savedPick() }));

let loading: Promise<CastMember[]> | undefined;

/** Reads the lineup, or hands back the one that's still fresh. Never throws: no lineup is an empty one. */
export function loadCast(): Promise<CastMember[]> {
  const now = useCast.getState();
  if (now.state === 'ready' && Date.now() - now.at < STALE_MS) return Promise.resolve(now.cast);
  const url = useServer.getState().config?.url ?? sameOriginServer();
  if (!url) return Promise.resolve([]);
  loading ??= getCast({ url })
    .then(({ cast }) => {
      useCast.setState({ cast, at: Date.now(), state: 'ready' });
      return cast;
    })
    .catch(() => {
      // The faces already on screen stay; a failed refresh takes nothing away.
      useCast.setState((s) => ({ state: s.cast.length ? 'ready' : 'failed' }));
      return useCast.getState().cast;
    })
    .finally(() => {
      loading = undefined;
    });
  if (now.state !== 'ready') useCast.setState({ state: 'loading' });
  return loading;
}

export function pickDirector(id: string): void {
  useCast.setState({ pickedId: id });
  try {
    storage()?.setItem(KEY, JSON.stringify({ castId: id }));
  } catch {
    // Kept for this visit only.
  }
}

function current(s: CastState): CastMember | undefined {
  return s.cast.find((c) => c.id === s.pickedId) ?? s.cast[0];
}

/** The artist's director: the one they picked, or the first in the lineup until they do. */
export function useDirector(): CastMember | undefined {
  return useCast(current);
}

export function director(): CastMember | undefined {
  return current(useCast.getState());
}

/** They've picked one themselves, so a call goes straight to them instead of the lineup. */
export function hasPicked(): boolean {
  const s = useCast.getState();
  return !!s.pickedId && s.cast.some((c) => c.id === s.pickedId);
}

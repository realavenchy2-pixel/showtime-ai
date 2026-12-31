import { useEffect } from 'react';
import { create } from 'zustand';

import { getCast, getDirectorOptions, sameOriginServer, type CastMember, type DirectorOptions, type DirectorRef, type OwnDirector } from './client';
import { asMember, OWN_ID, readOwn } from './ownDirector';
import { useServer } from './session';

// The director the artist works with: the lineup, the one they made themselves, and who they picked.
// The lineup is public, so their faces are on every screen before anyone signs in; talking to them
// needs an account. The pick and their own director stay on this device.

interface CastState {
  /** Everyone they can pick: their own director first, then the studio's lineup. */
  cast: CastMember[];
  /** The studio's lineup as the server sent it. */
  lineup: CastMember[];
  /** When the lineup was read: its picture links stop working after about an hour. */
  at: number;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  pickedId?: string;
  /** The director they made. */
  own?: OwnDirector;
  /** The faces, voices and attitudes to make one from. */
  options?: DirectorOptions;
  optionsAt: number;
  optionsState: 'idle' | 'loading' | 'ready' | 'failed';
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

function saved(): { castId?: string; own?: OwnDirector } {
  try {
    const raw = storage()?.getItem(KEY);
    const x = raw ? (JSON.parse(raw) as { castId?: string; own?: unknown }) : {};
    return { castId: typeof x.castId === 'string' ? x.castId : undefined, own: readOwn(x.own) };
  } catch {
    return {};
  }
}

function keep(): void {
  const { pickedId, own } = useCast.getState();
  try {
    storage()?.setItem(KEY, JSON.stringify({ castId: pickedId, own }));
  } catch {
    // Kept for this visit only.
  }
}

/** Their own director joins the lineup, at the front. */
const everyone = (s: Pick<CastState, 'lineup' | 'own' | 'options'>): CastMember[] => (s.own ? [asMember(s.own, s.options), ...s.lineup] : s.lineup);

export const useCast = create<CastState>(() => {
  const { castId, own } = saved();
  const start = { lineup: [], own, options: undefined };
  return { ...start, cast: everyone(start), at: 0, state: 'idle', pickedId: castId, optionsAt: 0, optionsState: 'idle' };
});

const serverUrl = () => useServer.getState().config?.url ?? sameOriginServer();

let loading: Promise<CastMember[]> | undefined;

/** Reads the lineup, or hands back the one that's still fresh. Never throws: no lineup is an empty one. */
export function loadCast(): Promise<CastMember[]> {
  const now = useCast.getState();
  // Their own director's face comes with the parts it's made of.
  if (now.own) void loadOptions();
  if (now.state === 'ready' && Date.now() - now.at < STALE_MS) return Promise.resolve(now.cast);
  const url = serverUrl();
  if (!url) return Promise.resolve([]);
  loading ??= getCast({ url })
    .then(({ cast }) => {
      useCast.setState((s) => ({ lineup: cast, cast: everyone({ ...s, lineup: cast }), at: Date.now(), state: 'ready' }));
      return useCast.getState().cast;
    })
    .catch(() => {
      // The faces already on screen stay; a failed refresh takes nothing away.
      useCast.setState((s) => ({ state: s.lineup.length ? 'ready' : 'failed' }));
      return useCast.getState().cast;
    })
    .finally(() => {
      loading = undefined;
    });
  if (now.state !== 'ready') useCast.setState({ state: 'loading' });
  return loading;
}

let loadingOptions: Promise<void> | undefined;

/** Reads what a director can be made of. Never throws: `optionsState` says when it didn't come. */
export function loadOptions(): Promise<void> {
  const now = useCast.getState();
  if (now.optionsState === 'ready' && Date.now() - now.optionsAt < STALE_MS) return Promise.resolve();
  const url = serverUrl();
  if (!url) {
    useCast.setState({ optionsState: 'failed' });
    return Promise.resolve();
  }
  loadingOptions ??= getDirectorOptions({ url })
    .then((options) => {
      if (!options.faces?.length || !options.voices?.length || !options.styles?.length) throw new Error('Nothing to build from');
      useCast.setState((s) => ({ options, cast: everyone({ ...s, options }), optionsAt: Date.now(), optionsState: 'ready' }));
    })
    .catch(() => useCast.setState((s) => ({ optionsState: s.options ? 'ready' : 'failed' })))
    .finally(() => {
      loadingOptions = undefined;
    });
  if (now.optionsState !== 'ready') useCast.setState({ optionsState: 'loading' });
  return loadingOptions;
}

export function pickDirector(id: string): void {
  useCast.setState({ pickedId: id });
  keep();
}

/** Keeps the director they made, and puts them on every screen from here on. */
export function saveOwnDirector(own: OwnDirector): void {
  useCast.setState((s) => ({ own, cast: everyone({ ...s, own }), pickedId: OWN_ID }));
  keep();
}

/** The one who listens and talks at the same time: there only for whoever the server tells about them. */
function liveOne(): CastMember | undefined {
  const it = useServer.getState().caps?.liveDirector;
  // The same one every time it's asked for: a new one each time and the screen never stops drawing.
  if (it && liveMember?.id !== it.id) liveMember = { id: it.id, name: it.name, style: 'The live one', line: 'Talks and listens at the same time. Cut her off whenever.' };
  return it && liveMember;
}
let liveMember: CastMember | undefined;

/** The first time there's a live one, that's who picks up. After that it's whoever they choose. */
const MET = 'showtime:met-live';
function meetLive(id: string): void {
  try {
    if (!storage() || storage()!.getItem(MET)) return;
    storage()!.setItem(MET, '1');
  } catch {
    return;
  }
  pickDirector(id);
}

/** Is this the director who listens and talks at once. */
export const isLiveOne = (id: string | undefined): boolean => !!id && id === useServer.getState().caps?.liveDirector?.id;

/** Everyone there is to pick from. */
export function useLineup(): CastMember[] {
  const cast = useCast((s) => s.cast);
  const live = useServer((s) => s.caps?.liveDirector?.id);
  const one = live ? liveOne() : undefined;
  return one ? [one, ...cast] : cast;
}

function current(s: CastState): CastMember | undefined {
  const one = s.pickedId ? liveOne() : undefined;
  return (one?.id === s.pickedId ? one : undefined) ?? s.cast.find((c) => c.id === s.pickedId) ?? s.cast[0];
}

/** The artist's director: the one they picked, or the first in the lineup until they do. */
export function useDirector(): CastMember | undefined {
  // Who there is depends on who's signed in too.
  const id = useServer((s) => s.caps?.liveDirector?.id);
  useEffect(() => {
    if (id) meetLive(id);
  }, [id]);
  return useCast(current);
}

export function director(): CastMember | undefined {
  return current(useCast.getState());
}

/** Who's talking, for the server: a director from the lineup, or the one the artist made with everything about them. */
export function directorRef(id: string | undefined = director()?.id): DirectorRef {
  const { own } = useCast.getState();
  return id === OWN_ID && own ? { castId: id, own } : { castId: id };
}

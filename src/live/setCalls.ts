// What the director can call, by name: show me that video, lock the plan, that spot works, the phone's
// good, roll, next. The call (call.web.ts) hears it; the screen over the whole app (DirectorStage) does it, since
// rolling means opening the recorder.

/** Mirrors SET_CALLS in server/src/claude.mjs. A server test keeps them in step. */
export const SET_CALLS = ['show_video', 'lock_plan', 'spot_good', 'phone_good', 'roll', 'next'] as const;

export type SetCall = (typeof SET_CALLS)[number];

/** Where the director can take them when they say so. Mirrors PLACES in server/src/claude.mjs; a server test keeps them in step. */
export const PLACES = ['video', 'plan', 'board', 'shoot', 'broll', 'fix', 'edit', 'save', 'game', 'anime', 'history', 'new'] as const;
export type Place = (typeof PLACES)[number];

/**
 * What each kind of turn can call. Rolling, moving on, locking the plan and opening something take the artist saying so; when
 * they turn the camera around to show something, the director can say yes to what it sees. Everything else
 * (a hello, a nudge, news from the app) is only talk. The server's toolsFor() has the same rule.
 */
export function mayCall(kind: string, call: SetCall): boolean {
  return kind === 'chat' || (kind === 'look' && (call === 'spot_good' || call === 'phone_good'));
}

type Handler = (call: SetCall, projectId: string) => void;

let handler: Handler | undefined;

/** Who does it. Returns how to stop. */
export function onSetCall(fn: Handler): () => void {
  handler = fn;
  return () => {
    if (handler === fn) handler = undefined;
  };
}

export function runSetCall(call: SetCall, projectId: string): void {
  handler?.(call, projectId);
}

let guide: ((place: Place, projectId?: string) => void) | undefined;
export function onGoTo(fn: (place: Place, projectId?: string) => void): () => void {
  guide = fn;
  return () => {
    if (guide === fn) guide = undefined;
  };
}
export const runGoTo = (place: Place, projectId?: string): void => guide?.(place, projectId);

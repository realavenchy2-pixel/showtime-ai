// What the director can call on set, by name: lock the plan, that spot works, the phone's good, roll,
// next. The call (call.web.ts) hears it; the screen over the whole app (DirectorStage) does it, since
// rolling means opening the recorder.

/** Mirrors SET_CALLS in server/src/claude.mjs. A server test keeps them in step. */
export const SET_CALLS = ['lock_plan', 'spot_good', 'phone_good', 'roll', 'next'] as const;

export type SetCall = (typeof SET_CALLS)[number];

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

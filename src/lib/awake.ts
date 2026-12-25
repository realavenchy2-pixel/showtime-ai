import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';

/**
 * Keeps the screen on while something runs that a locked phone would stop: a take, a call, an export.
 * Returns how to let it go. A browser that can't do it just carries on.
 */
export function stayAwake(tag: string): () => void {
  let wanted = true;
  let held = Promise.resolve(false);
  const hold = () => {
    held = held
      .then(async () => {
        if (!wanted || !(await isAvailableAsync())) return false;
        await activateKeepAwakeAsync(tag);
        return true;
      })
      .catch(() => false);
  };
  hold();
  // The browser lets go whenever the page is out of sight, so it's asked again when it's back.
  const page = typeof document === 'undefined' ? undefined : document;
  const back = () => {
    if (page?.visibilityState === 'visible') hold();
  };
  page?.addEventListener?.('visibilitychange', back);
  return () => {
    wanted = false;
    page?.removeEventListener?.('visibilitychange', back);
    void held.then((on) => (on ? deactivateKeepAwake(tag) : undefined)).catch(() => undefined);
  };
}

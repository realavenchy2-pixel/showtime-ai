// Hearing a director's voice before the call is on the web app for now, with the call itself. Same
// exports as sample.web.ts so screens import one module.

/** This device can play a voice sample. */
export const canHear = false;

export function toggleSample(_url: string): void {}

export function stopSample(): void {}

/** The sample playing right now. */
export function useSample(): string | undefined {
  return undefined;
}

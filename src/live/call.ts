// The face-to-face director call on the phone app: not there yet (the avatar streams over WebRTC,
// which needs a development build with a native WebRTC module). The director answers in the chat,
// and the web app has the live face. Same exports as call.web.ts so screens import one module.

export { useCall } from './callState';

export function callSupported(): boolean {
  return false;
}

export async function startCall(_projectId: string, _castId?: string): Promise<void> {}

export function endCall(): void {}

export function setMuted(_muted: boolean): void {}

/** The recorder is opening: the call steps aside. */
export function pauseCall(): void {}

/** The recorder closed: the call comes back if it was on. */
export function resumeCall(): void {}

export function startScouting(): void {}

/** Ends the walkaround's listening and hands back what the artist said. */
export function stopScouting(): string {
  return '';
}

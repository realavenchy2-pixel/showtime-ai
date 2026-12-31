import type { CallEnd } from './callState';

// The face-to-face director call on the phone app: not there yet (the face streams over WebRTC,
// which needs a development build with a native WebRTC module). The director answers in the chat,
// and the web app has the live face. Same exports as call.web.ts so screens import one module.

export { ring, useCall } from './callState';

export interface CallOptions {
  projectId?: string;
  castId?: string;
  view?: 'full' | 'mini';
  camera?: boolean;
  facing?: 'user' | 'environment';
  resume?: boolean;
  muted?: boolean;
  loud?: boolean;
  typing?: boolean;
}

export function callSupported(): boolean {
  return false;
}

export async function startCall(_input: CallOptions = {}): Promise<void> {}

export function endCall(_end?: CallEnd): void {}

export function dismissCall(): void {}

export function setView(_view: 'full' | 'mini'): void {}

export function setMuted(_muted: boolean): void {}

export function hushMic(_on: boolean): void {}

export function holdToTalk(_down: boolean): void {}

export async function setCamera(_on: boolean): Promise<void> {}

export async function flipCamera(): Promise<void> {}

export async function faceMe(): Promise<void> {}

export async function filmThem(): Promise<void> {}

export function setBig(_big: 'director' | 'me'): void {}

export function setTyping(_typing: boolean): void {}

export function hearThem(): void {}

export function typeInstead(): void {}

export function stillTyping(): void {}

/** What they typed instead of saying it. */
export function say(_text: string): void {}

export async function clipThat(): Promise<number> {
  return 0;
}

/** The recorder is opening: the call steps aside. */
export function pauseCall(): void {}

/** The recorder closed: the call comes back if it was on. */
export function resumeCall(): void {}

/** What's next isn't a talk: a call on hold doesn't come back. */
export function letCallGo(): void {}

/** A call will start by itself after this tap. */
export function readyCall(): void {}

export function startScouting(): void {}

/** Ends the walkaround's listening and hands back what the artist said. */
export function stopScouting(): string {
  return '';
}

export function moveCallTo(_projectId: string): void {}

/** The way to show the director a video opens on top of the call, or closes. */
export function setShowing(_on: boolean): void {}

/** The video they showed goes on the big part of the call, or back off it. */
export function setTogether(_on: boolean): void {}

/** They're off picking a file: the call waits for them longer than it would for somebody who left. */
export function onErrand(_on: boolean): void {}

/** They point the camera at a video, and the director watches it. */
export async function startFilming(): Promise<void> {}

export function stopFilming(_keep = true): void {}

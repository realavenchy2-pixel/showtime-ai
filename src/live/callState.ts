import { create } from 'zustand';

// The face-to-face director call: where it stands, for every screen. The call itself lives in
// call.web.ts (the web app); the phone app has no live face yet (call.ts).

export type CallStatus = 'off' | 'connecting' | 'live' | 'paused' | 'error';

export interface CallState {
  status: CallStatus;
  /** The video the call is about. */
  projectId?: string;
  castId?: string;
  /** The director's name, as picked. */
  name?: string;
  /** The director is talking. */
  talking: boolean;
  /** The artist is talking. */
  hearing: boolean;
  /** The artist's mic is off. */
  muted: boolean;
  /** The walkaround is running: what the artist says is kept for it instead of answered. */
  scouting: boolean;
  error?: string;
  /** The director's face, for any video element on screen. Web only. */
  video?: MediaStream;
}

export const useCall = create<CallState>(() => ({ status: 'off', talking: false, hearing: false, muted: false, scouting: false }));

// ---------- The director the artist picked ----------

const KEY = 'showtime:director';

export interface DirectorPick {
  castId: string;
  name: string;
  image?: string;
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** The director this device picked last, if any. */
export function savedDirector(): DirectorPick | undefined {
  try {
    const raw = storage()?.getItem(KEY);
    const pick = raw ? (JSON.parse(raw) as DirectorPick) : undefined;
    return pick?.castId ? pick : undefined;
  } catch {
    return undefined;
  }
}

export function saveDirector(pick: DirectorPick | undefined): void {
  try {
    if (pick) storage()?.setItem(KEY, JSON.stringify({ castId: pick.castId, name: pick.name }));
    else storage()?.removeItem(KEY);
  } catch {
    // Kept for this visit only.
  }
}

/** The director's words, cleaned up to be said out loud. */
export function spoken(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>]+/g, '')
    .replace(/\s*[→⇒]\s*/g, ' to ')
    .replace(/\s&\s/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 700);
}

import { create } from 'zustand';

// The call with the director: where it stands, for every screen. The call itself lives in
// call.web.ts (the web app); the phone app has no live face yet (call.ts).

/**
 * `ringing`: the director is calling and the artist hasn't picked up. `ended`: they hung up, and the
 * wrap-up card is showing. `paused`: the recorder has the camera and mic.
 */
export type CallStatus = 'off' | 'ringing' | 'connecting' | 'live' | 'paused' | 'ended' | 'error';

/** Why a call ended, when it wasn't the artist hanging up. `time`: the day's share is used up. `limit`: only this call is, and they can call right back. */
export type CallEnd = 'hangup' | 'quiet' | 'time' | 'limit' | 'away' | 'dropped';

/** A moment of the call the artist kept: the last seconds, as a vertical video. In memory until they save it. */
export interface CallClip {
  id: string;
  at: number;
  /** Seconds of call this clip can go back. */
  seconds: number;
  /** A frame from it. */
  thumb?: string;
  /** Writes the last `seconds` as a video file. It opens on a whole picture, so it can run a little longer than asked. */
  render: (seconds: number) => Promise<{ blob: Blob; extension: 'mp4' | 'webm'; seconds: number }>;
}

export interface CallState {
  status: CallStatus;
  /** The whole screen, or a face floating over whatever the artist is doing. */
  view: 'full' | 'mini';
  /** The video the call is about. None before the first one. */
  projectId?: string;
  castId?: string;
  name?: string;
  /** The director is talking. */
  talking: boolean;
  /** The artist is talking. */
  hearing: boolean;
  /** The director heard them and hasn't answered yet. */
  thinking: boolean;
  /** The artist's mic is off, until they turn it on or hold the button to talk. */
  muted: boolean;
  /** It was turned off for them: the room kept cutting the director off. */
  loud: boolean;
  /** They're holding the button: the mic's on for as long as they do. */
  holding: boolean;
  /** What's being said right now, a few words at a time. */
  caption?: { from: 'user' | 'director'; text: string };
  /** The last thing the director said, all of it: it comes up in pieces while they talk, and this is what's left to read after. */
  lastLine?: string;
  /** The artist's own camera, for the corner of the call. */
  me?: MediaStream;
  /** The camera is on and the director can see. */
  camera: boolean;
  /** Which way the artist's camera points. */
  facing: 'user' | 'environment';
  /** Whose picture fills the screen: the director's, or what the artist's camera sees (showing a spot, checking the frame). */
  big: 'director' | 'me';
  /** They're typing instead of talking: the director answers out loud either way. */
  typing: boolean;
  /** No microphone, or it's not allowed: the call runs on typing. */
  noMic: boolean;
  /** The browser is asking if it can use the camera and mic, and nobody has answered it yet. */
  asking: boolean;
  /**
   * No call right before a hook, which is one take and doesn't need one: the recorder takes it from there, with the
   * director's line on it. Either there's no camera, and the recorder says how to turn it on, or nobody could get on,
   * and `why` says so.
   */
  toCamera?: { id: string; why?: string };
  /** The browser won't play the director's voice until the artist taps something. */
  tapForSound: boolean;
  /** A word about this call for whoever runs the studio: which voice it is, and why it isn't the other one. */
  aside?: string;
  /** The director's face. Web only. */
  video?: MediaStream;
  /** When the call went live, and when its time is up. */
  since?: number;
  until?: number;
  /** Seconds the last call ran. */
  ran?: number;
  /** How quick the director was on it, in words. Only whoever runs the studio sees it. */
  pace?: string;
  end?: CallEnd;
  /** This browser can save moments of the call. */
  canClip: boolean;
  clips: CallClip[];
  /** The walkaround is running: what the artist says is kept for it instead of answered. */
  scouting: boolean;
  /** The way to show the director a video is open on top of the call. */
  showing: boolean;
  /** The video they're showing is on the screen, with the director under it, watching too. */
  together: boolean;
  /** They're pointing the camera at a video, and the director's watching that. */
  filming: boolean;
  error?: string;
  /** What to do about the error, when it isn't trying again. */
  fix?: 'signin' | 'pay' | 'tomorrow';
}

export const IDLE: Omit<CallState, 'view' | 'clips'> = {
  status: 'off',
  projectId: undefined,
  castId: undefined,
  name: undefined,
  talking: false,
  hearing: false,
  thinking: false,
  muted: false,
  loud: false,
  holding: false,
  caption: undefined,
  lastLine: undefined,
  me: undefined,
  camera: false,
  facing: 'user',
  big: 'director',
  typing: false,
  noMic: false,
  asking: false,
  toCamera: undefined,
  tapForSound: false,
  aside: undefined,
  video: undefined,
  since: undefined,
  until: undefined,
  ran: undefined,
  pace: undefined,
  end: undefined,
  canClip: false,
  scouting: false,
  showing: false,
  together: false,
  filming: false,
  error: undefined,
  fix: undefined,
};

export const useCall = create<CallState>(() => ({ ...IDLE, view: 'full', clips: [] }));

/**
 * The director calls the artist: a tap to pick up. It's how a call starts when there was no tap to
 * start it from, such as coming back from signing in (browsers only play a voice after one).
 */
export function ring(projectId?: string): void {
  if (useCall.getState().status !== 'off') return;
  useCall.setState({ ...IDLE, status: 'ringing', view: 'full', projectId, clips: [] });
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

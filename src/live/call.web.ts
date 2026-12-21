import { AnamEvent, createClient, MessageRole, type AnamClient, type Message } from '@anam-ai/js-sdk';

import { callOpener } from '@/engine/director';
import { useApp } from '@/engine/store';
import { plainWords } from '@/engine/whitelabel';
import { primeElement } from '@/media/audio.web';

import { saveDirector, spoken, useCall } from './callState';
import { directorCallToken, sendToDirector } from './session';

// The director, face to face, on the web app. A live, lip-synced avatar streams over WebRTC; its
// own brain is off, so everything it says is the director's (Claude's) answer from the studio
// server. Its ears turn what the artist says into words, which go to the director like a typed
// message. Every line the director posts in the chat while the call is on is said out loud.

export { useCall } from './callState';

let client: AnamClient | undefined;
let audio: HTMLAudioElement | undefined;
let unsubscribe: (() => void) | undefined;
/** Director lines posted after this moment get said out loud. */
let speakSince = 0;
const spokenIds = new Set<string>();
const handled = new Set<string>();
let said: string[] = [];
/** What to come back to after the recorder closes. */
let resumeTo: { projectId: string; castId?: string } | undefined;
/** Bumped on every start and end, so a late event from an old session is ignored. */
let run = 0;

export function callSupported(): boolean {
  return typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/** The director's voice plays here, outside any screen, so it keeps talking while the artist moves around the app. */
function audioElement(): HTMLAudioElement {
  if (!audio) {
    audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', '');
    audio.style.display = 'none';
    document.body.appendChild(audio);
  }
  return audio;
}

function say(text: string): void {
  const words = spoken(plainWords(text));
  if (!words || !client || useCall.getState().status !== 'live') return;
  useCall.setState({ talking: true });
  void client.talk(words).catch(() => useCall.setState({ talking: false }));
}

/** Says every director line the chat got since the last one said, the newest two at most. */
function sayNewLines(projectId: string): void {
  const p = useApp.getState().projects[projectId];
  if (!p) return;
  const fresh = p.messages.filter((m) => m.from === 'director' && m.at > speakSince && !spokenIds.has(m.id));
  for (const m of fresh) spokenIds.add(m.id);
  const lines = fresh.slice(-2).map((m) => m.text);
  if (lines.length) say(lines.join(' '));
}

/** The artist finished saying something. */
function onHistory(projectId: string, messages: Message[]): void {
  const last = messages[messages.length - 1];
  if (!last || last.role !== MessageRole.USER || handled.has(last.id)) return;
  handled.add(last.id);
  const text = last.content.trim();
  if (!text) return;
  const state = useCall.getState();
  // During the walkaround, what they say describes the spots; it goes with the frames.
  if (state.scouting) {
    said.push(text);
    return;
  }
  if (state.status === 'live') sendToDirector(projectId, text, { voice: true });
}

/**
 * Starts talking to the director about one video. Call it from a tap: the director's voice needs
 * the browser's go-ahead to play, and the tap gives it.
 */
export async function startCall(projectId: string, castId?: string, opts: { quiet?: boolean } = {}): Promise<void> {
  if (!callSupported()) return;
  const el = audioElement();
  primeElement(el);
  endCall({ keepResume: true });
  const mine = ++run;
  useCall.setState({ status: 'connecting', projectId, castId, error: undefined, talking: false, hearing: false, muted: false, scouting: false, video: undefined });
  try {
    const token = await directorCallToken(projectId, castId);
    if (mine !== run) return;
    useCall.setState({ castId: token.castId, name: token.name });
    saveDirector({ castId: token.castId, name: token.name });
    const anam = createClient(token.sessionToken);
    client = anam;
    anam.addListener(AnamEvent.VIDEO_STREAM_STARTED, (stream) => mine === run && useCall.setState({ video: stream }));
    anam.addListener(AnamEvent.AUDIO_STREAM_STARTED, (stream) => {
      if (mine !== run) return;
      el.srcObject = stream;
      void el.play().catch(() => {});
    });
    anam.addListener(AnamEvent.SESSION_READY, () => {
      if (mine !== run) return;
      useCall.setState({ status: 'live' });
      const p = useApp.getState().projects[projectId];
      if (!opts.quiet && p) say(callOpener(p));
      // Lines posted while the call was getting ready (or paused for the recorder) get said now.
      sayNewLines(projectId);
    });
    anam.addListener(AnamEvent.MESSAGE_HISTORY_UPDATED, (messages) => mine === run && onHistory(projectId, messages));
    anam.addListener(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (event) => {
      if (mine !== run) return;
      if (event.role === MessageRole.PERSONA) useCall.setState({ talking: !event.endOfSpeech && !event.interrupted });
      else useCall.setState({ hearing: !event.endOfSpeech });
    });
    anam.addListener(AnamEvent.TALK_STREAM_INTERRUPTED, () => mine === run && useCall.setState({ talking: false }));
    anam.addListener(AnamEvent.USER_SPEECH_STARTED, () => mine === run && useCall.setState({ hearing: true }));
    anam.addListener(AnamEvent.USER_SPEECH_ENDED, () => mine === run && useCall.setState({ hearing: false }));
    anam.addListener(AnamEvent.MIC_PERMISSION_DENIED, () => {
      if (mine !== run) return;
      useCall.setState({ status: 'error', error: 'Allow the microphone for this site so your director can hear you.' });
      endCall({ keepState: true });
    });
    anam.addListener(AnamEvent.CONNECTION_CLOSED, (reason) => {
      if (mine !== run) return;
      const normal = String(reason).endsWith('NORMAL');
      client = undefined;
      useCall.setState(normal ? { status: 'off', video: undefined, talking: false, hearing: false } : { status: 'error', error: 'The call dropped. Tap to call your director back.', video: undefined, talking: false, hearing: false });
      unsubscribe?.();
      unsubscribe = undefined;
    });
    // Every new director line in the chat gets said, from now on.
    if (!opts.quiet) speakSince = Date.now();
    unsubscribe?.();
    unsubscribe = useApp.subscribe(() => {
      if (useCall.getState().status === 'live' && useCall.getState().projectId === projectId) sayNewLines(projectId);
    });
    await anam.stream();
  } catch (err) {
    if (mine !== run) return;
    client = undefined;
    const message = err instanceof Error ? plainWords(err.message) : '';
    useCall.setState({ status: 'error', error: message && !/anam|session/i.test(message) ? message : 'Your director could not get on the call. Try again in a minute.' });
  }
}

/** Hangs up. */
export function endCall(opts: { keepState?: boolean; keepResume?: boolean } = {}): void {
  run += 1;
  const old = client;
  client = undefined;
  if (old) void old.stopStreaming().catch(() => {});
  unsubscribe?.();
  unsubscribe = undefined;
  if (audio) audio.srcObject = null;
  handled.clear();
  if (!opts.keepResume) resumeTo = undefined;
  if (!opts.keepState) useCall.setState({ status: 'off', video: undefined, talking: false, hearing: false, scouting: false });
}

export function setMuted(muted: boolean): void {
  if (!client) return;
  if (muted) client.muteInputAudio();
  else client.unmuteInputAudio();
  useCall.setState({ muted });
}

/**
 * The recorder is opening: it needs the mic to itself, and the song plays, so the call steps aside.
 * Whatever the director says meanwhile (a take check) is said when it comes back.
 */
export function pauseCall(): void {
  const s = useCall.getState();
  if (s.status !== 'live' && s.status !== 'connecting') return;
  resumeTo = s.projectId ? { projectId: s.projectId, castId: s.castId } : undefined;
  endCall({ keepState: true, keepResume: true });
  useCall.setState({ status: 'paused', video: undefined, talking: false, hearing: false });
}

/** The recorder closed: the director comes back on, without saying hi again. */
export function resumeCall(): void {
  const back = resumeTo;
  resumeTo = undefined;
  if (!back || useCall.getState().status !== 'paused') return;
  void startCall(back.projectId, back.castId, { quiet: true });
}

/** The walkaround starts: what the artist says is kept to go with the frames. */
export function startScouting(): void {
  said = [];
  useCall.setState({ scouting: true });
}

/** The walkaround ends: hands back what the artist said while showing their spots. */
export function stopScouting(): string {
  const words = said.join(' ').trim();
  said = [];
  useCall.setState({ scouting: false });
  return words;
}

import { AnamEvent, createClient, MessageRole, type AnamClient, type Message as Heard } from '@anam-ai/js-sdk';

import { applyCallTurn, replyLocally } from '@/engine/agent';
import { addUserMessage } from '@/engine/actions';
import { callOpener } from '@/engine/director';
import { droppedCalls, keepRollCall } from '@/engine/behind';
import { friendFilms } from '@/engine/crew';
import { onSet, quietLimits, verdictStands } from '@/engine/onSet';
import { planReady, writePlan } from '@/engine/planTalk';
import { useApp } from '@/engine/store';
import { boardIsNext } from '@/engine/storyboard';
import { onToSomethingElse } from '@/engine/shown';
import { recentChat } from '@/engine/summary';
import type { Project } from '@/engine/types';
import { plainWords } from '@/engine/whitelabel';
import { cameraAllowed, sayWhy } from '@/lib/allowCamera';
import { firstName } from '@/lib/names';
import { audioContext, primeElement } from '@/media/audio.web';
import { CallTape } from '@/media/callTape.web';
import { frameOf } from '@/media/frames';
import { removeMedia, saveMedia } from '@/media/library';
import { offstage } from '@/media/offstage.web';
import { readyTakePlayer } from '@/media/takeAudio.web';

import { CaptionClock, stripCues } from './captions';
import { catchUp, keepInMind, knownNow } from './memory';
import { IDLE, spoken, useCall, type CallEnd, type CallState } from './callState';
import { director, directorRef, pickDirector } from './cast';
import { anotherFace, directorLive, endDirectorCall, openVoice, StudioError, type DirectorCallToken, type DirectorRef, type LiveTurnInput, type ServerConfig } from './client';
import { LiveDirector, whyNot, wontHelp } from './liveDirector.web';
import { projectForDirector } from './prices';
import { directorTone, openCall, useServer } from './session';
import { mayCall, type Place, runGoTo, runSetCall, type SetCall } from './setCalls';
import { showDirector } from './showing';

// The director, face to face, on the web app. A live, lip-synced face streams over WebRTC; its own
// brain is off, so every word it says is the director's (Claude's), streamed from the studio server
// and handed to the face as it's thought up. The app keeps the artist's mic and camera itself: the
// mic goes to the face's ears, and a still from the camera goes along with each turn, so the director
// can talk about what it sees.
//
// Who talks when:
// - The artist always wins. When they start talking the face stops, the rest of that answer is
//   dropped, and what they say next gets answered.
// - Things that happen in the app (a take check, a plan locked) wait for a quiet moment, then the
//   director says them in its own words.
// - When nobody talks, the director gives one nudge, then says goodbye: face time is billed. Hands
//   busy on set, or typing, they get longer (quietLimits).
// - The director can call things on set (setCalls.ts): the plan gets locked, the spot approved, the
//   camera rolled, when the artist said so. Rolling waits for the end of their line, since the recorder
//   takes the mic, and any voice or noise before it calls it off: "wait" always beats "roll it".
// - A room that keeps cutting the director off closes the mic after the second time. From there the artist
//   holds a button to talk, so nothing else can. Unmuting opens it back up.
// - Someone who can't talk types, and gets the same director answering out loud, with captions.
// - They can show the director a video (showing.ts): it plays on the call with the director under it, watching
//   too, who says a word while it plays, and then what they saw in it.

export { ring, useCall } from './callState';

type Kind = LiveTurnInput['kind'];
type Stream = ReturnType<AnamClient['createTalkMessageStream']>;

interface Turn {
  from: 'user' | 'director';
  text: string;
  cut?: boolean;
}

interface Line {
  kind: Kind;
  /** What the artist said (chat), or what happened (event). */
  said: string;
  abort: AbortController;
  stream?: Stream;
  /** Everything handed to the face, cues and all. */
  text: string;
  /** The words didn't get through on the stream; they're said in one go at the end instead. */
  lost?: boolean;
  /** When every word was handed over: from here the voice is catching up. */
  done?: number;
  /** The voice was heard on this line. */
  voiced?: boolean;
  voicedAt?: number;
  /** The face says it finished this line. */
  over?: boolean;
}

/** The page can be in the background this long before the call hangs up. */
const AWAY_MS = 20_000;
/** Off picking a file or copying a link, which on a phone is another app: they get longer. */
const ERRAND_MS = 150_000;
/** Goodbye starts this long before the time runs out. */
const WRAP_SEC = 25;
/** Cut off by a noise: the director picks its line back up after this long. */
const PICK_UP_MS = 2600;
/** Cut off this many times in a row with nobody saying anything: it's the room, not a cough. */
const LOUD_ROOM = 2;
/** The mic stays open this long after they let go of the button, so the last word makes it. */
const LET_GO_MS = 350;
/** Loud enough to be a voice. */
const VOICE_LEVEL = 0.012;
const HANG_MS = 450;
/** Everything's in place and the face still isn't here: past this, it isn't coming. */
const GET_ON_MS = 25_000;
/** How much of the call before a roll is kept with the video, and how recent the director's last word has to be. */
const ROLL_CALL_SEC = 6;
const JUST_SAID_MS = 15_000;
/** Where the talk left off is remembered this long after a call. */
const MEMORY_MS = 45 * 60 * 1000;
/** With the camera pointed at a video: a moment this often, two frames apart enough to see a move, and half a minute is plenty. */
const MOMENT_MS = 1700;
const MOMENT_GAP_MS = 330;
const MOST_MOMENTS = 18;
/** As many of them as get looked at as stills, spread over all of it. */
const STILL_MOMENTS = 8;

let run = 0;
let client: AnamClient | undefined;
/** The director who listens and talks at once, when that's who's on. Then there's no `client` and no line to hand over. */
let live: LiveDirector | undefined;
/** What the artist said that the live director hasn't answered yet, for the chat. */
let toLive: string[] = [];
/** What they said since their brain was last asked for something. */
let unasked: string[] = [];
/** Something was just said to the live director to talk about: nothing else till they've had a chance to. */
let liveBusy = 0;
/** What they gave as the reason, when a call ended from their side. */
let endWhy: string | undefined;
let token: DirectorCallToken | undefined;
let cfg: ServerConfig | undefined;
let off: (() => void)[] = [];
let ready: Promise<void> = Promise.resolve();
let markReady: () => void = () => {};

let mic: MediaStreamTrack | undefined;
let voice: HTMLAudioElement | undefined;
let face: HTMLVideoElement | undefined;
let lens: HTMLVideoElement | undefined;
let tape: CallTape | undefined;
interface Meter {
  node: AnalyserNode;
  source: MediaStreamAudioSourceNode;
  data: Float32Array<ArrayBuffer>;
}
/** The director's voice as it comes in. */
let meter: Meter | undefined;
/** The artist's own mic, to know they're talking before the line says so. */
let ear: Meter | undefined;

let log: Turn[] = [];
let logFor: string | undefined;
let logAt = 0;
/** Who's on the line, as they were when the call started: changing them is for the next one. */
let who: DirectorRef = {};
/** Who the last call was with: somebody new doesn't pick up a talk they weren't in. */
let logWith: string | undefined;
let line: Line | undefined;
/** What the artist said that hasn't been answered yet. */
let waiting: string[] = [];
/** What happened in the app, for the next quiet moment. */
let news: { text: string; takeId?: string }[] = [];
const clock = new CaptionClock();
let heardCaption: { text: string; until: number } | undefined;
const handled = new Set<string>();

let lastLoud = 0;
let lastWords = 0;
let hearingSince = 0;
/** The director was cut off, and nothing was said yet: it may have been a noise. */
let cutAt = 0;
/** How many of those in a row turned out to be nothing. */
let cuts = 0;
let quietSince = 0;
let nudged = false;
let leaving: CallEnd | undefined;
let hiddenAt = 0;
let errand = false;
let lastTick = 0;

/** Director lines posted in the chat after this moment are news. */
let newsSince = 0;
const told = new Set<string>();
/** What to do once the director finishes this line: roll the camera (`roll`), or turn it around. */
let after: { roll?: boolean; go: () => void } | undefined;
/** The roll was called off by a sound, and nobody has said anything since. */
let rollOff = false;
/** The scene the friend's camera was put on the whole screen for. */
let framedFor: string | undefined;
/** The plan was locked already, so a lock from here on is this call's: the storyboard gets walked through. */
let planned = false;
let showBoard = false;
/** They've said something about the song already, or it was heard before the call: finishing it is only news once. */
let knowsSong = false;
let justHeard = false;
/** The last video they showed, and whether what came of it was talked about already. */
let onScreen: { id?: string; over: boolean } = { over: true };
/** It just started playing: worth a word. It's been watched: worth more than one. */
let justShowing = false;
let justWatched = false;
/** Frames off the camera while they point it at a video. */
let reel: string[] = [];
let filming: ReturnType<typeof setInterval> | undefined;
/** The same thing, moving and with its sound. */
let film: Film | undefined;

/** What to come back to after the recorder closes. */
let resumeTo: Omit<CallOptions, 'resume'> | undefined;
/** Goes ahead without the camera and mic, when the browser's question sits there unanswered. */
let withoutInputs: (() => void) | undefined;
let walkaround: string[] = [];
let cameraBefore = false;

export function callSupported(): boolean {
  return typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

const project = () => {
  const id = useCall.getState().projectId;
  return id ? useApp.getState().projects[id] : undefined;
};

// ---------- Elements that live outside any screen ----------

/** Plays as soon as there's something on it. */
function onAir<T extends HTMLMediaElement>(el: T): T {
  el.autoplay = true;
  return offstage(el);
}

/** The director's voice plays here, so it keeps talking while the artist moves around the app. */
const voiceElement = () => (voice ??= onAir(document.createElement('audio')));

function picture(which: 'face' | 'lens'): HTMLVideoElement {
  const make = () => {
    const el = onAir(document.createElement('video'));
    el.muted = true;
    return el;
  };
  return which === 'face' ? (face ??= make()) : (lens ??= make());
}

/** Plays their voice. A browser can hold it back until there's a tap, so then the screen asks for one. */
export function hearThem(): void {
  if (!voice?.srcObject) return;
  void audioContext().resume?.().catch(() => {});
  void voice.play().then(
    () => useCall.setState({ tapForSound: false }),
    (err: unknown) => {
      if ((err as Error)?.name === 'NotAllowedError') useCall.setState({ tapForSound: true });
    },
  );
}

function show(el: HTMLVideoElement, stream: MediaStream | null): void {
  el.srcObject = stream;
  if (stream) void el.play().catch(() => {});
}

// ---------- The artist's mic and camera ----------

const VOICE_IN: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const lensFor = (facing: 'user' | 'environment'): MediaTrackConstraints => ({ facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } });

/**
 * The mic and the camera, or whichever of them there is. No camera: they can still talk. No mic, or not
 * allowed: they can still type, and the director still sees them.
 */
async function openInputs(camera: boolean, facing: 'user' | 'environment'): Promise<{ audio?: MediaStreamTrack; video?: MediaStreamTrack }> {
  const ask = (audio: boolean, video: boolean) => navigator.mediaDevices.getUserMedia({ audio: audio && VOICE_IN, video: video && lensFor(facing) }).catch(() => undefined);
  const stream = (await ask(true, camera)) ?? (camera ? ((await ask(true, false)) ?? (await ask(false, true))) : undefined);
  return { audio: stream?.getAudioTracks()[0], video: stream?.getVideoTracks()[0] };
}

/** The same, with the artist told what the browser is waiting for, and a way to go on without it. */
async function askForInputs(camera: boolean, facing: 'user' | 'environment', mine: number): Promise<{ audio?: MediaStreamTrack; video?: MediaStreamTrack }> {
  // Why, before the browser's own question covers the screen.
  await sayWhy(() => mine === run && useCall.setState({ asking: true }));
  if (mine !== run) return {};
  const slow = setTimeout(() => mine === run && useCall.setState({ asking: true }), 1800);
  const opened = openInputs(camera, facing);
  let skipped = false;
  const skip = new Promise<{ audio?: undefined; video?: undefined }>((resolve) => {
    withoutInputs = () => {
      skipped = true;
      resolve({});
    };
  });
  // Allowed after they went ahead without it: nothing here is listening, so nothing stays on.
  void opened.then((x) => {
    if (!skipped) return;
    x.audio?.stop();
    x.video?.stop();
  });
  const got = await Promise.race([opened, skip]);
  clearTimeout(slow);
  if (mine === run) {
    withoutInputs = undefined;
    useCall.setState({ asking: false });
  }
  return got;
}

/** They'd rather type than let the browser use the mic, or can't find the question it's asking. */
export function typeInstead(): void {
  withoutInputs?.();
}

/** Nothing, as sound: the line needs a microphone even when nobody's talking into one. */
const silence = (): MediaStreamTrack => audioContext().createMediaStreamDestination().stream.getAudioTracks()[0];

function setLens(track: MediaStreamTrack | undefined): void {
  const was = useCall.getState().me;
  const me = track ? new MediaStream([track]) : undefined;
  show(picture('lens'), me ?? null);
  useCall.setState({ me, camera: !!me });
  was?.getTracks().forEach((t) => t !== track && t.stop());
  live?.see(track);
  // Unplugged, or another app took it.
  if (track) track.onended = () => useCall.getState().me === me && setLens(undefined);
}

export async function setCamera(on: boolean): Promise<void> {
  const s = useCall.getState();
  touched();
  if (!on) return setLens(undefined);
  if (s.camera) return;
  const mine = run;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: lensFor(s.facing) });
    if (mine !== run) return stream.getTracks().forEach((t) => t.stop());
    setLens(stream.getVideoTracks()[0]);
  } catch {
    useCall.setState({ camera: false });
  }
}

/**
 * Front to back: show the director the room, and it says what it sees. Phones open one camera at a
 * time, so the old one closes first.
 */
export async function flipCamera(): Promise<void> {
  const facing = useCall.getState().facing === 'user' ? 'environment' : 'user';
  setLens(undefined);
  // Showing them a spot, the artist needs to see what they're showing.
  useCall.setState({ facing, big: facing === 'environment' ? 'me' : 'director' });
  await setCamera(true);
  if (facing !== 'environment') return;
  const mine = run;
  // A second to point it at something.
  await new Promise((r) => setTimeout(r, 1600));
  const s = useCall.getState();
  if (mine === run && s.status === 'live' && s.camera && s.facing === facing && !line && !s.hearing && !s.scouting) void speak('look');
}

/**
 * The spot's agreed on, so the phone gets set down facing them: the front camera, big enough to see
 * yourself in from your mark. Someone filming with the back camera turns it around again with a tap.
 */
export async function faceMe(): Promise<void> {
  touched();
  const turned = useCall.getState().facing !== 'user';
  useCall.setState({ facing: 'user', big: 'me' });
  if (!turned) return;
  setLens(undefined);
  await setCamera(true);
}

/**
 * A friend has the phone: the back camera, with what they're framing on the whole screen, so they can
 * line up the shot while the director talks to them.
 */
export async function filmThem(): Promise<void> {
  const s = useCall.getState();
  if (s.status !== 'live') return;
  if (s.facing === 'environment' && s.camera) return setBig('me');
  if (s.facing === 'environment') useCall.setState({ facing: 'user' });
  await flipCamera();
}

export function setBig(big: 'director' | 'me'): void {
  touched();
  useCall.setState({ big });
}

/** What the director sees when it answers: one still from the artist's camera. */
function still(): string | undefined {
  const el = lens;
  if (!useCall.getState().camera || !el?.videoWidth) return undefined;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = Math.round((640 * el.videoHeight) / el.videoWidth);
    // Tall phone video keeps its shape within the same budget.
    if (canvas.height > 900) {
      canvas.width = Math.round((640 * 900) / canvas.height);
      canvas.height = 900;
    }
    canvas.getContext('2d')?.drawImage(el, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.6);
    return url.length > 200 ? url : undefined;
  } catch {
    return undefined;
  }
}

// ---------- Talking ----------

function remember(turn: Turn): void {
  if (!turn.text.trim()) return;
  log.push(turn);
  if (log.length > 60) log = log.slice(-60);
  logAt = Date.now();
  if (turn.from === 'director') useCall.setState({ lastLine: turn.text });
}

/**
 * Drops the line being thought up or said, and stops the voice unless it stopped already. What was
 * said out loud stays in the talk, marked as cut off.
 */
function drop(stopped = false): void {
  if (live && useCall.getState().talking) live.stop();
  const old = line;
  line = undefined;
  if (!old) return;
  old.abort.abort();
  const talking = useCall.getState().talking || (!!old.stream && !old.voiced);
  if (old.stream && (stopped || talking || !old.done)) {
    const said: Turn = { from: 'director', text: clock.said(), cut: true };
    // A line that was all handed over is in the talk whole: now it's only what they heard of it.
    if (old.done && log[log.length - 1]?.from === 'director') log[log.length - 1] = said;
    else {
      remember(said);
      if (old.kind === 'chat') settle(old, said.text, []);
    }
    if (!stopped) client?.interruptPersona();
  }
  clock.clear();
  useCall.setState({ thinking: false });
}

/** The talk goes into the video's chat too, so it's there to read back and the changes it made happen. */
function settle(from: Line, reply: string, commands: Parameters<typeof applyCallTurn>[1]['commands']): void {
  const id = useCall.getState().projectId;
  if (!id) return;
  useApp.getState().apply(id, (p) => applyCallTurn(p, { said: from.kind === 'chat' ? from.said : undefined, reply, commands }));
}

/**
 * Somebody's talking, or something made a noise, right as the camera was about to roll. It doesn't roll on
 * that: what they say next decides, and if it was only a noise the director asks for it again.
 */
function holdTheRoll(): void {
  if (!after?.roll) return;
  after = undefined;
  rollOff = true;
  cutAt ||= Date.now();
}

/**
 * With a friend on the camera, setting up a shot means seeing what they see: each scene's spot and frame
 * open on their picture. Back from a take it's the director's face first, for the verdict.
 */
function frameUp(): void {
  if (useCall.getState().status !== 'live') return;
  const p = project();
  const now = p && onSet(p);
  const at = p && now && (now.step === 'spot' || now.step === 'phone') ? `${p.id}:${now.scene}` : undefined;
  if (at === framedFor) return;
  framedFor = at;
  if (at && friendFilms(p)) void filmThem();
}

/** Waits until the artist isn't in the middle of saying something. A hand on the button is worth more of a wait than a sound. */
async function theirTurnOver(mine: Line): Promise<void> {
  const from = Date.now();
  const talking = () => {
    const s = useCall.getState();
    return s.holding ? Date.now() - from < 30_000 : s.hearing && Date.now() - from < 5000;
  };
  while (line === mine && talking()) await new Promise((r) => setTimeout(r, 80));
}

/** The part they're picking is playing out loud: the director would hear it as them. */
let hushed = false;
export function hushMic(on: boolean): void {
  if (hushed === on) return;
  hushed = on;
  touched();
  openMic();
}

/** The mic is on unless they turned it off, and on while they hold the button either way. */
function openMic(): void {
  const s = useCall.getState();
  const on = (!s.muted && !hushed) || s.holding;
  if (mic) mic.enabled = on;
}

/** Asks the listening end to go by voices and let go of more of the room. Nothing changes if it can't. */
function hearLessRoom(): void {
  try {
    client?.sendDataMessage(JSON.stringify({ message_type: 'persona_config', data: { voiceDetectionOptions: { speechEnhancementLevel: 1 } } }));
  } catch {
    // Not on the line anymore.
  }
}

/**
 * A sound cut the director off and nobody said anything, so they pick the line back up. Once, that is:
 * the second time in a row it's the room, and with an open mic they'd be starting that line over all day.
 */
function pickBackUp(): void {
  // A noise doesn't throw the live one off, so there's nothing to pick up, unless the camera was about to roll.
  if (live) return rollOff ? sayLive('resume', '') : void (cutAt = 0);
  const { muted } = useCall.getState();
  if (!muted) cuts += 1;
  if (cuts < LOUD_ROOM) {
    if (cuts) hearLessRoom();
    void speak('resume', rollOff ? 'roll' : '');
    return;
  }
  cuts = 0;
  useCall.setState({ muted: true, loud: true, hearing: false });
  openMic();
  void speak('resume', 'loud');
}

async function hand(mine: Line, text: string): Promise<boolean> {
  await ready;
  if (line !== mine) return false;
  if (!mine.stream) {
    await theirTurnOver(mine);
    if (line !== mine || !client) return false;
    clock.clear();
    shut = false;
    mine.stream = client.createTalkMessageStream();
    if (mine.kind === 'chat') {
      remember({ from: 'user', text: mine.said });
      waiting = [];
    }
    useCall.setState({ thinking: false });
  }
  mine.text += text;
  clock.add(text);
  if (mine.stream.isActive() && !mine.lost) await mine.stream.streamMessageChunk(text, false).catch(() => (mine.lost = true));
  return line === mine;
}

/** Seconds until this call ends. Before they're on, it's all of it. */
function secondsLeft(): number | undefined {
  const { until } = useCall.getState();
  return until ? Math.max(1, Math.round((until - Date.now()) / 1000)) : token?.seconds;
}

/** One line from the director: thought up on the server, said as it comes. */
async function speak(kind: Kind, said = ''): Promise<void> {
  if (!cfg) return;
  if (live) return sayLive(kind, said);
  drop();
  cutAt = 0;
  rollOff = false;
  const mine: Line = { kind, said, abort: new AbortController(), text: '' };
  line = mine;
  const session = run;
  useCall.setState({ thinking: true });
  const p = project();
  let commands: Parameters<typeof applyCallTurn>[1]['commands'] = [];
  let set: SetCall | undefined;
  let go: Place | undefined;
  try {
    const pieces = directorLive(
      cfg,
      {
        project: p ? projectForDirector(p) : undefined,
        // What the two of them said before this call, then the call itself.
        history: [...(p ? recentChat({ ...p, messages: p.messages.filter((m) => !m.call) }, 6) : []), ...log],
        text: said || undefined,
        kind,
        tone: directorTone(),
        ...who,
        cues: token?.expressive,
        image: still(),
        known: knownNow(p?.id),
        left: secondsLeft(),
      },
      mine.abort.signal,
    );
    for await (const piece of pieces) {
      if (line !== mine) return;
      if ('text' in piece) {
        if (answering && kind === 'chat') answering.word ??= Date.now();
        if (!(await hand(mine, piece.text))) return;
      } else {
        commands = piece.commands;
        set = piece.set;
        go = piece.go;
        if (piece.remember) keepInMind(piece.remember);
        const { plan } = piece;
        // The plan fills in while the director's still talking.
        if (plan && p) {
          useApp.getState().apply(p.id, (x) => writePlan(x, plan));
          // They have what they wanted from the video and the talk's on to the rest of the plan: the director's face comes back.
          const after = useApp.getState().projects[p.id];
          if (useCall.getState().together && after && onToSomethingElse(after, plan)) useCall.setState({ together: false });
        }
      }
    }
    if (line !== mine) return;
    // They only changed something: the app's own note about it becomes the next thing to say.
    if (!mine.stream && kind === 'chat') {
      remember({ from: 'user', text: said });
      waiting = [];
    }
    if (mine.stream?.isActive()) await mine.stream.endMessage().catch(() => (mine.lost = true));
    if (line !== mine) return;
    mine.done = Date.now();
    if (mine.lost && mine.text) await client?.talk(mine.text).catch(() => {});
    const reply = stripCues(mine.text).trim();
    remember({ from: 'director', text: reply });
    useCall.setState({ thinking: false });
    if (!mine.stream) line = undefined;
    // What came of the talk goes in the chat. A nudge or a goodbye was only for the moment.
    const alone = !!p && !friendFilms(useApp.getState().projects[p.id]);
    if (kind === 'chat') settle(mine, reply, commands);
    else if ((reply && kind === 'open') || commands?.length) settle(mine, kind === 'open' ? reply : '', commands);
    if (set && p && mayCall(kind, set)) callIt(set, p.id);
    else if (go && kind === 'chat') runGoTo(go, p?.id);
    const here = p && useApp.getState().projects[p.id];
    const step = here && onSet(here)?.step;
    // A friend just took the phone: the picture turns to what they're filming.
    if (alone && friendFilms(here) && !after && (step === 'spot' || step === 'phone')) after = { go: () => void filmThem() };
  } catch (err) {
    if (line !== mine || session !== run) return;
    await stumble(mine, err);
  }
}

/**
 * Something the director called on set. It happens while they say it, except rolling: the recorder takes
 * the mic, so that waits for the end of the line.
 */
function callIt(set: SetCall, projectId: string): void {
  const sceneUp = () => {
    const p = useApp.getState().projects[projectId];
    return p && onSet(p)?.scene;
  };
  if (set === 'roll') {
    const scene = sceneUp();
    after = {
      roll: true,
      // Only the scene it was called for, on the video they're still talking about.
      go: () => useCall.getState().projectId === projectId && sceneUp() === scene && runSetCall('roll', projectId),
    };
    return;
  }
  runSetCall(set, projectId);
  // A friend keeps the phone on the artist; alone, it gets set down facing them.
  if (set === 'spot_good' && !friendFilms(useApp.getState().projects[projectId])) after = { go: () => void faceMe() };
}

/** The director's brain didn't answer. The call goes on with the built-in lines, or says why it can't. */
async function stumble(mine: Line, err: unknown): Promise<void> {
  const code = err instanceof StudioError ? err.code : undefined;
  if (code === 'SIGN_IN') return fail('Sign in to keep talking to your director.', 'signin');
  if (code === 'NO_BALANCE') return fail("That's all the time you have with your director for now. Your next video brings more.", 'pay');
  const p = project();
  const say = async (text: string) => {
    const words = spoken(plainWords(stripCues(text)));
    if (!(await hand(mine, words))) return;
    if (mine.stream?.isActive()) await mine.stream.endMessage().catch(() => {});
    mine.done = Date.now();
    remember({ from: 'director', text: words });
  };
  // Part of it was said already: leave it there, like a person losing their thread.
  if (mine.stream) {
    if (mine.stream.isActive()) await mine.stream.endMessage().catch(() => {});
    mine.done = Date.now();
    remember({ from: 'director', text: stripCues(mine.text).trim() });
    return;
  }
  if (mine.kind === 'event') return say(mine.said);
  if (mine.kind === 'chat' && p) {
    remember({ from: 'user', text: mine.said });
    waiting = [];
    line = undefined;
    useCall.setState({ thinking: false });
    // The built-in director answers in the chat, and that answer is news to say out loud.
    useApp.getState().apply(p.id, (x) => replyLocally(addUserMessage(x, mine.said, { call: true }), mine.said));
    return;
  }
  if (mine.kind === 'open' || mine.kind === 'again') return say(p ? callOpener(p) : "I'm here. What are we shooting? Play me the song.");
  if (mine.kind === 'chat') return say('Hold up, you cut out for a second. Say that one more time?');
  line = undefined;
  useCall.setState({ thinking: false });
}

/** The artist finished saying something. */
function heard(messages: Heard[]): void {
  const last = messages[messages.length - 1];
  if (!last || last.role !== MessageRole.USER || handled.has(last.id)) return;
  handled.add(last.id);
  const text = last.content.trim();
  // A cough or a breath comes through as punctuation.
  if (!/[\p{L}\p{N}]/u.test(text)) return;
  const now = Date.now();
  answering = quietAt && now - quietAt < 8000 ? { from: quietAt, heard: now } : undefined;
  took(text);
}

/** What they typed instead of saying it. It gets answered out loud, like anything they say. */
export function say(text: string): void {
  const words = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (words && useCall.getState().status === 'live') took(words);
}

/** They're in the middle of typing something: that's not a quiet spell. */
export function stillTyping(): void {
  touched();
  // They have something to say, so the camera waits for it.
  if (after?.roll) after = undefined;
}

export function setTyping(typing: boolean): void {
  touched();
  useCall.setState({ typing });
}

function took(text: string): void {
  touched();
  nudged = false;
  cutAt = 0;
  cuts = 0;
  leaving = undefined;
  // They had something to say first: nothing rolls until that's answered.
  after = undefined;
  rollOff = false;
  heardCaption = { text, until: Date.now() + 2600 };
  // During the walkaround, what they say describes the spots; it goes with the frames.
  if (useCall.getState().scouting) {
    walkaround.push(text);
    return;
  }
  // They kept going after the director started thinking: answer all of it, once.
  waiting.push(text);
  void speak('chat', waiting.join(' '));
}

/** Something to say when it's quiet: what happened in the app since the last line. */
function next(): void {
  if (live && Date.now() < liveBusy) return;
  const s = useCall.getState();
  if (s.status !== 'live' || line || s.talking || s.hearing || s.holding || s.scouting || leaving) return;
  if (showBoard) {
    showBoard = false;
    void speak('board');
    return;
  }
  if (justWatched) {
    justWatched = false;
    void speak('shown');
    return;
  }
  if (justShowing) {
    justShowing = false;
    void speak('showing');
    return;
  }
  if (justHeard) {
    justHeard = false;
    void speak('heard');
    return;
  }
  // What they thought of a take is only worth saying while that take is still the question.
  const p = project();
  const lines = news.splice(0).filter((x) => !x.takeId || (!!p && verdictStands(p, x.takeId))).map((x) => x.text).slice(-3);
  if (!lines.length) return;
  // The take's in but they haven't seen it yet: say so, and let the verdict be the next line.
  const watching = !!s.projectId && useServer.getState().watching === s.projectId;
  void speak('event', `${lines.join('\n')}${watching ? "\n(You're watching that take back right now. Your verdict is your next line, so don't judge it yet.)" : ''}`);
}

function collectNews(): void {
  const p = project();
  if (!p) return;
  const lockedNow = p.planApproved && !planned;
  planned = p.planApproved;
  // What they showed was for the plan. That's made now.
  if (lockedNow) useCall.setState({ together: false });
  if (lockedNow && boardIsNext(p)) {
    // What the app posted about the plan is what's on the board: it gets walked through, not read out.
    for (const m of p.messages) told.add(m.id);
    news = [];
    showBoard = true;
  }
  for (const m of p.messages) {
    if (m.from !== 'director' || m.call || m.at < newsSince || told.has(m.id)) continue;
    told.add(m.id);
    news.push({ text: m.text.slice(0, 500), takeId: m.takeId });
  }
  // They were listening to the song while the two of them talked, and it just ended.
  if (!knowsSong && p.songRead?.source === 'live') {
    knowsSong = true;
    justHeard = !p.planApproved;
  }
  followVideo(p.shown);
  if (news.length || showBoard || justHeard || justShowing || justWatched) next();
  frameUp();
}

/** They put a video on, it got watched, or it wouldn't open: it goes on the screen and the director hears about it. */
function followVideo(shown: Project['shown']): void {
  if (shown?.id !== onScreen.id) {
    onScreen = { id: shown?.id, over: !shown };
    justWatched = false;
    justShowing = !!shown?.watching;
    // Off the camera there's nothing to play back: they were both looking at it.
    useCall.setState({ together: !!shown?.watching && shown.from !== 'camera' });
  }
  if (!shown || onScreen.over || shown.watching) return;
  onScreen.over = true;
  justShowing = false;
  if (shown.saw) justWatched = true;
  else {
    useCall.setState({ together: false });
    if (shown.error) news.push({ text: shown.error });
  }
}

// ---------- The clock: voices, captions, quiet spells, time left ----------

function touched(): void {
  quietSince = Date.now();
}

function levelOf(m: Meter | undefined): number {
  if (!m) return 0;
  m.node.getFloatTimeDomainData(m.data);
  let sum = 0;
  for (const x of m.data) sum += x * x;
  return Math.sqrt(sum / m.data.length);
}

// ---------- Talking over the director ----------

/** Loud enough to be them talking into their phone, and not the room. */
const OVER_LEVEL = 0.03;
/** This much of it and the director's voice drops out, and this much and they stop for good and listen. */
const HUSH_MS = 100;
const CUT_IN_MS = 280;
/** The line says it hears them, and nothing comes of it: past this the voice is back. */
const HEARD_MS = 2500;
/** A gap this long and it wasn't somebody talking. */
const GAP_MS = 200;

/** When they started talking over the director, and the last moment they were loud. */
let over = 0;
let overAt = 0;
/** How loud the room is with the director talking in it, their own voice coming back through the mic included. */
let echo = 0;
/** Cut off: whatever's still on its way from the old line isn't heard. The next line opens it again. */
let shut = false;

/**
 * They're talking over the director. The line takes a moment to notice, and a person wouldn't: the voice drops out
 * right away, and when they keep going the director's done and listening. A knock or a cough is over before that, and
 * the line carries on. A room that keeps setting it off has to be louder every time.
 */
function cutIn(now: number, talking: boolean): void {
  const mine = levelOf(ear);
  if (!talking && mine > OVER_LEVEL * 0.6) quietAt = now;
  if (live) {
    // They stop on their own when they're talked over. A camera about to roll doesn't wait for that.
    if (talking || mine < OVER_LEVEL) over = 0;
    else if (now - (over ||= now) > 180) holdTheRoll();
    return;
  }
  if (!ear || !talking || !line?.stream) {
    over = 0;
  } else if (mine > Math.max(OVER_LEVEL * (1 + cuts), echo * 3, levelOf(meter) * 0.35)) {
    over ||= now;
    overAt = now;
  } else {
    echo += (mine - echo) * 0.08;
    if (over && now - overAt > GAP_MS) over = 0;
  }
  if (over && now - over >= CUT_IN_MS) {
    over = 0;
    quietAt = now;
    holdTheRoll();
    drop();
    shut = true;
    cutAt = now;
    touched();
    useCall.setState({ talking: false });
  }
  // The line heard them start up in the middle of this one: the same, until it says they stopped or it was nothing.
  const heardThem = talking && !!line?.voicedAt && useCall.getState().hearing && hearingSince > line.voicedAt && now - hearingSince < HEARD_MS;
  const hush = shut || (!!over && now - over >= HUSH_MS) || heardThem;
  if (voice && voice.muted !== hush) voice.muted = hush;
}

// ---------- How quick the director is, for whoever runs the studio ----------

/** The last moment they were heard talking, by this phone's own ear. */
let quietAt = 0;
/** Seconds from there to their words coming in, to the first words back, and to the voice. One for every answer. */
let pace: { heard: number; word: number; voice: number }[] = [];
/** How it went on the call that just ended. */
let lastPace: string | undefined;
let answering: { from: number; heard: number; word?: number } | undefined;
/** The same for the live one, who does all of it at once: only the whole wait. */
let waits: number[] = [];

const middle = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
/** "1.9 s: 0.7 to hear, 0.6 to think, 0.6 to speak", the middle one of the call. */
function paceLine(): string | undefined {
  if (waits.length) return `${(middle(waits) / 1000).toFixed(1)} s`;
  if (!pace.length) return undefined;
  const s = (n: number) => (Math.max(0, n) / 1000).toFixed(1);
  const [heard, word, spoke] = [middle(pace.map((x) => x.heard)), middle(pace.map((x) => x.word)), middle(pace.map((x) => x.voice))];
  return `${s(heard + word + spoke)} s: ${s(heard)} to hear you, ${s(word)} to think, ${s(spoke)} to speak`;
}

function tick(): void {
  const now = Date.now();
  const dt = Math.min(0.4, (now - lastTick) / 1000);
  lastTick = now;
  const s = useCall.getState();
  if (s.status !== 'live') return;

  // Talking is what's coming out of the speaker. Where sound can't be measured, the words stand in.
  const measured = !!meter && audioContext().state === 'running';
  if (measured ? levelOf(meter) > VOICE_LEVEL : now < lastWords) lastLoud = now;
  const talking = now - lastLoud < HANG_MS;
  if (talking) {
    clock.heard(dt);
    if (line?.stream && !line.voiced) {
      line.voiced = true;
      line.voicedAt = now;
      if (answering?.word !== undefined && line.kind === 'chat') pace.push({ heard: answering.heard - answering.from, word: answering.word - answering.heard, voice: now - answering.word });
      answering = undefined;
    }
  }
  cutIn(now, talking);
  if (talking !== s.talking && !(shut && talking)) {
    if (live && talking && quietAt && now - quietAt < 6000) {
      waits.push(now - quietAt);
      quietAt = 0;
    }
    useCall.setState({ talking });
    touched();
  }
  // A mic that never said it went quiet can't keep the call open.
  if (s.hearing && now - hearingSince > 25_000) useCall.setState({ hearing: false });

  if (line?.done && !talking && voiceOver(line, now)) {
    line = undefined;
    clock.clear();
  }
  if (!line && !talking && !(live && now < liveBusy)) {
    if (leaving) {
      endCall(leaving);
      return;
    }
    if (after && !s.hearing && !s.holding) {
      const { go } = after;
      after = undefined;
      go();
      return;
    }
    // Something made a noise and the director stopped, but nobody said anything: it finishes the thought.
    if (cutAt && !s.hearing && !s.holding && !s.scouting && now - Math.max(cutAt, hearingSince) > PICK_UP_MS) {
      pickBackUp();
      return;
    }
    next();
  }

  const caption = talking || (line?.stream && !clock.empty) ? { from: 'director' as const, text: clock.now() ?? '' } : heardCaption && now < heardCaption.until ? { from: 'user' as const, text: heardCaption.text.slice(-90) } : undefined;
  if (caption?.text !== s.caption?.text || caption?.from !== s.caption?.from) useCall.setState({ caption: caption?.text ? caption : undefined });

  if (s.until && now >= s.until) {
    endCall(token?.more ? 'limit' : 'time');
    return;
  }
  // Writing the shot list takes up to a minute, and so does watching a video: that quiet is theirs, not the artist's.
  const writing = (!!s.projectId && !!useServer.getState().thinking[s.projectId]) || !!project()?.shown?.watching;
  if (s.hearing || s.holding || talking || line || s.scouting || writing || hushed) {
    if (s.hearing || s.holding || line || writing || hushed) touched();
    return;
  }
  const quiet = (now - quietSince) / 1000;
  // Rendering, there's nothing to get moving on: after a while they say they'll ding, and hop off.
  const job = project()?.job;
  if (job) nudged = true;
  if (s.until && !leaving && s.until - now < WRAP_SEC * 1000) {
    leaving = token?.more ? 'limit' : 'time';
    void speak('bye', token?.more ? 'one call only runs so long, and they can call you right back and pick up where you left off' : "that's the time you have on camera for now");
    return;
  }
  const limit = quietLimits(project(), s.typing || s.noMic);
  if (quiet > limit.leave && nudged && !leaving) {
    leaving = 'quiet';
    void speak('bye', job ? `you're busy with this: ${job.label}` : 'they stopped talking');
  } else if (quiet > limit.nudge && !nudged) {
    nudged = true;
    void speak('nudge');
  }
}

/** The voice has caught up with the words. A pause in the middle of a line isn't the end of it. */
function voiceOver(at: Line, now: number): boolean {
  if (!at.stream) return true;
  if (!at.voiced) return now - (at.done ?? now) > 5000;
  const silent = now - lastLoud;
  return silent > (at.over ? 500 : clock.left() > 0.35 ? 2800 : 1000);
}

function measure(stream: MediaStream): Meter | undefined {
  try {
    const ac = audioContext();
    const source = ac.createMediaStreamSource(stream);
    const node = ac.createAnalyser();
    node.fftSize = 1024;
    source.connect(node);
    return { node, source, data: new Float32Array(node.fftSize) };
  } catch {
    return undefined;
  }
}

// ---------- On and off ----------

/** How they were talking, for the next call to pick up: off stays off. A browser with no mic is worked out again. */
const manner = (s: CallState) => ({ muted: s.muted && !s.noMic, loud: s.loud, typing: s.typing && !s.noMic });

/**
 * All they wanted was to shoot the hook, and one take never waits on a call: with nobody on the line it's straight to
 * the camera, and `why` is said on the way. False when there isn't one waiting to be shot.
 */
function shootAlone(p: Project | undefined, name: string | undefined, why: string): boolean {
  if (!p?.hook || onSet(p)?.step !== 'roll') return false;
  useCall.setState({ ...IDLE, toCamera: { id: p.id, why: `${firstName(name ?? director()?.name ?? 'Your director')}${why}, so it's you and the camera.` } });
  return true;
}

/** Nobody gets on, or they can't stay. `busy`: every line's taken. */
function fail(message: string, fix?: CallState['fix'], busy?: boolean): void {
  const s = useCall.getState();
  const p = project();
  teardown();
  if (fix !== 'signin' && shootAlone(p, s.name, fix ? "'s out of time for now" : busy ? "'s on another set" : " couldn't get on")) return;
  useCall.setState({ ...IDLE, status: 'error', projectId: s.projectId, castId: s.castId, name: s.name, ...manner(s), view: 'full', error: message, fix });
}

/** Closes everything a call opens. Safe to call twice. */
function teardown(): number {
  run += 1;
  const s = useCall.getState();
  const ran = s.since ? Math.round((Date.now() - s.since) / 1000) : 0;
  line?.abort.abort();
  line = undefined;
  const old = client;
  client = undefined;
  if (old) void old.stopStreaming().catch(() => {});
  live?.close();
  live = undefined;
  toLive = [];
  unasked = [];
  liveBusy = 0;
  const quick = paceLine();
  pace = [];
  waits = [];
  quietAt = 0;
  lastPace = quick;
  if (token && cfg) endDirectorCall(cfg, { callId: token.callId, seconds: ran, pace: quick, why: endWhy });
  endWhy = undefined;
  token = undefined;
  for (const stop of off) stop();
  off = [];
  markReady();
  tape?.stop();
  tape = undefined;
  for (const m of [meter, ear])
    try {
      m?.source.disconnect();
    } catch {
      // Already gone.
    }
  meter = undefined;
  ear = undefined;
  over = 0;
  echo = 0;
  shut = false;
  answering = undefined;
  if (voice) voice.muted = false;
  mic?.stop();
  mic = undefined;
  s.me?.getTracks().forEach((t) => t.stop());
  if (voice) voice.srcObject = null;
  if (face) face.srcObject = null;
  if (lens) lens.srcObject = null;
  clock.clear();
  handled.clear();
  waiting = [];
  heardCaption = undefined;
  leaving = undefined;
  after = undefined;
  rollOff = false;
  framedFor = undefined;
  withoutInputs = undefined;
  showBoard = false;
  justShowing = false;
  justWatched = false;
  clearInterval(filming);
  filming = undefined;
  void film?.end();
  film = undefined;
  reel = [];
  cutAt = 0;
  cuts = 0;
  return ran;
}

export interface CallOptions {
  /** The video it's about. None: they call before the first one, just to talk. */
  projectId?: string;
  castId?: string;
  view?: 'full' | 'mini';
  camera?: boolean;
  facing?: 'user' | 'environment';
  /** Coming back after a take: no hello. */
  resume?: boolean;
  /** Their mic was off (the room was too loud for it), or they were typing: it stays that way. */
  muted?: boolean;
  loud?: boolean;
  typing?: boolean;
  /** The live voice didn't get on the first time, and this is the one more try. */
  retry?: boolean;
  /** It won't get on, and why: the director picks up the way they always did. */
  plain?: string;
}

/**
 * Calls the director. Start it from a tap: the browser only lets the director's voice play, and only
 * asks for the camera and mic, when the artist asked for it.
 */
export async function startCall(input: CallOptions = {}): Promise<void> {
  if (!callSupported()) return;
  const el = voiceElement();
  primeElement(el);
  audioContext();
  picture('face');
  picture('lens');
  if (!input.resume) readyTakePlayer();
  teardown();
  resumeTo = undefined;
  const mine = run;
  const topic = input.projectId ?? 'lounge';
  who = directorRef(input.castId);
  const them = `${who.castId ?? ''}:${who.own?.name ?? ''}`;
  const again = logFor === topic && logWith === them && log.length > 0 && Date.now() - logAt < MEMORY_MS;
  if (!again) log = [];
  logFor = topic;
  logWith = them;
  nudged = false;
  if (!input.resume) {
    news = [];
    justHeard = false;
    knowsSong = !!input.projectId && useApp.getState().projects[input.projectId]?.songRead?.source === 'live';
  }
  planned = input.projectId ? !!useApp.getState().projects[input.projectId]?.planApproved : false;
  // One from before this call is in what the director knows already. One still being watched gets talked about when it's done.
  const before = input.projectId ? useApp.getState().projects[input.projectId]?.shown : undefined;
  onScreen = { id: before?.id, over: !before?.watching };
  ready = new Promise((resolve) => (markReady = resolve));
  useCall.setState({ ...IDLE, status: 'connecting', view: input.view ?? 'full', projectId: input.projectId, castId: input.castId, facing: input.facing ?? 'user', muted: input.muted ?? false, loud: input.loud ?? false, typing: input.typing ?? false, clips: input.resume ? useCall.getState().clips : [] });

  const camera = input.camera ?? true;
  const [got, inputs] = await Promise.allSettled([openCall(input.projectId, who, window.innerHeight > window.innerWidth, useServer.getState().caps?.liveVoice && input.plain === undefined ? { live: true, project: project() && projectForDirector(project()!), known: knownNow(input.projectId) } : undefined), askForInputs(camera, input.facing ?? 'user', mine)]);
  const letGo = () => {
    if (inputs.status === 'fulfilled') {
      inputs.value.audio?.stop();
      inputs.value.video?.stop();
    }
    if (got.status === 'fulfilled') endDirectorCall(got.value.cfg, { callId: got.value.token.callId, seconds: 0 });
  };
  if (mine !== run) return letGo();
  if (got.status === 'rejected') {
    letGo();
    const err = got.reason as StudioError;
    const fix = err?.code === 'SIGN_IN' ? 'signin' : err?.code === 'NO_BALANCE' || err?.code === 'FACE_SPENT' ? 'pay' : err?.code === 'FACE_LIMIT' ? 'tomorrow' : undefined;
    return fail(err instanceof Error && err.message ? plainWords(err.message) : 'Your director could not get on the call. Try again in a minute.', fix, err?.code === 'DIRECTOR_BUSY');
  }
  const own = inputs.status === 'fulfilled' ? inputs.value : {};
  if (own.video) cameraAllowed();
  // A hook is one take on this camera, and they said no to it: there's nothing for the director to see and nothing to
  // shoot with. So nobody's put on the line, and the recorder says how to turn it back on.
  const p = project();
  if (camera && !own.video && p?.hook && onSet(p)?.step === 'roll') {
    letGo();
    teardown();
    useCall.setState({ ...IDLE, toCamera: { id: p.id } });
    return;
  }

  cfg = got.value.cfg;
  token = got.value.token;
  mic = own.audio ?? silence();
  // Nothing to hear them with: the keyboard is out from the start.
  if (!own.audio) useCall.setState({ noMic: true, typing: true, muted: true });
  // Off stays off, before a word of it can reach the call or the clip.
  openMic();
  setLens(own.video);
  pickDirector(token.castId);
  // The server may have put someone else on, if who they asked for isn't around anymore.
  if (token.castId !== who.castId) who = directorRef(token.castId);
  useCall.setState({ castId: token.castId, name: token.name });
  newsSince = input.resume ? newsSince : Date.now();

  if (token.live) return startLive(mine, own, { again, resume: !!input.resume, next: (plain) => void startCall({ ...input, ...(plain === undefined ? { retry: true } : { plain }) }), last: !!input.retry });
  if (input.plain) useCall.setState({ aside: `Old voice: ${input.plain}` });

  const anam = createClient(token.sessionToken);
  client = anam;
  const on = <E extends AnamEvent>(event: E, fn: Parameters<typeof anam.addListener<E>>[1]) => {
    const guarded = ((...args: unknown[]) => {
      if (mine === run) (fn as (...a: unknown[]) => void)(...args);
    }) as Parameters<typeof anam.addListener<E>>[1];
    anam.addListener(event, guarded);
  };
  let sound: MediaStream | undefined;
  on(AnamEvent.VIDEO_STREAM_STARTED, (stream) => {
    show(picture('face'), stream);
    useCall.setState({ video: stream });
  });
  on(AnamEvent.AUDIO_STREAM_STARTED, (stream) => {
    el.srcObject = stream;
    hearThem();
    meter = measure(stream);
    if (own.audio) ear = measure(new MediaStream([own.audio]));
    sound = stream;
  });
  on(AnamEvent.SESSION_READY, () => {
    const now = Date.now();
    lastTick = now;
    lastLoud = 0;
    touched();
    useCall.setState({ status: 'live', since: now, until: now + (token?.seconds ?? 600) * 1000 });
    const timer = setInterval(tick, 60);
    off.push(() => clearInterval(timer));
    markReady();
    collectNews();
    frameUp();
    if (sound) void roll(mine, sound);
  });
  on(AnamEvent.MESSAGE_HISTORY_UPDATED, heard);
  on(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (event) => {
    if (event.role !== MessageRole.PERSONA) return;
    lastWords = Date.now() + (event.endOfSpeech ? 0 : 900);
    if (event.endOfSpeech && line?.done) line.over = true;
  });
  on(AnamEvent.TALK_STREAM_INTERRUPTED, (id) => {
    if (!line?.stream || line.stream.getCorrelationId() !== id) return;
    drop(true);
    cutAt = Date.now();
    holdTheRoll();
  });
  on(AnamEvent.MESSAGE_DELIVERY_FAILED, (failure) => {
    if (!line?.stream || line.stream.getCorrelationId() !== failure.correlationId) return;
    line.lost = true;
    if (line.done) void anam.talk(line.text).catch(() => {});
  });
  on(AnamEvent.USER_SPEECH_STARTED, () => {
    hearingSince = Date.now();
    holdTheRoll();
    useCall.setState({ hearing: true });
  });
  on(AnamEvent.USER_SPEECH_ENDED, () => {
    touched();
    hearingSince = Date.now();
    useCall.setState({ hearing: false });
  });
  on(AnamEvent.CONNECTION_CLOSED, () => {
    const live = useCall.getState().status === 'live';
    if (live) endCall('dropped');
    else fail('The call dropped before it started. Tap to call your director back.');
  });

  stayOn(mine);

  const slow = setTimeout(() => mine === run && useCall.getState().status === 'connecting' && fail("They couldn't get on. Check your connection and call back, or type instead."), GET_ON_MS);
  off.push(() => clearTimeout(slow));

  // The first line is thought up while the face gets on, so nobody sits there waiting for hello.
  if (!input.resume)
    void firstLook(mine).then(() => {
      if (mine === run && !line) void speak(again ? 'again' : 'open');
    });
  try {
    await anam.stream(new MediaStream([mic]));
  } catch (err) {
    if (mine !== run) return;
    const message = err instanceof Error ? err.message : '';
    const busy = /concurren|limit|busy|available|plan/i.test(message);
    fail(busy ? "Your director's on another set right now. Try again in a minute, or type to them." : 'Your director could not get on the call. Try again in a minute.', undefined, busy);
  }
}

/** What a call listens for from the page, whoever's on it: news from the app, leaving, coming back, a tap for the sound. */
function stayOn(mine: number): void {
  off.push(useApp.subscribe(collectNews));
  const away = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      const timer = setTimeout(() => mine === run && document.visibilityState === 'hidden' && endCall('away'), errand || useCall.getState().showing ? ERRAND_MS : AWAY_MS);
      off.push(() => clearTimeout(timer));
    } else if (hiddenAt) {
      hiddenAt = 0;
      touched();
      // Phones pause the players when the page goes to the back.
      hearThem();
      void face?.play().catch(() => {});
      void lens?.play().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', away);
  // Any tap at all is enough for a browser that was holding the sound back.
  const tapped = () => useCall.getState().tapForSound && hearThem();
  document.addEventListener('pointerup', tapped);
  off.push(() => document.removeEventListener('pointerup', tapped));
  const bye = () => token && cfg && endDirectorCall(cfg, { callId: token.callId, seconds: useCall.getState().since ? Math.round((Date.now() - useCall.getState().since!) / 1000) : 0 });
  window.addEventListener('pagehide', bye);
  off.push(() => document.removeEventListener('visibilitychange', away), () => window.removeEventListener('pagehide', bye));
}

// ---------- The director who listens and talks at once ----------

/** Nobody waits on a line here: something happened, and they're told to say a word about it. */
function sayLive(kind: Kind, said: string): void {
  if (!live) return;
  // A noise doesn't throw them off: all there is to say is that it didn't roll.
  if (kind === 'resume' && !rollOff) return;
  rollOff = false;
  cutAt = 0;
  liveBusy = Date.now() + 4000;
  touched();
  tellLive();
  if (kind === 'chat') {
    waiting = [];
    toLive.push(said);
    unasked.push(said);
    remember({ from: 'user', text: said });
    live.typed(said);
    return;
  }
  const words = token?.asks?.[kind];
  if (words) live.say(words.replace('%s', () => said));
}

function tellLive(): void {
  const p = project();
  live?.tell(p ? projectForDirector(p) : undefined);
}

/**
 * The voice handed something off: the director's brain looks at what was said, writes it down, changes it or calls it on
 * set, and what comes back is for the voice to say.
 */
async function askBrain(): Promise<string | undefined> {
  const to = cfg;
  const mine = run;
  if (!to) return undefined;
  const p = project();
  const said = unasked.splice(0).join(' ').trim() || log.findLast((t) => t.from === 'user')?.text;
  if (!said) return undefined;
  useCall.setState({ thinking: true });
  const stop = new AbortController();
  off.push(() => stop.abort());
  let words = '';
  try {
    const pieces = directorLive(
      to,
      {
        project: p ? projectForDirector(p) : undefined,
        history: [...(p ? recentChat({ ...p, messages: p.messages.filter((m) => !m.call) }, 6) : []), ...log.slice(-24)],
        text: said,
        kind: 'chat',
        behind: true,
        tone: directorTone(),
        ...who,
        image: still(),
        known: knownNow(p?.id),
        left: secondsLeft(),
      },
      stop.signal,
    );
    for await (const piece of pieces) {
      if (mine !== run) return undefined;
      if ('text' in piece) {
        words += piece.text;
        continue;
      }
      if (piece.remember) keepInMind(piece.remember);
      if (piece.go && !piece.set) runGoTo(piece.go, p?.id);
      if (!p) continue;
      const { plan, commands, set } = piece;
      if (plan) {
        useApp.getState().apply(p.id, (x) => writePlan(x, plan));
        const now = useApp.getState().projects[p.id];
        if (useCall.getState().together && now && onToSomethingElse(now, plan)) useCall.setState({ together: false });
      }
      if (commands?.length) useApp.getState().apply(p.id, (x) => applyCallTurn(x, { commands }));
      if (set) {
        const now = useApp.getState().projects[p.id];
        const can = set === 'show_video' || (set === 'lock_plan' ? !!now && !now.planApproved && planReady(now) : !!now && !!onSet(now));
        if (!can) return set === 'lock_plan' ? "It didn't lock: something's still missing. Ask for the next thing project.plan says is still to ask." : "That didn't happen: nothing's set up to shoot yet. Tell them what comes first.";
        // The word that goes with it comes first.
        liveBusy = Math.max(liveBusy, Date.now() + 2200);
        callIt(set, p.id);
      }
      tellLive();
    }
    return stripCues(words).trim() || undefined;
  } finally {
    if (mine === run) useCall.setState({ thinking: false });
  }
}

/** What they just finished saying goes in the talk and the chat, with what the artist said before it. */
function liveDone(cut: boolean): void {
  const text = (cut ? clock.said() : liveWords).trim();
  liveWords = '';
  clock.clear();
  if (text) remember({ from: 'director', text, ...(cut ? { cut: true } : {}) });
  const id = useCall.getState().projectId;
  const said = toLive.join(' ').trim();
  toLive = [];
  if (id && (text || said)) useApp.getState().apply(id, (x) => applyCallTurn(x, { said: said || undefined, reply: text }));
}
let liveWords = '';

async function startLive(mine: number, own: { audio?: MediaStreamTrack; video?: MediaStreamTrack }, how: { again: boolean; resume: boolean; next: (plain?: string) => void; last: boolean }): Promise<void> {
  liveWords = '';
  const to = cfg!;
  const { callId, sessionToken } = token!;
  /** One more try by itself, and then the director picks up the way they always did. Only the studio's owner is on this, so the reason goes on the screen. */
  const neverOn = (why: string) => {
    if (mine !== run) return;
    console.warn('live director', why);
    endWhy = why;
    const plain = how.last || wontHelp(why) ? why || 'no answer' : undefined;
    teardown();
    useCall.setState({ status: 'connecting' });
    const then = run;
    setTimeout(() => then === run && useCall.getState().status === 'connecting' && how.next(plain), 600);
  };
  const p = project();
  const told = p ? projectForDirector(p) : undefined;
  if (own.audio) ear = measure(new MediaStream([own.audio]));
  const it = new LiveDirector(
    {
      mic: mic!,
      camera: own.video,
      speaker: voiceElement(),
      face: sessionToken || undefined,
      again: () => anotherFace(to, { callId, ...who, tall: window.innerHeight > window.innerWidth }).then((x) => x.sessionToken),
      open: (sdp) => openVoice(to, { callId, sdp, ...who, project: told, known: knownNow(p?.id), tone: directorTone(), history: how.again || how.resume ? log.slice(-16) : [] }).then((x) => x.sdp),
      loud: () => levelOf(ear) > OVER_LEVEL * 0.6,
      told,
    },
    {
      on: () => {
        if (mine !== run) return;
        const now = Date.now();
        lastTick = now;
        lastLoud = 0;
        touched();
        useCall.setState({ status: 'live', since: now, until: now + (token?.seconds ?? 600) * 1000, aside: 'New voice' });
        meter = measure(it.sound);
        const timer = setInterval(tick, 60);
        off.push(() => clearInterval(timer));
        openMic();
        hearThem();
        markReady();
        tellLive();
        // Hello comes before anything that happened while they were getting on.
        if (!how.resume) sayLive(how.again ? 'again' : 'open', '');
        collectNews();
        frameUp();
        void roll(mine, it.sound);
        // Anything that changes about the video goes over a moment later, all at once.
        let soon: ReturnType<typeof setTimeout> | undefined;
        off.push(
          useApp.subscribe(() => {
            soon ??= setTimeout(() => {
              soon = undefined;
              if (mine === run) tellLive();
            }, 900);
          }),
          () => clearTimeout(soon),
        );
      },
      face: (stream) => {
        if (mine !== run) return;
        show(picture('face'), stream ?? null);
        useCall.setState({ video: stream });
      },
      words: (text) => {
        if (!clock.empty && !liveWords) clock.clear();
        liveWords += text;
        lastWords = Date.now() + 900;
        clock.add(text);
      },
      done: (cut) => {
        if (mine === run) liveDone(cut);
      },
      hearing: (on) => {
        hearingSince = Date.now();
        if (on) {
          holdTheRoll();
          cutAt = 0;
        } else touched();
        useCall.setState({ hearing: on });
      },
      heard: (text) => {
        if (mine !== run || !/[\p{L}\p{N}]/u.test(text)) return;
        touched();
        nudged = false;
        leaving = undefined;
        rollOff = false;
        heardCaption = { text, until: Date.now() + 2600 };
        if (useCall.getState().scouting) return void walkaround.push(text);
        remember({ from: 'user', text });
        toLive.push(text);
        unasked.push(text);
      },
      ask: askBrain,
      ended: (why) => {
        if (mine !== run) return;
        if (useCall.getState().status !== 'live') return neverOn(why);
        endWhy = why;
        endCall('dropped');
      },
    },
  );
  live = it;
  stayOn(mine);
  const slow = setTimeout(() => mine === run && useCall.getState().status === 'connecting' && neverOn(`nobody on after ${GET_ON_MS / 1000} s`), GET_ON_MS);
  off.push(() => clearTimeout(slow));
  try {
    await it.connect();
  } catch (err) {
    neverOn(whyNot(err));
  }
}

/** Gives the camera a moment, so the director's first words can be about what it sees. */
async function firstLook(mine: number): Promise<void> {
  const from = Date.now();
  while (mine === run && useCall.getState().camera && !lens?.videoWidth && Date.now() - from < 1500) await new Promise((r) => setTimeout(r, 60));
  // The first frames of a camera are dark while it finds its exposure.
  if (lens?.videoWidth) await new Promise((r) => setTimeout(r, 350));
}

/** Starts keeping the last stretch of the call, for the artist to clip, from the first picture of the director on. */
async function roll(mine: number, sound: MediaStream): Promise<void> {
  const from = Date.now();
  while (mine === run && !face?.videoWidth && Date.now() - from < 6000) await new Promise((r) => setTimeout(r, 80));
  if (mine !== run || !mic || tape) return;
  const next = new CallTape({
    director: picture('face'),
    me: () => (useCall.getState().camera ? lens : undefined),
    mirrored: () => useCall.getState().facing === 'user',
    sound: [sound, new MediaStream([mic])],
    name: useCall.getState().name ?? 'Your director',
    caption: () => useCall.getState().caption,
    onStop: () => {
      if (mine !== run) return;
      tape = undefined;
      useCall.setState({ canClip: false });
    },
  });
  tape = next;
  const ok = await next.start().catch(() => false);
  if (mine !== run) return next.stop();
  if (ok) useCall.setState({ canClip: true });
  else tape = undefined;
}

/** Keeps the moment that just happened. Returns the seconds kept, or 0 when there's nothing to keep. */
export async function clipThat(): Promise<number> {
  touched();
  const clip = await tape?.keep();
  if (!clip || clip.seconds < 3) return 0;
  useCall.setState((s) => ({ clips: [clip, ...s.clips].slice(0, 6) }));
  return clip.seconds;
}

/** Hangs up. The last moments are offered as a clip, so a good ending isn't lost. */
export function endCall(end: CallEnd = 'hangup'): void {
  const s = useCall.getState();
  if (s.status === 'off') return;
  const { projectId, castId, name, view, status } = s;
  const p = project();
  const last = tape;
  resumeTo = undefined;
  const wrap = async () => {
    const clip = last && last.seconds >= 8 ? await last.keep().catch(() => undefined) : undefined;
    // Kept a moment seconds ago: that one covers it.
    const clips = useCall.getState().clips;
    if (clip && !(clips[0] && clip.at - clips[0].at < 12_000)) useCall.setState({ clips: [...clips, clip].slice(0, 6) });
  };
  const kept = wrap();
  const ran = teardown();
  void kept;
  catchUp();
  // Never got going, or already just a face in the corner: nothing to wrap up.
  const card = status === 'live' && view === 'full';
  // The line went, not them: they're still there with the phone up.
  const went = end === 'dropped' ? ' dropped off' : end === 'time' ? "'s out of time for now" : end === 'limit' ? ' had to go' : undefined;
  if (card && went && shootAlone(p, name, went)) return;
  // Cut off rather than hung up: calling back, they're as they were.
  useCall.setState({ ...IDLE, status: card ? 'ended' : 'off', projectId: card ? projectId : undefined, castId, name, ran, end, pace: lastPace, ...(end === 'hangup' ? {} : manner(s)) });
}

/** Closes the wrap-up card or an error. */
export function dismissCall(): void {
  teardown();
  useCall.setState({ ...IDLE, clips: [] });
}

export function setView(view: 'full' | 'mini'): void {
  touched();
  useCall.setState({ view });
}

export function setMuted(muted: boolean): void {
  touched();
  cuts = 0;
  useCall.setState({ muted, loud: false, holding: false });
  openMic();
}

/**
 * With the mic off, they hold a button to talk. Pressing it is the artist starting to talk: the director
 * stops, and a roll that was coming waits. Letting go leaves the mic on a beat longer, for the last word.
 */
export function holdToTalk(down: boolean): void {
  const s = useCall.getState();
  if (s.holding === down || (down && (s.status !== 'live' || !s.muted || s.noMic))) return;
  touched();
  useCall.setState({ holding: down });
  if (down) {
    if (line || s.talking) cutAt = Date.now();
    drop();
    holdTheRoll();
    openMic();
    return;
  }
  // From here they get to finish: if nothing comes of it, the director picks up where they were.
  hearingSince = Date.now();
  setTimeout(openMic, LET_GO_MS);
}

/**
 * The camera's about to roll: the last few seconds, up to the director's last word, stay with the video on
 * this device. It's the first half of "How we shot it" (behind.ts). Nobody said anything lately, there's
 * nothing to keep.
 */
function keepTheCall(): void {
  const p = project();
  const now = p && onSet(p);
  const quiet = Date.now() - lastLoud;
  if (!tape || !p || !now || now.step === 'wrap' || quiet > JUST_SAID_MS) return;
  const { scene } = now;
  const name = useCall.getState().name ?? 'Your director';
  void tape
    .keep({ until: performance.now() - quiet + 300, seconds: ROLL_CALL_SEC })
    .then(async (clip) => {
      if (!clip || clip.seconds < 3) return;
      const { blob, seconds } = await clip.render(ROLL_CALL_SEC);
      const mediaId = await saveMedia(blob, 'call');
      const before = useApp.getState().projects[p.id];
      useApp.getState().apply(p.id, (x) => keepRollCall(x, { mediaId, scene, seconds: Math.round(seconds * 100) / 100, at: Date.now(), name }));
      for (const id of droppedCalls(before, useApp.getState().projects[p.id])) void removeMedia(id);
    })
    // The take matters, this is extra.
    .catch(() => undefined);
}

/**
 * The recorder is opening: it needs the camera and mic to itself, and the song plays, so the call
 * steps aside. What the director thinks of the take is said when it comes back.
 */
export function pauseCall(): void {
  const s = useCall.getState();
  if (s.status !== 'live' && s.status !== 'connecting') return;
  const back = { projectId: s.projectId, castId: s.castId, view: s.view, camera: s.camera, facing: s.facing, ...manner(s) };
  const since = newsSince;
  if (s.status === 'live') keepTheCall();
  teardown();
  newsSince = since;
  resumeTo = back;
  useCall.setState({ ...IDLE, status: 'paused', projectId: s.projectId, castId: s.castId, name: s.name });
}

/** The recorder closed: the director comes back on without saying hello again. */
export function resumeCall(): void {
  const back = resumeTo;
  resumeTo = undefined;
  if (!back || useCall.getState().status !== 'paused') return;
  void startCall({ ...back, resume: true });
}

/** What's next is the video, not a talk: a call that was on hold for the recorder doesn't come back on over it. */
export function letCallGo(): void {
  resumeTo = undefined;
  if (useCall.getState().status === 'paused') useCall.setState({ ...IDLE });
}

/** Call from a tap when a call will start by itself after it, once a song's been read: phones only let a voice play later if it was touched by one. */
export function readyCall(): void {
  if (!callSupported() || useCall.getState().status !== 'off') return;
  primeElement(voiceElement());
  audioContext();
  picture('face');
  picture('lens');
  readyTakePlayer();
}

/** The walkaround starts: what the artist says is kept to go with the frames, and it needs the camera. */
export function startScouting(): void {
  walkaround = [];
  drop();
  cameraBefore = useCall.getState().camera;
  if (cameraBefore) setLens(undefined);
  live?.quiet(true);
  useCall.setState({ scouting: true });
}

/** The walkaround ends: hands back what the artist said while showing their spots. */
export function stopScouting(): string {
  const words = walkaround.join(' ').trim();
  walkaround = [];
  touched();
  live?.quiet(false);
  useCall.setState({ scouting: false });
  if (cameraBefore && useCall.getState().status === 'live') void setCamera(true);
  cameraBefore = false;
  return words;
}

/** The way to show the director a video opens on top of the call, or closes. */
export function setShowing(showing: boolean): void {
  touched();
  useCall.setState({ showing, ...(showing ? { view: 'full' as const } : {}) });
}

/** The video they showed goes on the big part of the call, or back off it. */
export function setTogether(together: boolean): void {
  touched();
  useCall.setState({ together });
}

/** They're off picking a file: the call waits for them longer than it would for somebody who left. */
export function onErrand(on: boolean): void {
  errand = on;
  touched();
}

/**
 * They play it on another screen and point the camera at it. The director watches instead of answering, and
 * what they say while it plays goes along with it. A computer has the one camera, so there they hold it up.
 */
export async function startFilming(): Promise<void> {
  const s = useCall.getState();
  if (s.status !== 'live' || s.filming) return;
  touched();
  drop();
  const mine = run;
  walkaround = [];
  reel = [];
  live?.quiet(true);
  useCall.setState({ filming: true, scouting: true, together: false, big: 'me' });
  const inHand = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (inHand && s.facing === 'user') await flipCamera();
  else await setCamera(true);
  if (mine !== run || !useCall.getState().filming || filming) return;
  film = filmIt();
  filming = setInterval(() => void glance(), MOMENT_MS);
}

/** What the camera's pointed at, recorded with the sound in the room, so it's watched and not just looked at. */
interface Film {
  since: number;
  /** Stops, and hands back what there is. */
  end: () => Promise<Blob | undefined>;
}

function filmIt(): Film | undefined {
  const eyes = useCall.getState().me?.getVideoTracks()[0];
  if (!eyes || typeof MediaRecorder === 'undefined') return undefined;
  try {
    const mimeType = ['video/mp4', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x));
    const recorder = new MediaRecorder(new MediaStream([eyes, ...(mic ? [mic] : [])]), { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 2_000_000 });
    const parts: Blob[] = [];
    const whole = new Promise<Blob | undefined>((resolve) => {
      recorder.addEventListener('dataavailable', (e) => e.data.size && parts.push(e.data));
      recorder.addEventListener('stop', () => resolve(parts.length ? new Blob(parts, { type: recorder.mimeType || mimeType || 'video/mp4' }) : undefined));
      recorder.addEventListener('error', () => resolve(undefined));
    });
    recorder.start(1000);
    return {
      since: Date.now(),
      end: () => {
        if (recorder.state !== 'inactive') recorder.stop();
        // A recorder that never says it stopped doesn't hold up the stills.
        return Promise.race([whole, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000))]);
      },
    };
  } catch {
    return undefined;
  }
}

/** The moments that get looked at as stills: all of them, or as many as fit spread over the whole of it. */
function spread(frames: string[]): string[] {
  const moments = Math.floor(frames.length / 2);
  if (moments <= STILL_MOMENTS) return frames;
  return Array.from({ length: STILL_MOMENTS }, (_, i) => Math.floor((i * moments) / STILL_MOMENTS)).flatMap((m) => [frames[m * 2], frames[m * 2 + 1]]);
}

/** One moment of what the camera's pointed at. */
async function glance(): Promise<void> {
  const look = () => (lens && useCall.getState().camera ? frameOf(lens, 640, 0.66) : undefined);
  const first = look();
  await new Promise((r) => setTimeout(r, MOMENT_GAP_MS));
  const second = look();
  if (!useCall.getState().filming) return;
  if (first && second) reel.push(first, second);
  if (reel.length >= MOST_MOMENTS * 2) stopFilming();
}

/** That's enough of it: the director goes over what they saw. `keep` false: never mind. */
export function stopFilming(keep = true): void {
  const { filming: on, facing, projectId } = useCall.getState();
  if (!on) return;
  clearInterval(filming);
  filming = undefined;
  const [frames, said, taped] = [spread(reel), walkaround.join(' ').trim() || undefined, film];
  const seconds = taped && Math.round((Date.now() - taped.since) / 100) / 10;
  film = undefined;
  reel = [];
  // It has to be off the camera before the camera turns back around.
  const whole = taped?.end();
  walkaround = [];
  touched();
  live?.quiet(false);
  useCall.setState({ filming: false, scouting: false, big: 'director' });
  if (facing === 'environment') {
    useCall.setState({ facing: 'user' });
    setLens(undefined);
    void setCamera(true);
  }
  if (!keep || !projectId) return;
  if (whole) void whole.then((it) => showDirector(projectId, { frames, said, film: it, seconds }));
  else void showDirector(projectId, { frames, said });
}

/** The video a call without one was about just got made: the talk moves over to it. */
export function moveCallTo(projectId: string): void {
  const s = useCall.getState();
  if (s.status !== 'live' && s.status !== 'connecting') return;
  logFor = projectId;
  newsSince = Date.now();
  const p = useApp.getState().projects[projectId];
  planned = !!p?.planApproved;
  onScreen = { id: p?.shown?.id, over: !p?.shown?.watching };
  useCall.setState({ projectId });
}

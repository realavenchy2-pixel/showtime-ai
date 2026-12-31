import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addTake, createProject, setTakeReview, settle } from '@/engine/actions';
import { lockPlan } from '@/engine/brief';
import { setCrew } from '@/engine/crew';
import { approvePhone, onSet } from '@/engine/onSet';
import { writePlan } from '@/engine/planTalk';
import { composeBrief, lockScene, scenesOf } from '@/engine/production';
import { DEMO_TRACKS, songFromDemo } from '@/engine/samples';
import { showVideo, videoMissed, videoWatched } from '@/engine/shown';
import { useApp } from '@/engine/store';
import { markBoardSeen } from '@/engine/storyboard';
import type { Project } from '@/engine/types';

import { setUpHook } from '@/engine/hook';

import * as callModule from '../call.web';
import { StudioError, type LiveTurnInput } from '../client';
import { onSetCall, type SetCall } from '../setCalls';

// The call itself, with the video service, the brain and the browser stood in for: who wins when two
// people talk at once, what's kept across a take, and what the browser can hold back.

const { rig, Events } = vi.hoisted(() => ({
  // Every name the call listens for, as itself.
  Events: new Proxy({} as Record<string, string>, { get: (_, name) => String(name) }),
  rig: {
    anam: undefined as undefined | { emit: (event: string, ...args: unknown[]) => void; heard: { enabled: boolean }[]; id: number; lines: number; stops: number; sent: string[] },
    turns: [] as { kind: string; text?: string; behind?: boolean }[],
    /** Who the director was told it's talking to. */
    known: undefined as unknown,
    /** How loud the artist's mic and the director's voice are, when the test can hear. */
    sound: undefined as undefined | { mic: number; voice: number },
    /** The director who listens and talks at once, when a test puts them on. */
    live: undefined as undefined | { said: [string, unknown?][]; to: Record<string, (...a: unknown[]) => unknown> },
    liveOn: false,
    /** Each call that was opened, and if it asked for the live voice. */
    opened: [] as boolean[],
    /** The live voice can't get on, and why. */
    noVoice: undefined as unknown,
    /** Nobody can be put on the line, and why not. */
    refuse: undefined as unknown,
    /** The call can be taped, what was asked to be kept of it, and the files thrown away since. */
    taped: false,
    kept: [] as unknown[],
    removed: [] as string[],
    /** What the director was handed to watch off the camera. */
    shown: [] as [string, unknown][],
    /** What the director answers, by kind of turn. */
    answer: (() => ({ text: 'Alright.' })) as (input: { kind: string; text?: string }) => { text?: string; set?: string; plan?: unknown; commands?: unknown[]; remember?: { name?: string; note?: string } },
  },
}));

/** What the director knows about them (its own tests are in memory.test.ts), and what it asked to have kept. */
const mind = vi.hoisted(() => ({ kept: [] as unknown[], caughtUp: 0 }));
vi.mock('../memory', () => ({ knownNow: (except?: string) => ({ name: 'Avery', videos: [], notes: [`not ${except}`] }), keepInMind: (said: unknown) => mind.kept.push(said), catchUp: () => (mind.caughtUp += 1) }));
vi.mock('@anam-ai/js-sdk', () => {
  let made = 0;
  class Fake {
    listeners = new Map<string, ((...a: unknown[]) => void)[]>();
    heard: { enabled: boolean }[] = [];
    id = ++made;
    lines = 0;
    addListener(event: string, fn: (...a: unknown[]) => void) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
    }
    emit(event: string, ...args: unknown[]) {
      for (const fn of this.listeners.get(event) ?? []) fn(...args);
    }
    createTalkMessageStream() {
      const id = `line-${this.id}-${++this.lines}`;
      let active = true;
      return { getCorrelationId: () => id, isActive: () => active, streamMessageChunk: async () => {}, endMessage: async () => void (active = false) };
    }
    interruptPersona() {
      this.stops += 1;
    }
    stops = 0;
    sent: string[] = [];
    sendDataMessage(message: string) {
      this.sent.push(message);
    }
    async talk() {}
    async stopStreaming() {}
    async stream(input: { getAudioTracks: () => { enabled: boolean }[] }) {
      this.heard = input.getAudioTracks().map((t) => ({ enabled: t.enabled }));
    }
  }
  return { AnamEvent: Events, MessageRole: { USER: 'user', PERSONA: 'persona' }, createClient: () => (rig.anam = new Fake()) };
});
vi.mock('../session', async () => {
  const { create } = await import('zustand');
  return {
    useServer: create(() => ({ watching: undefined, thinking: {}, caps: { get liveVoice() { return rig.liveOn; } } })),
    sameOriginServer: () => undefined,
    directorTone: () => undefined,
    openCall: async (_id: unknown, _who: unknown, _tall: unknown, about?: { live?: boolean }) => {
      rig.opened.push(!!about?.live);
      if (rig.refuse) throw rig.refuse;
      return { cfg: { url: 'x' }, token: { sessionToken: 'jwt', callId: 'c', castId: 'nova', name: 'Nova', seconds: 600, more: true, expressive: true, ...(rig.liveOn && about?.live ? { live: true, asks: { open: 'Open it.', board: 'Walk them through the board.', event: 'This happened: "%s"', bye: 'Say bye (%s).', nudge: 'Nudge.', resume: 'It did not roll.' } } : {}) } };
    },
  };
});
vi.mock('../liveDirector.web', async (original) => ({
  ...(await original<typeof import('../liveDirector.web')>()),
  LiveDirector: class {
    said: [string, unknown?][] = [];
    sound = new MediaStream();
    constructor(_line: unknown, public to: Record<string, (...a: unknown[]) => unknown>) {
      rig.live = this;
    }
    connect = async () => {
      if (rig.noVoice) throw rig.noVoice;
    };
    see = (x: unknown) => void this.said.push(['see', !!x]);
    note = (x: string) => void this.said.push(['note', x]);
    tell = (x: unknown) => void this.said.push(['tell', x]);
    say = (x: string) => void this.said.push(['say', x]);
    typed = (x: string) => void this.said.push(['typed', x]);
    stop = () => void this.said.push(['stop']);
    quiet = (on: boolean) => void this.said.push(['quiet', on]);
    close = () => void this.said.push(['close']);
  },
}));
vi.mock('../client', async (original) => ({
  ...(await original<typeof import('../client')>()),
  endDirectorCall: () => {},
  directorLive: async function* (_cfg: unknown, input: LiveTurnInput) {
    rig.turns.push({ kind: input.kind, text: input.text, ...(input.behind ? { behind: true } : {}) });
    rig.known = input.known;
    const { text, set, plan, commands, remember } = rig.answer(input);
    if (text) yield { text };
    yield { commands: commands ?? [], ...(set ? { set } : {}), ...(plan ? { plan } : {}), ...(remember ? { remember } : {}) };
  },
}));
vi.mock('@/media/audio.web', () => ({
  primeElement: () => {},
  // Not running unless a test wants to hear, so talking goes by the words the service says it's saying. The mic is the one with a track on it.
  audioContext: () => ({
    state: rig.sound ? 'running' : 'suspended',
    resume: async () => {},
    createMediaStreamDestination: () => ({ stream: new MediaStream([track('audio')] as never) }),
    createMediaStreamSource: (stream: MediaStream) => ({ connect: (node: { of?: MediaStream }) => void (node.of = stream), disconnect() {} }),
    createAnalyser: () => ({
      of: undefined as MediaStream | undefined,
      getFloatTimeDomainData(data: Float32Array) {
        data.fill(this.of?.getAudioTracks().length ? (rig.sound?.mic ?? 0) : (rig.sound?.voice ?? 0));
      },
    }),
  }),
}));
vi.mock('@/media/callTape.web', () => ({
  CallTape: class {
    seconds = 0;
    start = async () => rig.taped;
    keep = async (only: unknown) => (rig.kept.push(only), { seconds: 6, render: async () => ({ blob: new Blob(['x']), extension: 'mp4', seconds: 7.25 }) });
    stop() {}
  },
}));
let files = 0;
vi.mock('@/media/library', () => ({ saveMedia: async () => `call-${++files}`, removeMedia: async (id: string) => void rig.removed.push(id) }));
vi.mock('@/media/takeAudio.web', () => ({ readyTakePlayer: () => {} }));
vi.mock('@/media/frames', () => ({ frameOf: () => `frame-${++files}` }));
vi.mock('../showing', () => ({ showDirector: async (id: string, what: unknown) => (rig.shown.push([id, what]), true) }));

const { endCall, holdToTalk, letCallGo, onErrand, pauseCall, resumeCall, setMuted, setShowing, setTogether, setTyping, setView, startCall, startFilming, stopFilming, say, stillTyping, useCall } = callModule;

const track = (kind: 'audio' | 'video') => ({ kind, enabled: true, onended: null, stop: vi.fn() });
let blocked = false;
let videoWidth = 0;
let allow: () => Promise<unknown>;
let taps: (() => void)[] = [];
// The voice's own element outlives a call, so these do too.
const els: { tag: string; muted: boolean }[] = [];
let done: [SetCall, string][] = [];

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const emit = (event: string, ...args: unknown[]) => rig.anam!.emit(event, ...args);
/** The service says the director is talking, for this long, and then that they finished. */
const voice = async (ms: number) => {
  for (let t = 0; t < ms; t += 300) {
    emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: false });
    await wait(300);
  }
  emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: true });
};
let said = 0;
const artist = (content: string) => emit('MESSAGE_HISTORY_UPDATED', [{ id: `u${++said}`, role: 'user', content }]);
const project = (id: string) => useApp.getState().projects[id];

/** A video that's planned and on its first scene, spot and phone agreed: ready to roll. */
function onTheMark(scenes = 'snippet'): Project {
  let p = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
  p = writePlan(p, { make: 'music', where: 'real', part: 'snippet', seconds: scenes === 'two' ? 45 : 20, about: 'Coming up', vision: 'By my window, then the hallway.' });
  p = markBoardSeen(lockPlan(p, { brief: composeBrief(p), length: p.length ?? 'snippet' }));
  p = approvePhone(p);
  useApp.setState({ projects: { [p.id]: p }, order: [p.id] });
  return p;
}
const shoot = (p: Project, scene: number) => {
  const { start, end } = scenesOf(p)[scene].section;
  return addTake(p, { source: 'sample', fromSec: start, durationSec: end - start, scene, sync: 'audio' });
};

/** On the line, hello said and over. */
async function onTheLine(projectId?: string) {
  await startCallNow({ projectId });
  await voice(300);
  await wait(1500);
  rig.turns = [];
}
async function startCallNow(input: Parameters<typeof startCall>[0]) {
  void startCall(input);
  await wait(50);
  emit('SESSION_READY');
  await wait(400);
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  class Stream {
    constructor(public tracks: { kind: string }[] = []) {}
    getTracks = () => this.tracks;
    getAudioTracks = () => this.tracks.filter((t) => t.kind === 'audio');
    getVideoTracks = () => this.tracks.filter((t) => t.kind === 'video');
  }
  class El {
    muted = false;
    constructor(public tag: string) {}
    style = {};
    srcObject: unknown = null;
    get videoWidth() {
      return videoWidth;
    }
    setAttribute() {}
    play = async () => {
      if (blocked) throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
    };
  }
  taps = [];
  blocked = false;
  videoWidth = 0;

  Object.assign(rig, { live: undefined, liveOn: false, opened: [], noVoice: undefined, sound: undefined, taped: false, kept: [], removed: [], shown: [], refuse: undefined });
  allow = async () => new Stream([track('audio'), track('video')]);
  vi.stubGlobal('MediaStream', Stream);
  vi.stubGlobal('RTCPeerConnection', class {});
  // Allowed on an earlier visit, so nothing's asked. What's said before it is asked has its own test (lib/allowCamera).
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => allow() }, permissions: { query: async () => ({ state: 'granted' }) } });
  vi.stubGlobal('window', { innerHeight: 800, innerWidth: 400, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('document', { visibilityState: 'visible', createElement: (tag: string) => els[els.push(new El(tag)) - 1], body: { appendChild() {} }, addEventListener: (e: string, fn: () => void) => e === 'pointerup' && taps.push(fn), removeEventListener() {} });
  rig.turns = [];
  rig.answer = () => ({ text: 'Alright.' });
  done = [];
  onSetCall((call, id) => done.push([call, id]));
});
afterEach(() => {
  endCall();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('rolling', () => {
  const rolls = () => done.filter(([c]) => c === 'roll').length;
  const callTheRoll = async () => {
    const p = onTheMark();
    await onTheLine(p.id);
    rig.answer = ({ kind }) => (kind === 'chat' ? { text: 'Rolling in three.', set: 'roll' } : { text: 'Say it again.' });
    artist('roll it');
    await wait(100);
    return p;
  };

  it('starts when their line is over, once', async () => {
    const p = await callTheRoll();
    expect(rolls()).toBe(0);
    await voice(900);
    await wait(3000);
    expect(done).toEqual([['roll', p.id]]);
  });

  it('"Roll it." "Wait." doesn\'t roll, however long the words take to come through', async () => {
    await callTheRoll();
    await voice(900);
    // They're heard talking, then quiet, and what they said takes a while to arrive.
    emit('USER_SPEECH_STARTED');
    await wait(400);
    emit('USER_SPEECH_ENDED');
    await wait(1500);
    expect(rolls()).toBe(0);
    rig.answer = () => ({ text: 'Okay, holding.' });
    artist('wait');
    await wait(100);
    await voice(600);
    await wait(6000);
    expect(rolls()).toBe(0);
    expect(rig.turns.filter((t) => t.kind === 'chat').map((t) => t.text)).toEqual(['roll it', 'wait']);
  });

  it('a noise calls it off too, and the director asks for it again', async () => {
    await callTheRoll();
    await voice(900);
    emit('USER_SPEECH_STARTED');
    await wait(200);
    emit('USER_SPEECH_ENDED');
    await wait(4000);
    expect(rolls()).toBe(0);
    expect(rig.turns.at(-1)).toMatchObject({ kind: 'resume', text: 'roll' });
    // Said again, it rolls.
    await voice(600);
    await wait(1500);
    artist('roll it');
    await wait(100);
    await voice(600);
    await wait(3000);
    expect(rolls()).toBe(1);
  });

  it('being cut off in the middle of the line calls it off', async () => {
    await callTheRoll();
    emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: false });
    await wait(300);
    emit('TALK_STREAM_INTERRUPTED', `line-${rig.anam!.id}-2`);
    await wait(1500);
    expect(rolls()).toBe(0);
  });

  it('typing something holds it as well', async () => {
    await callTheRoll();
    stillTyping();
    await voice(900);
    await wait(3000);
    expect(rolls()).toBe(0);
  });

  it('belongs to the scene it was called for', async () => {
    const p = onTheMark('two');
    await onTheLine(p.id);
    rig.answer = ({ kind }) => (kind === 'chat' ? { text: 'Rolling.', set: 'roll' } : { text: 'Next one.' });
    artist('roll it');
    await wait(100);
    // They tapped ahead while the director was still talking.
    useApp.getState().apply(p.id, (x) => lockScene(shoot(x, 0), 0));
    expect(onSet(project(p.id))?.scene).toBe(1);
    await voice(600);
    await wait(3000);
    expect(rolls()).toBe(0);
  });

  it('only happens because the artist said so', async () => {
    const p = onTheMark();
    rig.answer = () => ({ text: 'Rolling!', set: 'roll' });
    await onTheLine(p.id);
    // The hello, news from the app, a nudge: none of them can start the camera.
    useApp.getState().apply(p.id, (x) => ({ ...x, messages: [...x.messages, { id: 'n1', from: 'director', text: 'Lights are set.', at: Date.now() }] }));
    await wait(200);
    await voice(300);
    await wait(40_000);
    expect(rig.turns.map((t) => t.kind)).toEqual(expect.arrayContaining(['event', 'nudge']));
    expect(done).toEqual([]);
  });
});

describe('showing them a video', () => {
  const OUT = { title: 'Night Drive', plays: true, saw: ['One take'], hits: 'Nobody cuts away.', picks: [{ label: 'One take, no cuts', why: 'Your hallway.' }] };
  /** Planning, song in, nothing locked. */
  const planning = (): Project => {
    const p = settle(createProject({ song: { ...songFromDemo(DEMO_TRACKS[0]), analyzed: true }, formats: ['9:16'], path: 'ai' }));
    useApp.setState({ projects: { [p.id]: p }, order: [p.id] });
    return p;
  };
  const apply = (id: string, fn: (p: Project) => Project) => useApp.getState().apply(id, fn);
  const kinds = () => rig.turns.map((t) => t.kind);

  it('goes on the screen with a word from the director while it plays, then what they saw', async () => {
    const p = planning();
    await onTheLine(p.id);
    apply(p.id, (x) => showVideo(x, { from: 'link', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
    expect(useCall.getState().together).toBe(true);
    await voice(600);
    await wait(1500);
    expect(kinds()).toEqual(['showing']);
    // It takes a while to watch. That's no quiet spell, so nobody nudges anybody.
    await wait(120_000);
    expect(kinds()).toEqual(['showing']);
    apply(p.id, (x) => videoWatched(x, x.shown!.id, OUT));
    await voice(600);
    await wait(1500);
    expect(kinds()).toEqual(['showing', 'shown']);
    // Still up to talk over, and nothing is said about it twice.
    expect(useCall.getState().together).toBe(true);
    apply(p.id, (x) => writePlan(x, { feel: ['One take, no cuts'] }));
    await wait(1500);
    expect(kinds()).toEqual(['showing', 'shown']);
    setTogether(false);
    expect(useCall.getState()).toMatchObject({ together: false, status: 'live' });
  });

  it('watched before they had a word to say, they go straight to what they saw', async () => {
    const p = planning();
    await onTheLine(p.id);
    artist('hold on let me find it');
    apply(p.id, (x) => showVideo(x, { from: 'clip' }));
    apply(p.id, (x) => videoWatched(x, x.shown!.id, OUT));
    await voice(600);
    await wait(3000);
    expect(kinds()).toEqual(['chat', 'shown']);
  });

  it("one that won't open comes off the screen, and they say so", async () => {
    const p = planning();
    await onTheLine(p.id);
    apply(p.id, (x) => showVideo(x, { from: 'link', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
    apply(p.id, (x) => videoMissed(x, x.shown!.id, "That one's private or gone."));
    expect(useCall.getState().together).toBe(false);
    await voice(300);
    await wait(1500);
    expect(rig.turns).toEqual([expect.objectContaining({ kind: 'event', text: expect.stringContaining("That one's private or gone.") })]);
  });

  it('one from before the call is no news, and the screen is theirs again once the plan is locked', async () => {
    const p = planning();
    apply(p.id, (x) => showVideo(x, { from: 'clip' }));
    apply(p.id, (x) => videoWatched(x, x.shown!.id, OUT));
    await onTheLine(p.id);
    await wait(1500);
    expect(kinds()).toEqual([]);
    apply(p.id, (x) => showVideo(x, { from: 'clip' }));
    expect(useCall.getState().together).toBe(true);
    apply(p.id, (x) => {
      const ready = writePlan(x, { make: 'music', where: 'real', part: 'snippet', seconds: 20, about: 'Coming up' });
      return lockPlan(ready, { brief: composeBrief(ready), length: 'snippet' });
    });
    expect(useCall.getState().together).toBe(false);
  });

  it('steps aside once they have what they wanted from it and the talk moves on', async () => {
    const p = planning();
    await onTheLine(p.id);
    apply(p.id, (x) => showVideo(x, { from: 'clip' }));
    apply(p.id, (x) => videoWatched(x, x.shown!.id, OUT));
    await voice(600);
    await wait(3000);
    // The part of the song comes up before they've said what they like about the video: it stays.
    rig.answer = () => ({ text: "The hook, then. What's it about that one?", plan: { part: 'snippet', from: 30, to: 45 } });
    artist('I want the hook');
    await wait(1500);
    expect(useCall.getState().together).toBe(true);
    rig.answer = () => ({ text: 'One take it is.', plan: { feel: ['One take, no cuts'], vision: 'One walk down the hallway.' } });
    artist('I love that it is one take');
    await voice(600);
    await wait(2500);
    expect(useCall.getState().together).toBe(true);
    rig.answer = () => ({ text: 'Got it.', plan: { musts: ['My chain'] } });
    artist('and my chain has to be in it');
    await voice(600);
    await wait(2500);
    expect(useApp.getState().projects[p.id]?.mustHaves).toContain('My chain');
    expect(useCall.getState().together).toBe(false);
  });

  it('opens when they ask to show one, over the whole call, and waits while they go copy the link', async () => {
    const p = planning();
    const away: (() => void)[] = [];
    const doc = document as unknown as { visibilityState: string; addEventListener: (e: string, fn: () => void) => void };
    doc.addEventListener = (e, fn) => void (e === 'visibilitychange' && away.push(fn));
    await onTheLine(p.id);
    const stop = onSetCall((call: SetCall) => call === 'show_video' && setShowing(true));
    setView('mini');
    rig.answer = () => ({ text: 'Yeah, pull it up.', set: 'show_video' });
    artist('can I show you a video');
    await voice(300);
    await wait(1500);
    expect(useCall.getState()).toMatchObject({ showing: true, view: 'full' });
    doc.visibilityState = 'hidden';
    for (const fn of away) fn();
    await wait(60_000);
    expect(useCall.getState().status).toBe('live');
    doc.visibilityState = 'visible';
    for (const fn of away) fn();
    setShowing(false);
    expect(useCall.getState()).toMatchObject({ showing: false, status: 'live' });
    stop();
  });

  it('off the camera: they watch without answering, and what was said while it played goes along', async () => {
    videoWidth = 640;
    const p = planning();
    await onTheLine(p.id);
    void startFilming();
    await wait(50);
    expect(useCall.getState()).toMatchObject({ filming: true, scouting: true, big: 'me' });
    await wait(4000);
    artist('look how it never cuts');
    await wait(1000);
    expect(kinds()).toEqual([]);
    stopFilming();
    expect(rig.shown).toHaveLength(1);
    const [id, what] = rig.shown[0] as [string, { frames: string[]; said?: string }];
    expect(id).toBe(p.id);
    expect(what.said).toBe('look how it never cuts');
    // Two frames a moment.
    expect(what.frames.length).toBeGreaterThanOrEqual(2);
    expect(what.frames.length % 2).toBe(0);
    expect(useCall.getState()).toMatchObject({ filming: false, scouting: false, big: 'director' });
    // They're back to answering.
    artist('you see that');
    await wait(100);
    expect(kinds()).toEqual(['chat']);
  });

  it('films it too where the browser can, so it is watched moving and with its sound', async () => {
    videoWidth = 640;
    const made: { tracks: string[]; state: string; bits?: number }[] = [];
    class Recorder extends EventTarget {
      static isTypeSupported = (x: string) => x === 'video/mp4';
      state = 'inactive';
      mimeType = 'video/mp4';
      constructor(stream: MediaStream, opts: { videoBitsPerSecond?: number }) {
        super();
        made.push(Object.defineProperty({ tracks: stream.getTracks().map((t) => t.kind), state: '', bits: opts.videoBitsPerSecond }, 'state', { get: () => this.state }));
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['moving']) }));
        this.dispatchEvent(new Event('stop'));
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    const p = planning();
    await onTheLine(p.id);
    void startFilming();
    await wait(50);
    // What the camera sees and what the room hears.
    expect(made).toMatchObject([{ tracks: ['video', 'audio'], state: 'recording' }]);
    await wait(10_000);
    stopFilming();
    await wait(10);
    const [, what] = rig.shown[0] as [string, { frames: string[]; film?: Blob; seconds?: number }];
    expect(await what.film!.text()).toBe('moving');
    expect(what.film!.type).toBe('video/mp4');
    expect(what.seconds).toBeCloseTo(10, 0);
    expect(what.frames.length).toBeGreaterThanOrEqual(4);
    // Never mind, or hanging up in the middle: it stops, and goes nowhere.
    void startFilming();
    await wait(2000);
    stopFilming(false);
    void startFilming();
    await wait(2000);
    endCall();
    await wait(10);
    expect(made.map((x) => x.state)).toEqual(['inactive', 'inactive', 'inactive']);
    expect(rig.shown).toHaveLength(1);
    vi.stubGlobal('MediaRecorder', undefined);
  });

  it('stops by itself with enough of it, and never mind means never mind', async () => {
    videoWidth = 640;
    const p = planning();
    await onTheLine(p.id);
    void startFilming();
    await wait(60_000);
    expect(useCall.getState().filming).toBe(false);
    expect((rig.shown[0][1] as { frames: string[] }).frames).toHaveLength(16);
    void startFilming();
    await wait(4000);
    stopFilming(false);
    expect(rig.shown).toHaveLength(1);
  });

  it('waits for them while they are off picking a file, and not for good', async () => {
    const p = planning();
    const away: (() => void)[] = [];
    const doc = document as unknown as { visibilityState: string; addEventListener: (e: string, fn: () => void) => void };
    doc.addEventListener = (e, fn) => void (e === 'visibilitychange' && away.push(fn));
    await onTheLine(p.id);
    const leave = () => {
      doc.visibilityState = 'hidden';
      for (const fn of away) fn();
    };
    onErrand(true);
    leave();
    await wait(60_000);
    expect(useCall.getState().status).toBe('live');
    doc.visibilityState = 'visible';
    for (const fn of away) fn();
    onErrand(false);
    await wait(1000);
    leave();
    await wait(25_000);
    expect(useCall.getState().status).toBe('ended');
  });
});

describe('the director who listens and talks at once', () => {
  const on = async (p: Project) => {
    rig.liveOn = true;
    void startCall({ projectId: p.id });
    await wait(50);
    rig.live!.to.on();
    await wait(100);
    return rig.live!;
  };
  const says = (kind: string) => rig.live!.said.filter(([k]) => k === kind).map(([, x]) => x);

  it('opens on the hello, and nobody else is thinking up lines for them', async () => {
    const it = await on(onTheMark());
    const order = it.said.map(([k]) => k);
    expect(useCall.getState()).toMatchObject({ status: 'live', aside: 'New voice' });
    expect(says('say')).toEqual(['Open it.']);
    expect(order.indexOf('tell')).toBeLessThan(order.indexOf('say'));
    expect(rig.turns).toEqual([]);
  });

  it('rolls when the brain calls it, after their word for it, and not if the artist talks first', async () => {
    const it = await on(onTheMark());
    await wait(5000);
    rig.answer = () => ({ text: 'Rolling.', set: 'roll' });
    it.to.heard('roll it');
    expect(await it.to.ask()).toBe('Rolling.');
    expect(rig.turns).toEqual([{ kind: 'chat', text: 'roll it', behind: true }]);
    expect(done).toEqual([]);
    it.to.hearing(true);
    it.to.hearing(false);
    await wait(4000);
    expect(done).toEqual([]);
    // It was only a sound: they hear that it didn't roll.
    it.to.heard('yeah roll it');
    await it.to.ask();
    await wait(2600);
    expect(done.map(([c]) => c)).toEqual(['roll']);
  });

  it("says it didn't happen when it can't, instead of acting like it did", async () => {
    const it = await on(onTheMark());
    rig.answer = () => ({ text: 'Locked it.', set: 'lock_plan' });
    it.to.heard('lock it');
    expect(await it.to.ask()).toMatch(/didn't lock/);
    rig.answer = () => ({ remember: { note: 'Shoots at night' } });
    it.to.heard('I only shoot at night');
    expect(await it.to.ask()).toBeUndefined();
    expect(mind.kept.at(-1)).toEqual({ note: 'Shoots at night' });
  });

  it('tries once more when the voice cannot get on, then the director picks up the way they always did', async () => {
    rig.liveOn = true;
    rig.noVoice = Object.assign(new Error('500 server_error'), { status: 503, code: 'NO_VOICE' });
    void startCall({ projectId: onTheMark().id });
    await wait(700);
    expect(rig.opened).toEqual([true, true]);
    await wait(700);
    expect(rig.opened).toEqual([true, true, false]);
    emit('SESSION_READY');
    await wait(100);
    expect(useCall.getState()).toMatchObject({ status: 'live', aside: 'Old voice: 503 / NO_VOICE / 500 server_error' });
  });

  it("doesn't try again when the account's empty", async () => {
    rig.liveOn = true;
    rig.noVoice = Object.assign(new Error('429 insufficient_quota'), { status: 503, code: 'NO_VOICE' });
    void startCall({ projectId: onTheMark().id });
    await wait(700);
    expect(rig.opened).toEqual([true, false]);
  });

  it('puts the talk in the chat, and what was cut off as far as it got', async () => {
    const p = onTheMark();
    const it = await on(p);
    it.to.heard('put me by the window');
    it.to.words('Right there. ');
    it.to.words('Hold that light.');
    it.to.done(false);
    const said = project(p.id).messages.slice(-2).map((m) => m.text);
    expect(said).toEqual(['put me by the window', 'Right there. Hold that light.']);
  });

  it('gets the goodbye out before hanging up, and lets go of the line', async () => {
    const it = await on(onTheMark());
    say('yo');
    expect(says('typed')).toEqual(['yo']);
    it.to.ended('closed / expired');
    expect(useCall.getState().status).toBe('ended');
    expect(it.said.at(-1)).toEqual(['close']);
  });
});

describe('talking over the director', () => {
  /** She's in the middle of a line, out loud, and the test can hear both of them. */
  const midLine = async () => {
    rig.sound = { mic: 0.004, voice: 0 };
    void startCall({ projectId: onTheMark().id });
    await wait(50);
    emit('AUDIO_STREAM_STARTED', new MediaStream());
    emit('SESSION_READY');
    await wait(8000);
    rig.answer = ({ kind, text }) => ({ text: kind === 'chat' && text === 'wait, the hallway' ? 'The hallway, yeah.' : 'So stand by the window for me and look out at the street.' });
    artist('where do I stand');
    await wait(100);
    rig.sound.voice = 0.1;
    await wait(900);
    rig.turns = [];
    return { stops: rig.anam!.stops };
  };
  const quiet = () => els.findLast((e) => e.tag === 'audio')!.muted;

  it("drops the voice right away and stops for good when they keep going, before the line's noticed anything", async () => {
    const { stops } = await midLine();
    expect(useCall.getState().talking).toBe(true);
    expect(quiet()).toBe(false);
    rig.sound!.mic = 0.09;
    await wait(200);
    expect(quiet()).toBe(true);
    expect(rig.anam!.stops).toBe(stops);
    await wait(200);
    expect(rig.anam!.stops).toBe(stops + 1);
    expect(useCall.getState().talking).toBe(false);
    // The end of the old line is still on its way in, and nobody hears it.
    expect(quiet()).toBe(true);
    rig.sound = { mic: 0.004, voice: 0 };
    artist('wait, the hallway');
    await wait(200);
    expect(rig.turns).toEqual([{ kind: 'chat', text: 'wait, the hallway' }]);
    expect(quiet()).toBe(false);
  });

  it('carries on after a knock or a cough', async () => {
    const { stops } = await midLine();
    rig.sound!.mic = 0.09;
    await wait(150);
    rig.sound!.mic = 0.004;
    await wait(400);
    expect(quiet()).toBe(false);
    expect(rig.anam!.stops).toBe(stops);
    expect(useCall.getState().talking).toBe(true);
  });

  it("isn't cut off by its own voice coming back through the mic", async () => {
    const { stops } = await midLine();
    rig.sound = { mic: 0.028, voice: 0.1 };
    await wait(2000);
    expect(rig.anam!.stops).toBe(stops);
    expect(quiet()).toBe(false);
  });

  it('keeps track of how long they wait for an answer', async () => {
    await midLine();
    rig.sound = { mic: 0.004, voice: 0 };
    await wait(3000);
    rig.sound.mic = 0.09;
    await wait(600);
    rig.sound.mic = 0.004;
    await wait(500);
    artist('wait, the hallway');
    await wait(400);
    rig.sound.voice = 0.1;
    await wait(300);
    endCall();
    expect(useCall.getState().pace).toMatch(/^\d\.\d s: 0\.[45] to hear you, \d\.\d to think, \d\.\d to speak$/);
  });
});

describe('a loud room', () => {
  let mic: ReturnType<typeof track>;
  /** The director's talking, something makes a sound and stops them, and nobody says anything after it. */
  const noise = async () => {
    emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: false });
    await wait(300);
    emit('USER_SPEECH_STARTED');
    emit('TALK_STREAM_INTERRUPTED', `line-${rig.anam!.id}-${rig.anam!.lines}`);
    await wait(200);
    emit('USER_SPEECH_ENDED');
    await wait(4000);
  };
  const kinds = () => rig.turns.map((t) => `${t.kind}${t.text ? `:${t.text}` : ''}`);
  beforeEach(async () => {
    mic = track('audio');
    allow = async () => new MediaStream([mic, track('video')] as never);
    await onTheLine(onTheMark().id);
    rig.answer = () => ({ text: 'So stand by the window for me and look out at the street.' });
    artist('where do I stand');
    await wait(100);
    rig.turns = [];
  });

  it('gets the line finished once, then the mic waits for a hand on it instead of going round and round', async () => {
    await noise();
    expect(kinds()).toEqual(['resume']);
    // First it tries to hear less of the room.
    expect(JSON.parse(rig.anam!.sent[0])).toEqual({ message_type: 'persona_config', data: { voiceDetectionOptions: { speechEnhancementLevel: 1 } } });
    expect(mic.enabled).toBe(true);
    await noise();
    expect(kinds()).toEqual(['resume', 'resume:loud']);
    expect(mic.enabled).toBe(false);
    expect(useCall.getState()).toMatchObject({ muted: true, loud: true });
  });

  it('starts counting again once they say something', async () => {
    await noise();
    artist('by this one?');
    await wait(100);
    await noise();
    expect(kinds()).toEqual(['resume', 'chat:by this one?', 'resume']);
    expect(useCall.getState()).toMatchObject({ muted: false, loud: false });
  });

  it('holding the button opens the mic and stops the director; letting go closes it after the last word', async () => {
    await noise();
    await noise();
    emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: false });
    await wait(100);
    const before = rig.anam!.stops;
    holdToTalk(true);
    expect(mic.enabled).toBe(true);
    expect(rig.anam!.stops).toBe(before + 1);
    // Nothing gets said over them while they hold it, however long they think.
    rig.turns = [];
    await wait(9000);
    expect(rig.turns).toEqual([]);
    holdToTalk(false);
    expect(mic.enabled).toBe(true);
    await wait(600);
    expect(mic.enabled).toBe(false);
    artist('okay I am by the window');
    await wait(100);
    expect(kinds()).toEqual(['chat:okay I am by the window']);
  });

  it('held and let go with nothing said, the director picks the thought back up', async () => {
    await noise();
    await noise();
    emit('MESSAGE_STREAM_EVENT_RECEIVED', { role: 'persona', endOfSpeech: false });
    await wait(100);
    rig.turns = [];
    holdToTalk(true);
    await wait(300);
    holdToTalk(false);
    await wait(4000);
    expect(kinds()).toEqual(['resume']);
    expect(useCall.getState().muted).toBe(true);
  });

  it('stays that way for the next take, until they open the mic', async () => {
    await noise();
    await noise();
    pauseCall();
    await wait(500);
    resumeCall();
    await wait(50);
    emit('SESSION_READY');
    await wait(300);
    expect(useCall.getState()).toMatchObject({ muted: true, loud: true });
    expect(rig.anam!.heard).toEqual([{ enabled: false }]);
    setMuted(false);
    expect(useCall.getState()).toMatchObject({ muted: false, loud: false });
    expect(mic.enabled).toBe(true);
  });

  it('works for anyone who muted themselves, too', async () => {
    setMuted(true);
    expect(mic.enabled).toBe(false);
    holdToTalk(true);
    expect(mic.enabled).toBe(true);
    holdToTalk(false);
    await wait(600);
    expect(mic.enabled).toBe(false);
  });
});

describe('across a take', () => {
  const take = async () => {
    pauseCall();
    await wait(1000);
    resumeCall();
    await wait(50);
    emit('SESSION_READY');
    await wait(300);
  };

  it('the last words before the roll stay with the video, one call a scene', async () => {
    rig.taped = true;
    const p = onTheMark();
    /** Their face is up and there's a sound to tape. */
    const face = async () => {
      emit('AUDIO_STREAM_STARTED', new MediaStream());
      emit('SESSION_READY');
      await wait(400);
    };
    videoWidth = 720;
    await startCallNow({ projectId: p.id });
    await face();
    await voice(900);
    await wait(500);
    pauseCall();
    await wait(50);
    expect(rig.kept).toHaveLength(1);
    expect(rig.kept[0]).toMatchObject({ seconds: 6 });
    // As long as the file really runs, so the cut lands after their last word.
    expect(project(p.id).rollCalls).toMatchObject([{ scene: 0, seconds: 7.25, name: 'Nova' }]);
    const first = project(p.id).rollCalls![0].mediaId;
    // The same scene again: the newer one takes its place.
    resumeCall();
    await wait(50);
    await face();
    await voice(600);
    pauseCall();
    await wait(50);
    expect(project(p.id).rollCalls).toHaveLength(1);
    expect(project(p.id).rollCalls![0].mediaId).not.toBe(first);
    expect(rig.removed).toEqual([first]);
    // Nobody said a word before this one.
    resumeCall();
    await wait(50);
    await face();
    await wait(20_000);
    pauseCall();
    await wait(50);
    expect(rig.kept).toHaveLength(2);
  });

  it('stays muted, from before a word can reach the call', async () => {
    await onTheLine(onTheMark().id);
    setMuted(true);
    await take();
    expect(useCall.getState().muted).toBe(true);
    expect(rig.anam!.heard).toEqual([{ enabled: false }]);
    setMuted(false);
    await take();
    expect(useCall.getState().muted).toBe(false);
    expect(rig.anam!.heard).toEqual([{ enabled: true }]);
  });

  it('muting while the call is still connecting counts', async () => {
    void startCall({ projectId: onTheMark().id });
    setMuted(true);
    await wait(50);
    expect(rig.anam!.heard).toEqual([{ enabled: false }]);
  });

  it('keeps the keyboard out for someone who types', async () => {
    await onTheLine(onTheMark().id);
    setTyping(true);
    await take();
    expect(useCall.getState().typing).toBe(true);
    say('hey');
    await wait(100);
    expect(rig.turns.at(-1)).toMatchObject({ kind: 'chat', text: 'hey' });
  });

  it("doesn't bring up what they thought of a take that's already decided", async () => {
    const p = onTheMark();
    await onTheLine(p.id);
    useApp.getState().apply(p.id, (x) => shoot(x, 0));
    const first = project(p.id).takes[0].id;
    // They run it back before the verdict on the first one lands.
    useApp.getState().apply(p.id, (x) => shoot(x, 0));
    rig.turns = [];
    useApp.getState().apply(p.id, (x) => setTakeReview(x, first, { verdict: 'again', note: 'Chin up on this one.' }));
    await voice(300);
    await wait(8000);
    expect(rig.turns.map((t) => t.text ?? '').join(' ')).not.toContain('Chin up');
    const second = project(p.id).takes[1].id;
    useApp.getState().apply(p.id, (x) => setTakeReview(x, second, { verdict: 'keep', note: 'That look on the last bar.' }));
    await voice(300);
    await wait(8000);
    expect(rig.turns.map((t) => t.text ?? '').join(' ')).toContain('That look on the last bar.');
  });

  it('a friend filming gets their picture back for the next scene, after the verdict', async () => {
    const p = onTheMark('two');
    useApp.getState().apply(p.id, (x) => approvePhone(setCrew(x, true, 'Dre')));
    await startCallNow({ projectId: p.id, facing: 'environment' });
    useApp.getState().apply(p.id, (x) => shoot(x, 0));
    await take();
    expect(onSet(project(p.id))?.step).toBe('check');
    expect(useCall.getState().big).toBe('director');
    useApp.getState().apply(p.id, (x) => lockScene(x, 0));
    await wait(100);
    expect(onSet(project(p.id))).toMatchObject({ scene: 1, step: 'spot' });
    expect(useCall.getState()).toMatchObject({ big: 'me', facing: 'environment' });
  });
});

describe('a call that fails', () => {
  it('stops waiting for a face that never comes, and stays muted for the next try', async () => {
    void startCall({ projectId: onTheMark().id, muted: true });
    await wait(24_000);
    expect(useCall.getState().status).toBe('connecting');
    await wait(3000);
    expect(useCall.getState()).toMatchObject({ status: 'error', muted: true, error: expect.stringContaining("couldn't get on") });
    // And one that got on is never cut off by it.
    await onTheLine(onTheMark().id);
    await wait(26_000);
    expect(useCall.getState().status).toBe('live');
  });

  it('dropped in the middle, calling back is still muted; hung up, it starts fresh', async () => {
    await onTheLine(onTheMark().id);
    setMuted(true);
    emit('CONNECTION_CLOSED');
    expect(useCall.getState()).toMatchObject({ status: 'ended', end: 'dropped', muted: true });
    await onTheLine(onTheMark().id);
    setMuted(true);
    endCall();
    expect(useCall.getState()).toMatchObject({ status: 'ended', end: 'hangup', muted: false });
  });
});

describe('what the browser holds back', () => {
  it('asks for a tap when it won’t play their voice, and any tap does it', async () => {
    blocked = true;
    await startCallNow({ projectId: onTheMark().id });
    emit('AUDIO_STREAM_STARTED', new MediaStream());
    await wait(100);
    expect(useCall.getState().tapForSound).toBe(true);
    blocked = false;
    taps.forEach((tap) => tap());
    await wait(100);
    expect(useCall.getState().tapForSound).toBe(false);
  });

  it('says what it is waiting for when nobody answers the camera and mic question, and goes on without', async () => {
    const late = { audio: track('audio'), video: track('video') };
    let answer: (s: unknown) => void = () => {};
    allow = () => new Promise((resolve) => (answer = resolve));
    void startCall({});
    await wait(500);
    expect(useCall.getState().asking).toBe(false);
    await wait(2000);
    expect(useCall.getState()).toMatchObject({ status: 'connecting', asking: true });
    callModule.typeInstead();
    await wait(50);
    emit('SESSION_READY');
    await wait(100);
    expect(useCall.getState()).toMatchObject({ status: 'live', asking: false, noMic: true, typing: true });
    // Allowed too late: nothing's left on behind their back.
    answer(new MediaStream([late.audio, late.video] as never));
    await wait(50);
    expect(late.audio.stop).toHaveBeenCalled();
    expect(late.video.stop).toHaveBeenCalled();
  });
});

describe('before a hook', () => {
  const hook = () => {
    const p = setUpHook(settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false })), { from: 20 });
    useApp.setState({ projects: { [p.id]: p }, order: [p.id] });
    return p;
  };

  it('says one line and leaves it there, longer than anywhere else', async () => {
    const p = hook();
    await wait(20);
    await startCallNow({ projectId: p.id });
    await voice(300);
    await wait(1500);
    expect(rig.turns.map((t) => t.kind)).toEqual(['open']);
    await wait(40_000);
    expect(rig.turns.map((t) => t.kind)).toEqual(['open']);
    await wait(16_000);
    expect(rig.turns.map((t) => t.kind)).toEqual(['open', 'nudge']);
  });

  it('with no camera there is nobody on the line and nothing to look at: the recorder takes it from there', async () => {
    const p = hook();
    allow = async () => {
      throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
    };
    void startCall({ projectId: p.id });
    await wait(50);
    expect(useCall.getState()).toMatchObject({ status: 'off', toCamera: { id: p.id } });
    expect(rig.turns).toEqual([]);
  });

  it.each([
    ['every line is taken', new StudioError("Your director's on another set right now.", 429, 'DIRECTOR_BUSY'), "Your director's on another set, so it's you and the camera."],
    ['their time is used up', new StudioError("That's your time for now.", 402, 'FACE_SPENT'), "Your director's out of time for now, so it's you and the camera."],
    ['the face is down', new StudioError("Your director can't get on camera right now.", 502, 'NO_FACE'), "Your director couldn't get on, so it's you and the camera."],
  ])('goes straight to the camera when %s, and says so', async (_when, err, why) => {
    const p = hook();
    rig.refuse = err;
    void startCall({ projectId: p.id });
    await wait(50);
    expect(useCall.getState()).toMatchObject({ status: 'off', toCamera: { id: p.id, why }, error: undefined });
  });

  it('goes to the camera when the line drops on them, and not when they hang up', async () => {
    const p = hook();
    await startCallNow({ projectId: p.id });
    emit('CONNECTION_CLOSED');
    expect(useCall.getState()).toMatchObject({ status: 'off', toCamera: { id: p.id, why: "Nova dropped off, so it's you and the camera." } });
    useCall.setState({ toCamera: undefined });
    await startCallNow({ projectId: p.id });
    endCall();
    expect(useCall.getState().toCamera).toBeUndefined();
  });

  it('stops to say so when they have to sign in, and for any call that is not about shooting a hook', async () => {
    const p = hook();
    rig.refuse = new StudioError('Sign in to talk to your director.', 401, 'SIGN_IN');
    void startCall({ projectId: p.id });
    await wait(50);
    expect(useCall.getState()).toMatchObject({ status: 'error', fix: 'signin', toCamera: undefined });
    const full = onTheMark();
    rig.refuse = new StudioError("Your director's on another set right now.", 429, 'DIRECTOR_BUSY');
    void startCall({ projectId: full.id });
    await wait(50);
    expect(useCall.getState()).toMatchObject({ status: 'error', projectId: full.id, toCamera: undefined });
  });

  it('once they keep it, nobody comes back on over their video', async () => {
    const p = hook();
    await startCallNow({ projectId: p.id });
    pauseCall();
    expect(useCall.getState().status).toBe('paused');
    letCallGo();
    resumeCall();
    await wait(200);
    expect(useCall.getState().status).toBe('off');
  });
});

describe('somebody the director knows', () => {
  it('goes into every turn, keeps what they say about themselves, and is caught up when they hang up', async () => {
    const p = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
    useApp.setState({ projects: { [p.id]: p }, order: [p.id] });
    mind.kept.length = 0;
    mind.caughtUp = 0;
    await onTheLine(p.id);
    // The one they're on isn't something from before.
    expect(rig.known).toEqual({ name: 'Avery', videos: [], notes: [`not ${p.id}`] });
    rig.answer = () => ({ text: 'Bet.', remember: { note: 'Hates smiling on camera' } });
    say("I don't smile on camera");
    await wait(600);
    expect(mind.kept).toEqual([{ note: 'Hates smiling on camera' }]);
    endCall();
    expect(mind.caughtUp).toBe(1);
  });
});

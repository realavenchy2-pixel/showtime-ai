import { AnamEvent, createClient, type AgentAudioInputStream, type AnamClient } from '@anam-ai/js-sdk';

import { audioContext } from '@/media/audio.web';
import { offstage } from '@/media/offstage.web';

// The director who listens and talks at the same time. The voice is one line straight from this page (WebRTC): it hears
// the artist while it talks and sees their camera, so whose turn it is gets worked out over there, the way it does
// between people. It has no hands. When something should change, or needs some thought, it says so (a "delegation") and
// the app asks the director's own brain (`ask`), then hands back what to say.
//
// The face is somebody else's: it gets the voice as sound, a little at a time, and sends back the picture and the same
// sound in step with the lips. That costs about half a second. When the face isn't there, or its time is up in the
// middle of a talk, the voice goes straight to the speaker and the talk goes on.

/** As much as one note holds, a little under what the service takes (500 tokens). */
const NOTE_MAX = 1300;
/** The face takes sound like this. */
const RATE = 24_000;
/** Quieter than this isn't somebody talking. */
const FLOOR = 0.004;
/** A pause this long is the end of a stretch: the lips get to finish. Talked over, it's sooner, and they stop. */
const REST_MS = 340;
const CUT_REST_MS = 120;
/** Quiet for this long and what they said is one whole thing. */
const SAID_MS = 850;
/** Nothing more of what the artist said for this long, and that was all of it. */
const HEARD_MS = 800;
/** The face gets this long to show up before they say hello without it. */
const FACE_MS = 9000;
/** A line that's gone bad gets this long to come back. */
const BACK_MS = 6000;

export interface LiveEvents {
  /** They're on, and ready to be told what to open with. */
  on: () => void;
  /** Their picture, or that there isn't one anymore. */
  face: (stream: MediaStream | undefined) => void;
  /** More of what they're saying, and then the end of it. `cut`: the artist talked over them and they stopped. */
  words: (text: string) => void;
  done: (cut: boolean) => void;
  /** The artist started talking, or stopped. */
  hearing: (on: boolean) => void;
  /** What the artist said, whole. */
  heard: (text: string) => void;
  /** Something for the director's brain: what comes back is said out loud, their way. Nothing: there's nothing to add. */
  ask: () => Promise<string | undefined>;
  /** The call's over from their end. `why`: what they gave as the reason, for the studio. */
  ended: (why: string) => void;
}

export interface LiveLine {
  /** The artist's mic and camera. They stay the app's: turning the mic off here turns it off there. */
  mic: MediaStreamTrack;
  camera?: MediaStreamTrack;
  /** Where the voice plays. */
  speaker: HTMLAudioElement;
  /** A way in for the face, for one time. */
  face?: string;
  /** Another one, when that one ran out. */
  again: () => Promise<string>;
  /** Puts the voice on: what this page offers, and what comes back. */
  open: (sdp: string) => Promise<string>;
  /** The artist is making noise right now, by this phone's own ear. */
  loud: () => boolean;
  /** What the voice knows about the video already. */
  told?: Record<string, unknown>;
}

/** Why a call didn't happen, in as many words as they gave: the code, and what it said. */
export function whyNot(e: unknown): string {
  const it = (e ?? {}) as { name?: string; code?: unknown; status?: unknown; message?: string };
  const bits = [it.status, it.code, it.name === 'StudioError' || it.name === 'Error' ? undefined : it.name, it.message];
  return [...new Set(bits.filter((x) => x !== undefined && x !== null && x !== '').map(String))].join(' / ').slice(0, 300);
}

/** Asking again gets the same answer: nothing on the account, a key that isn't right, a model it can't use. */
export const wontHelp = (why: string) => /quota|billing|balance|invalid_api_key|not_found|permission|notallowed|\b40[0134]\b/i.test(why);

/** Collects the voice off the page's own thread, a fiftieth of a second at a time, at the rate the face takes. */
const FEED = `registerProcessor('showtime-voice', class extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / ${RATE}; this.at = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(480); this.i = 0; this.power = 0; }
  process(inputs) {
    const x = inputs[0][0];
    for (let k = 0; k < 128; k++) {
      this.sum += x ? x[k] : 0; this.n++; this.at++;
      if (this.at < this.step) continue;
      this.at -= this.step;
      const v = Math.max(-1, Math.min(1, this.sum / this.n));
      this.sum = 0; this.n = 0; this.power += v * v;
      this.out[this.i++] = v * 32767;
      if (this.i < 480) continue;
      this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(this.power / 480) }, [this.out.buffer]);
      this.out = new Int16Array(480); this.i = 0; this.power = 0;
    }
    return true;
  }
});`;

/** A note longer than one holds, in pieces that say which one they are. */
export function notePieces(name: string, value: unknown): string[] {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const parts = Math.ceil(text.length / NOTE_MAX);
  if (parts <= 1) return [`App note. ${name}: ${text}`];
  return Array.from({ length: parts }, (_, i) => `App note. ${name}, part ${i + 1} of ${parts}: ${text.slice(i * NOTE_MAX, (i + 1) * NOTE_MAX)}`);
}

/** How it runs under the hood, which nobody on a call needs. */
const NOT_THEIRS = new Set(['switch', 'keptRenders', 'toRender', 'pipeline', 'songCovered', 'autonomy']);

/** What changed about the video since they were last told, a note for each part of it. */
export function notesFor(before: Record<string, unknown> | undefined, now: Record<string, unknown> | undefined): string[] {
  if (!now) return before ? ['App note. There is no project up right now.'] : [];
  const out: string[] = [];
  /** Small ones go over together. */
  let small = '';
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(now)])) {
    const [a, b] = [JSON.stringify(before?.[key]), JSON.stringify(now[key])];
    if (a === b || NOT_THEIRS.has(key)) continue;
    // How far along a job is changes every second and nobody says it out loud.
    if (key === 'job' && before?.job && now.job && (before.job as { label?: string }).label === (now.job as { label?: string }).label) continue;
    const line = b === undefined ? `project.${key} is gone now.` : `project.${key}: ${typeof now[key] === 'string' ? now[key] : b}`;
    if (line.length > NOTE_MAX) {
      out.push(...notePieces(`project.${key}`, now[key]));
      continue;
    }
    if (small && small.length + line.length > NOTE_MAX) {
      out.push(`App note. ${small}`);
      small = '';
    }
    small += `${small ? '\n' : ''}${line}`;
  }
  return small ? [...out, `App note. ${small}`] : out;
}

export class LiveDirector {
  private pc?: RTCPeerConnection;
  private wire?: RTCDataChannel;
  private eyes?: RTCRtpSender;
  private started = false;
  private up = false;
  private gone = false;
  private told: Record<string, unknown> | undefined;
  private sent = 0;
  private off: (() => void)[] = [];
  private nodes: AudioNode[] = [];

  /** Everything that comes out of the speaker, whichever way it got there: for the clip and the meter. */
  readonly sound: MediaStream;
  private mix?: MediaStreamAudioDestinationNode;
  private straight?: MediaStreamAudioSourceNode;
  private synced?: MediaStreamAudioSourceNode;

  private anam?: AnamClient;
  private lips?: AgentAudioInputStream;
  /** The voice goes through the face. Without one it goes straight to the speaker. */
  private through = false;
  private picture?: MediaStream;
  private faceSound?: MediaStream;

  /** The stretch that's going to the face. */
  private open = false;
  private lastLoud = 0;
  private early: ArrayBuffer[] = [];
  /** Nothing they say comes out: they're watching, or were told to stop. `hushed` ends by itself when they go quiet. */
  private held = false;
  private hushed = false;
  private wasCut = false;

  private saying = false;
  private lastWord = 0;
  private hears = '';
  private lastHeard = 0;
  private asks: Promise<unknown> = Promise.resolve();
  private badAt = 0;

  constructor(
    private line: LiveLine,
    private to: LiveEvents,
  ) {
    this.told = line.told;
    try {
      this.mix = audioContext().createMediaStreamDestination();
    } catch {
      // Nothing measures sound here: the talk still works.
    }
    this.sound = this.mix?.stream ?? new MediaStream();
  }

  async connect(): Promise<void> {
    // A walk through the app stands in for the service with one of its own.
    const Line = (globalThis as { __SHOWTIME_LINE__?: typeof RTCPeerConnection }).__SHOWTIME_LINE__ ?? RTCPeerConnection;
    const pc = new Line();
    this.pc = pc;
    pc.addTrack(this.line.mic, new MediaStream([this.line.mic]));
    // Room for the camera from the start, so it can come and go without calling again.
    this.eyes = pc.addTransceiver('video', { direction: 'sendonly' }).sender;
    if (this.line.camera) void this.eyes.replaceTrack(this.line.camera).catch(() => undefined);
    const wire = pc.createDataChannel('oai-events');
    this.wire = wire;
    wire.onmessage = (e) => {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(String(e.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!this.gone) this.hear(event);
    };
    pc.ontrack = (e) => !this.gone && void this.voice(e.track);
    const timer = setInterval(() => this.tick(), 100);
    this.off.push(() => clearInterval(timer));
    if (this.line.face) void this.putFace(this.line.face);
    await pc.setLocalDescription(await pc.createOffer());
    // Every way to reach this phone goes in the one offer: there's no second one.
    await new Promise<void>((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const late = setTimeout(resolve, 3000);
      pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && (clearTimeout(late), resolve());
    });
    if (this.gone) return;
    const answer = await this.line.open(pc.localDescription?.sdp ?? '');
    if (this.gone) return;
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
  }

  // ---------- The voice, and the face it goes through ----------

  private async voice(track: MediaStreamTrack): Promise<void> {
    const stream = new MediaStream([track]);
    // Chrome only lets sound off the line be read while something's playing it.
    const player = offstage(document.createElement('audio'));
    player.muted = true;
    player.srcObject = stream;
    void player.play().catch(() => undefined);
    this.off.push(() => {
      player.srcObject = null;
      player.remove();
    });
    const ac = audioContext();
    try {
      const source = ac.createMediaStreamSource(stream);
      this.straight = source;
      const url = URL.createObjectURL(new Blob([FEED], { type: 'text/javascript' }));
      await ac.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      if (this.gone) return;
      const feed = new AudioWorkletNode(ac, 'showtime-voice', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
      feed.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => !this.gone && this.feed(e.data.pcm, e.data.level);
      const quiet = ac.createGain();
      quiet.gain.value = 0;
      source.connect(feed).connect(quiet).connect(ac.destination);
      this.nodes.push(source, feed, quiet);
    } catch (err) {
      // No way to hand it to the face: straight to the speaker, then.
      console.warn('live director', 'no feed', (err as Error)?.name);
      this.dropFace();
    }
    this.route();
  }

  /** Which way the voice gets out: through the face, or straight. */
  private route(): void {
    if (this.gone) return;
    const stream = this.through ? this.faceSound : this.straight?.mediaStream;
    if (!stream) return;
    if (this.line.speaker.srcObject !== stream) {
      this.line.speaker.srcObject = stream;
      void this.line.speaker.play().catch(() => undefined);
    }
    if (!this.mix) return;
    try {
      this.straight?.disconnect(this.mix);
    } catch {
      // It wasn't on.
    }
    this.synced?.disconnect();
    if (this.through && this.faceSound) {
      this.synced = audioContext().createMediaStreamSource(this.faceSound);
      this.synced.connect(this.mix);
    } else this.straight?.connect(this.mix);
  }

  private async putFace(token: string): Promise<void> {
    const make = (globalThis as { __SHOWTIME_FACE__?: typeof createClient }).__SHOWTIME_FACE__ ?? createClient;
    const anam = make(token, { disableInputAudio: true });
    this.anam = anam;
    const mine = () => !this.gone && this.anam === anam;
    anam.addListener(AnamEvent.VIDEO_STREAM_STARTED, (stream) => {
      if (mine()) this.picture = stream;
    });
    anam.addListener(AnamEvent.AUDIO_STREAM_STARTED, (stream) => {
      if (mine()) this.faceSound = stream;
    });
    anam.addListener(AnamEvent.SESSION_READY, () => {
      if (!mine()) return;
      this.lips = anam.createAgentAudioInputStream({ encoding: 'pcm_s16le', sampleRate: RATE, channels: 1 });
    });
    anam.addListener(AnamEvent.CONNECTION_CLOSED, () => {
      if (mine()) this.dropFace(true);
    });
    try {
      await anam.stream();
    } catch (err) {
      if (!mine()) return;
      console.warn('live director', 'no face', (err as Error)?.message);
      this.dropFace();
    }
  }

  /** The face is off. `again`: its time ran out, so it's asked back while they talk without it. */
  private dropFace(again = false): void {
    const had = this.through;
    void this.anam?.stopStreaming().catch(() => undefined);
    this.anam = undefined;
    this.lips = undefined;
    this.picture = undefined;
    this.faceSound = undefined;
    this.through = false;
    this.open = false;
    if (had) {
      this.to.face(undefined);
      this.route();
    }
    if (!again || !had) return;
    this.line.again().then(
      (token) => {
        if (!this.gone && !this.anam && token) void this.putFace(token);
      },
      (err: unknown) => console.warn('live director', 'no face again', whyNot(err)),
    );
  }

  /** A fiftieth of a second of the voice. */
  private feed(pcm: ArrayBuffer, level: number): void {
    const now = Date.now();
    const loud = level > FLOOR;
    if (this.hushed && !loud && now - this.lastLoud > REST_MS) this.hushed = false;
    if (loud) this.lastLoud = now;
    const shut = this.held || this.hushed;
    if (!this.through && this.line.speaker.muted !== shut) this.line.speaker.muted = shut;
    if (this.through && this.line.speaker.muted) this.line.speaker.muted = false;
    if (!this.through || !this.lips) return;
    if (shut) {
      if (this.open) this.stopLips();
      return;
    }
    if (!this.open) {
      if (!loud) {
        // The very start of a word is quiet: a little from before goes with it.
        this.early = [...this.early.slice(-3), pcm];
        return;
      }
      this.open = true;
      for (const x of this.early) this.lips.sendAudioChunk(x);
      this.early = [];
    }
    this.lips.sendAudioChunk(pcm);
    const rest = now - this.lastLoud;
    if (rest > CUT_REST_MS && this.line.loud()) {
      // They were talked over and stopped: what's still on its way to the lips isn't said.
      this.wasCut = true;
      this.stopLips();
    } else if (rest > REST_MS) {
      this.open = false;
      this.lips.endSequence();
    }
  }

  private stopLips(): void {
    this.open = false;
    this.lips?.endSequence();
    this.anam?.interruptPersona();
  }

  // ---------- What comes back on the line ----------

  private hear(e: Record<string, unknown>): void {
    const now = Date.now();
    if (e.type === 'session.started') this.started = true;
    else if (e.type === 'session.output_transcript.delta') {
      if (this.held || this.hushed) return;
      this.saying = true;
      this.lastWord = now;
      this.to.words(String(e.delta ?? ''));
    } else if (e.type === 'session.input_transcript.delta') {
      if (!this.hears) this.to.hearing(true);
      this.hears += String(e.delta ?? '');
      this.lastHeard = now;
    } else if (e.type === 'session.delegation.created') {
      const id = (e.delegation as { id?: string } | undefined)?.id;
      // One at a time: the next one has what the last one did to go by.
      if (id) this.asks = this.asks.then(() => this.answer(id)).catch(() => undefined);
    } else if (e.type === 'session.closed') this.end(`closed / ${String(e.reason ?? '')}`);
    else if (e.type === 'error') {
      const { code, message } = (e.error ?? {}) as { code?: string; message?: string };
      console.warn('live director', code, message);
      if (!this.started) this.end([code, message].filter(Boolean).join(' / '));
    }
  }

  private async answer(id: string): Promise<void> {
    // The words come in a beat behind the ask: wait for the end of them.
    const from = Date.now();
    while (!this.gone && Date.now() - from < 900 && (Date.now() - this.lastHeard < 260 || (!this.hears && Date.now() - from < 200))) await new Promise((r) => setTimeout(r, 60));
    if (this.gone) return;
    this.flush();
    const words = await this.to.ask().catch(() => "You couldn't get to that just now. Tell them, and have them say it one more time.");
    if (this.gone) return;
    const content = words?.trim().slice(0, NOTE_MAX);
    // Nothing to add still gets an answer, or they'd sit there waiting on it.
    this.send(content ? { type: 'session.commentary.append', delegation_id: id, content } : { type: 'session.thinking.append', delegation_id: id, content: 'That was nothing to act on. Go on with the talk.' });
  }

  /** What the artist said, handed over whole. */
  private flush(): void {
    const text = this.hears.replace(/\s+/g, ' ').trim();
    if (!this.hears) return;
    this.hears = '';
    this.to.hearing(false);
    if (text) this.to.heard(text);
  }

  private tick(): void {
    if (this.gone) return;
    const now = Date.now();
    if (!this.up && this.started) {
      const ready = !!this.lips && !!this.picture && !!this.faceSound;
      this.waited ||= now;
      if (ready || !this.anam || now - this.waited > FACE_MS) {
        this.up = true;
        if (ready) this.through = true;
        this.route();
        if (ready) this.to.face(this.picture);
        this.to.on();
      }
    } else if (this.up && !this.through && !this.open && this.lips && this.picture && this.faceSound && now - this.lastLoud > REST_MS) {
      // The face is here, late or again: it takes over between two lines.
      this.through = true;
      this.route();
      this.to.face(this.picture);
    }
    if (this.hears && now - this.lastHeard > HEARD_MS) this.flush();
    if (this.saying && !this.open && now - Math.max(this.lastWord, this.lastLoud) > SAID_MS) {
      this.saying = false;
      this.to.done(this.wasCut);
      this.wasCut = false;
    }
    const state = this.pc?.connectionState;
    if (state === 'failed') this.end('line failed');
    else if (state === 'disconnected') {
      this.badAt ||= now;
      if (now - this.badAt > BACK_MS) this.end('line lost');
    } else this.badAt = 0;
  }
  private waited = 0;

  private end(why: string): void {
    if (!this.gone) this.to.ended(why);
  }

  // ---------- What the app tells them ----------

  private send(event: Record<string, unknown>): void {
    if (this.gone || !this.started || this.wire?.readyState !== 'open') return;
    this.wire.send(JSON.stringify({ event_id: `app_${++this.sent}`, ...event }));
  }

  /** Something they should know, and don't have to talk about. */
  note(text: string): void {
    for (const content of text.startsWith('App note') ? [text] : notePieces('For you', text)) this.send({ type: 'session.thinking.append', delegation_id: null, content });
  }

  /** The video as it stands: only what changed since the last time goes over. */
  tell(project: Record<string, unknown> | undefined): void {
    const notes = notesFor(this.told, project);
    this.told = project;
    for (const n of notes) this.note(n);
  }

  /** Something worth a word from them now, said their way. */
  say(instructions: string): void {
    this.send({ type: 'session.instructions.append', delegation_id: null, content: `Say this to the artist now, in your own words. ${instructions}`.slice(0, 1900) });
  }

  /** The artist typed it. */
  typed(text: string): void {
    this.send({ type: 'session.instructions.append', delegation_id: null, content: `The artist typed this to you instead of saying it. Answer them out loud, and treat it like anything they say, delegating it when it calls for that: "${text.slice(0, 1200)}"` });
  }

  /** What they see from now on, or that there's nothing to see. */
  see(track: MediaStreamTrack | undefined): void {
    void this.eyes?.replaceTrack(track ?? null).catch(() => undefined);
    this.note(track ? 'App note. Their camera is on, and what you see from here is right now.' : 'App note. Their camera is off. What you saw is from before.');
  }

  /** Done talking, right now. */
  stop(): void {
    this.hushed = true;
    // From here it's quiet that opens it back up, not the last word.
    this.lastLoud = Date.now();
    if (this.open) this.stopLips();
  }

  /** They watch and listen without a word, until it's let go. */
  quiet(on: boolean): void {
    if (this.held === on) return;
    this.held = on;
    if (on && this.open) this.stopLips();
    this.send({ type: 'session.instructions.append', delegation_id: null, content: on ? 'The artist is showing you something. Watch and listen, and say nothing at all until the app tells you it ended.' : 'What they were showing you is over. You can talk again when they say something or the app tells you to.' });
  }

  close(): void {
    if (this.gone) return;
    this.send({ type: 'session.close' });
    this.gone = true;
    for (const f of this.off) f();
    for (const n of [...this.nodes, this.synced]) {
      try {
        n?.disconnect();
      } catch {
        // Already off.
      }
    }
    void this.anam?.stopStreaming().catch(() => undefined);
    this.line.speaker.muted = false;
    const { pc } = this;
    // A beat for the goodbye to go out, or the line runs on over there until it notices.
    setTimeout(() => pc?.close(), 250);
  }
}

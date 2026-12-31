import { createNuanceConversation, type Conversation } from '@nuancelabs/js-sdk';

// The director who listens and talks at the same time. Everything about whose turn it is happens on their end, so
// there's no line to hand over and nothing to interrupt from here: they hear the artist while they talk, the way
// anybody does. What's left for the app is to keep them told (notes), run what they ask for (tools), and say when
// something happened that's worth a word (`say`).

/** As much as one note holds, a little under what the service takes. */
const NOTE_MAX = 1800;

export interface LiveEvents {
  /** They're on, and ready to be told what to open with. */
  on: () => void;
  /** A picture or a sound is here, or a new one: the elements it's playing on have it. */
  tracks: () => void;
  /** More of what they're saying, and then the end of it. `cut`: the artist talked over them and they stopped. */
  words: (text: string) => void;
  done: (cut: boolean) => void;
  /** The artist started talking, or stopped. */
  hearing: (on: boolean) => void;
  /** What the artist said, whole. */
  heard: (text: string) => void;
  tool: (name: string, args: Record<string, unknown>) => Promise<{ out: Record<string, unknown>; reply?: boolean }>;
  /** The call's over from their end. `say`: what they want the artist told. `why`: what they gave as the reason, for the studio. */
  ended: (say?: string, why?: string) => void;
}

/** Why a call didn't happen, in as many words as they gave: what kind of end, the code, and what it said. */
export function whyNot(e: unknown): string {
  const it = (e ?? {}) as { reason?: string; endReason?: string; message?: string; error?: unknown; name?: string; code?: unknown; status?: unknown; cause?: { name?: string } };
  const from = (it.error ?? {}) as { name?: string; code?: unknown; status?: unknown };
  const bits = [it.reason, it.endReason, from.status ?? it.status, from.code ?? it.code, from.name ?? (it.reason ? undefined : it.name), it.cause?.name, it.message];
  return [...new Set(bits.filter((x) => x !== undefined && x !== null && x !== '').map(String))].join(' / ').slice(0, 300);
}

/** Asking again gets the same answer: out of minutes, papers to sign, a brief they won't run. */
export const wontHelp = (why: string) => /credits|legal|curfew|organization|start_limit|age-check|policy|too_long|persona|permission|notallowed/i.test(why);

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
  private talk: Conversation;
  private up = false;
  private gone = false;
  private told: Record<string, unknown> | undefined;
  /** Notes go one after another, in the order things happened. */
  private queue: Promise<unknown> = Promise.resolve();
  private off: (() => void)[] = [];

  constructor(
    token: string,
    private el: { voice: HTMLAudioElement; face: HTMLVideoElement; lens: HTMLVideoElement },
    private to: LiveEvents,
    want: { camera: boolean; facing: 'user' | 'environment'; seconds: number },
  ) {
    let used = false;
    // A walk through the app stands in for the service with one of its own.
    const open = (globalThis as { __SHOWTIME_LIVE__?: typeof createNuanceConversation }).__SHOWTIME_LIVE__ ?? createNuanceConversation;
    this.talk = open({
      // One way in, for one call: asked for another, there isn't one.
      token: async () => {
        if (used) throw new Error('That call is over.');
        used = true;
        return token;
      },
      visitorId: false,
      maxSessionSeconds: want.seconds,
      mediaDevices: { cameraEnabled: want.camera, cameraFacing: want.facing },
    });
    this.off.push(
      this.talk.onChange((e) => {
        if (this.gone) return;
        if (e.type === 'tracks-changed') this.attach();
        else if (e.type === 'avatar-presented') {
          this.up = true;
          this.attach();
          this.to.on();
        } else if (e.type === 'speaking-changed' && e.participant === 'user') this.to.hearing(e.isSpeaking);
        else if (e.type === 'camera-turned-off') this.attach();
        else if (e.type === 'session-ended') this.end(e.reason === 'policy-violation' || e.reason === 'age-check' ? e.message : undefined, whyNot(e));
        else if (e.type === 'state-changed' && (e.state === 'disconnected' || e.state === 'failed') && this.up) this.end(undefined, e.state);
      }),
      this.talk.onInterfaceEvent((e) => {
        if (this.gone) return;
        if (e.type === 'session.output_transcript.delta') this.to.words(String(e.delta ?? ''));
        else if (e.type === 'session.output_audio.done') this.to.done(e.reason === 'interrupted');
        // A corrected version of something that was already answered isn't a new thing to say.
        else if (e.type === 'session.input_transcript.done' && !e.replaces_event_id) this.to.heard(String(e.transcript ?? '').trim());
        else if (e.type === 'error') console.warn('live director', (e.error as { code?: string } | undefined)?.code);
      }),
      this.talk.onToolCall((call) => {
        void this.to
          .tool(call.name, call.arguments ?? {})
          .catch((err: Error) => ({ out: { error: { message: err?.message || "That didn't work." } }, reply: true }))
          .then(({ out, reply }) => (this.gone ? undefined : this.talk.sendToolResult(call.callId, out, { reply: reply ?? false })))
          .catch(() => undefined);
      }),
    );
  }

  connect(): Promise<void> {
    return this.talk.connect();
  }

  private end(say?: string, why?: string): void {
    if (this.gone) return;
    this.to.ended(say, why);
  }

  private attach(): void {
    if (this.talk.state !== 'connected') return;
    const { avatar, user } = this.talk;
    avatar.videoTrack?.attach(this.el.face);
    avatar.audioTrack?.attach(this.el.voice);
    if (user.isVideoEnabled) user.videoTrack?.attach(this.el.lens);
    this.to.tracks();
  }

  /** Their camera, while it's on. */
  get lens(): MediaStreamTrack | undefined {
    if (this.talk.state !== 'connected' || !this.talk.user.isVideoEnabled) return undefined;
    return (this.el.lens.srcObject as MediaStream | null)?.getVideoTracks()[0];
  }

  get mic(): MediaStreamTrack | undefined {
    return this.talk.state === 'connected' ? (this.talk.user.audioTrack?.mediaStreamTrack ?? undefined) : undefined;
  }

  get voice(): MediaStreamTrack | undefined {
    return this.talk.state === 'connected' ? (this.talk.avatar.audioTrack?.mediaStreamTrack ?? undefined) : undefined;
  }

  async setMic(on: boolean): Promise<void> {
    if (this.talk.state !== 'connected' || this.talk.user.isMuted === !on) return;
    await (on ? this.talk.user.unmuteAudio() : this.talk.user.muteAudio()).catch(() => undefined);
  }

  async setCamera(on: boolean, facing: 'user' | 'environment'): Promise<void> {
    if (this.talk.state !== 'connected') return;
    const { user } = this.talk;
    if (!on) await user.disableVideo();
    else {
      if (user.cameraFacing !== facing) await user.setCameraFacing(facing);
      await user.enableVideo();
    }
    this.attach();
  }

  private send(run: () => Promise<void>): void {
    this.queue = this.queue.then(() => (this.gone || !this.up ? undefined : run())).catch(() => undefined);
  }

  /** Something they should know, and don't have to talk about. */
  note(text: string): void {
    for (const piece of text.startsWith('App note') ? [text] : notePieces('For you', text)) this.send(() => this.talk.append('thinking', piece));
  }

  /** The video as it stands: only what changed since the last time goes over. */
  tell(project: Record<string, unknown> | undefined): void {
    const notes = notesFor(this.told, project);
    this.told = project;
    for (const n of notes) this.send(() => this.talk.append('thinking', n));
  }

  /** Something worth a word from them now, said their way. */
  say(instructions: string): void {
    this.send(() => this.talk.sendInterfaceEvent({ type: 'response.create', response: { instructions } }));
  }

  /** The artist typed it. */
  typed(text: string): void {
    this.send(async () => {
      await this.talk.sendInterfaceEvent({ type: 'response.item.create', item: { type: 'message', role: 'user', content: text } });
      await this.talk.sendInterfaceEvent({ type: 'response.create' });
    });
  }

  stop(): void {
    this.send(() => this.talk.sendInterfaceEvent({ type: 'session.output_audio.interrupt' }));
  }

  /** They watch and listen without a word, until it's let go. */
  quiet(on: boolean): void {
    this.send(() => this.talk.sendInterfaceEvent(on ? { type: 'session.floor.hold', seconds: 120, ends_on_speech: false, reason: 'The artist is showing you something. Watch and listen, and say nothing until it ends.' } : { type: 'session.floor.release' }));
  }

  close(): void {
    if (this.gone) return;
    this.gone = true;
    for (const f of this.off) f();
    void this.talk.disconnect().catch(() => undefined);
  }
}

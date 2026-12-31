import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { faces, Events } = vi.hoisted(() => ({
  Events: new Proxy({} as Record<string, string>, { get: (_, name) => String(name) }),
  faces: [] as { sent: number; ended: number; cut: number; gone: boolean; emit: (e: string, x?: unknown) => void }[],
}));
vi.mock('@anam-ai/js-sdk', () => ({
  AnamEvent: Events,
  createClient: () => {
    const on = new Map<string, (x?: unknown) => void>();
    const it = { sent: 0, ended: 0, cut: 0, gone: false, emit: (e: string, x?: unknown) => on.get(e)?.(x) };
    faces.push(it);
    return {
      addListener: (e: string, fn: (x?: unknown) => void) => on.set(e, fn),
      stream: async () => [],
      stopStreaming: async () => void (it.gone = true),
      interruptPersona: () => void (it.cut += 1),
      createAgentAudioInputStream: () => ({ sendAudioChunk: () => void (it.sent += 1), endSequence: () => void (it.ended += 1) }),
    };
  },
}));
const node = () => ({ connect: (x: unknown) => x, disconnect() {}, gain: { value: 1 } });
vi.mock('@/media/audio.web', () => ({
  audioContext: () => ({ destination: node(), audioWorklet: { addModule: async () => {} }, createGain: node, createMediaStreamSource: (mediaStream: unknown) => ({ ...node(), mediaStream }), createMediaStreamDestination: () => ({ ...node(), stream: { mix: true } }) }),
}));
vi.mock('@/media/offstage.web', () => ({ offstage: (x: unknown) => x }));

const { LiveDirector, notePieces, notesFor, whyNot, wontHelp } = await import('../liveDirector.web');

describe('keeping the live director told', () => {
  it('sends only what changed, a note for each part of it', () => {
    const a = { title: 'I Need', plan: { has: {} }, song: { words: ['x'] } };
    expect(notesFor(undefined, a)).toEqual(['App note. project.title: I Need\nproject.plan: {"has":{}}\nproject.song: {"words":["x"]}']);
    expect(notesFor(undefined, { a: 'x'.repeat(1000), b: 'y'.repeat(1000) })).toHaveLength(2);
    expect(notesFor(a, { ...a, switch: { model: 'z' } })).toEqual([]);
    expect(notesFor(a, { ...a })).toEqual([]);
    expect(notesFor(a, { ...a, plan: { has: { part: '0:10' } } })).toEqual(['App note. project.plan: {"has":{"part":"0:10"}}']);
    expect(notesFor(a, { title: 'I Need', plan: a.plan })).toEqual(['App note. project.song is gone now.']);
    expect(notesFor(a, undefined)).toEqual(['App note. There is no project up right now.']);
  });
  it("doesn't report a render's every percent", () => {
    expect(notesFor({ job: { label: 'Cutting', percent: 10 } }, { job: { label: 'Cutting', percent: 12 } })).toEqual([]);
  });
  it('breaks up what one note cannot hold, and loses none of it', () => {
    const long = 'a bar of the song '.repeat(300);
    const pieces = notePieces('project.song', long);
    expect(pieces.length).toBe(5);
    expect(pieces.every((x) => x.length < 1400)).toBe(true);
    expect(pieces.map((x) => x.replace(/^App note\. project\.song, part \d of 5: /, '')).join('')).toBe(long);
  });
});

describe("a call that never started", () => {
  it('keeps the reason they gave', () => {
    expect(whyNot(Object.assign(new Error('429 insufficient_quota'), { name: 'StudioError', status: 503, code: 'NO_VOICE' }))).toBe('503 / NO_VOICE / 429 insufficient_quota');
    expect(whyNot(Object.assign(new Error('no line'), { name: 'NotSupportedError' }))).toBe('NotSupportedError / no line');
    expect(whyNot(undefined)).toBe('');
  });
  it('is only tried again when that could help', () => {
    expect(wontHelp('503 / NO_VOICE / 429 insufficient_quota')).toBe(true);
    expect(wontHelp('502 / NO_VOICE / 401 invalid_api_key')).toBe(true);
    expect(wontHelp('503 / NO_VOICE / 500 server_error')).toBe(false);
    expect(wontHelp('line failed')).toBe(false);
  });
});

describe('the live line', () => {
  let port: { onmessage?: (e: unknown) => void };
  let pc: { ontrack?: (e: unknown) => void; connectionState: string; wire: { onmessage?: (e: unknown) => void; sent: Record<string, unknown>[] }; eyes: unknown[] };
  let loud = false;
  const speaker = { srcObject: null as unknown, muted: false, play: async () => {} };
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  /** This long of the voice, at this level. */
  const sound = async (ms: number, level: number) => {
    for (let t = 0; t < ms; t += 20) {
      port.onmessage?.({ data: { pcm: new ArrayBuffer(960), level } });
      await wait(20);
    }
  };
  const comes = (e: Record<string, unknown>) => pc.wire.onmessage?.({ data: JSON.stringify(e) });
  const sent = (type: string) => pc.wire.sent.filter((x) => x.type === type);
  const faceUp = () => {
    const f = faces.at(-1)!;
    f.emit('VIDEO_STREAM_STARTED', { video: faces.length });
    f.emit('AUDIO_STREAM_STARTED', { audio: faces.length });
    f.emit('SESSION_READY');
    return f;
  };
  const events = () => ({ on: vi.fn(), face: vi.fn(), words: vi.fn(), done: vi.fn(), hearing: vi.fn(), heard: vi.fn(), ask: vi.fn(async (): Promise<string | undefined> => 'Wrote it down.'), ended: vi.fn() });
  const line = async (over: Partial<ConstructorParameters<typeof LiveDirector>[0]> = {}) => {
    const to = events();
    const it = new LiveDirector({ mic: { id: 'mic' } as never, speaker: speaker as never, face: 'token', again: async () => 'token-2', open: async () => 'v=0 b', loud: () => loud, ...over }, to);
    await it.connect();
    pc.ontrack?.({ track: { id: 'voice' } });
    await wait(10);
    comes({ type: 'session.started', session: { id: 'live_1' } });
    return { it, to };
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    faces.length = 0;
    loud = false;
    Object.assign(speaker, { srcObject: null, muted: false });
    port = {};
    vi.stubGlobal('MediaStream', class { constructor(public tracks: unknown[] = []) {} });
    vi.stubGlobal('document', { createElement: () => ({ play: async () => {}, remove() {} }) });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    vi.stubGlobal('AudioWorkletNode', class { port = port; connect = (x: unknown) => x; disconnect() {} });
    vi.stubGlobal('RTCPeerConnection', class {
      iceGatheringState = 'complete';
      connectionState = 'connected';
      localDescription = { sdp: 'v=0 a' };
      wire = { readyState: 'open', sent: [] as Record<string, unknown>[], send(x: string) { this.sent.push(JSON.parse(x)); } };
      eyes: unknown[] = [];
      constructor() { pc = this as never; }
      addTrack() {}
      addTransceiver() { return { sender: { replaceTrack: async (t: unknown) => void this.eyes.push(t) } }; }
      createDataChannel() { return this.wire; }
      createOffer = async () => ({});
      setLocalDescription = async () => {};
      setRemoteDescription = async () => {};
      close() {}
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('waits for the face before hello, and says it without one when it takes too long', async () => {
    const { to } = await line();
    await wait(3000);
    expect(to.on).not.toHaveBeenCalled();
    faceUp();
    await wait(200);
    expect(to.on).toHaveBeenCalledTimes(1);
    expect(to.face).toHaveBeenCalledWith({ video: 1 });
    expect(speaker.srcObject).toEqual({ audio: 1 });
    const late = await line();
    await wait(9500);
    expect(late.to.on).toHaveBeenCalledTimes(1);
    expect(late.to.face).not.toHaveBeenCalled();
    // The face shows up after all: it takes over.
    faceUp();
    await wait(200);
    expect(late.to.face).toHaveBeenCalledWith({ video: 2 });
  });

  it('hands the face what they say and not the quiet, and lets a line finish', async () => {
    await line();
    const f = faceUp();
    await wait(200);
    await sound(400, 0);
    expect(f.sent).toBe(0);
    await sound(500, 0.1);
    expect(f.sent).toBeGreaterThanOrEqual(25);
    await sound(1000, 0);
    expect(f).toMatchObject({ ended: 1, cut: 0 });
    expect(f.sent).toBeLessThan(55);
  });

  it('stops the lips when they were talked over, before the rest of it gets said', async () => {
    const { to } = await line();
    const f = faceUp();
    await wait(200);
    comes({ type: 'session.output_transcript.delta', delta: 'So stand by the window and' });
    await sound(500, 0.1);
    loud = true;
    await sound(180, 0);
    expect(f.cut).toBe(1);
    await sound(1200, 0);
    expect(to.done).toHaveBeenCalledWith(true);
  });

  it('keeps talking when the face runs out, and takes it back between two lines', async () => {
    const { to } = await line();
    const f = faceUp();
    await wait(200);
    f.emit('CONNECTION_CLOSED');
    expect(to.face).toHaveBeenLastCalledWith(undefined);
    expect(to.ended).not.toHaveBeenCalled();
    expect((speaker.srcObject as { tracks: unknown[] }).tracks).toEqual([{ id: 'voice' }]);
    await wait(50);
    expect(faces).toHaveLength(2);
    await sound(200, 0.1);
    faceUp();
    await sound(200, 0.1);
    expect(to.face).toHaveBeenLastCalledWith(undefined);
    await sound(700, 0);
    expect(to.face).toHaveBeenLastCalledWith({ video: 2 });
  });

  it('puts what they said together, asks the brain, and hands back what to say', async () => {
    const { to } = await line({ face: undefined });
    await wait(200);
    comes({ type: 'session.input_transcript.delta', delta: 'fifteen seconds, ' });
    comes({ type: 'session.delegation.created', delegation: { id: 'item_1', type: 'client' } });
    await wait(100);
    comes({ type: 'session.input_transcript.delta', delta: 'the hook' });
    await wait(900);
    expect(to.heard).toHaveBeenCalledWith('fifteen seconds, the hook');
    expect(to.heard.mock.invocationCallOrder[0]).toBeLessThan(to.ask.mock.invocationCallOrder[0]);
    expect(sent('session.commentary.append')).toMatchObject([{ delegation_id: 'item_1', content: 'Wrote it down.' }]);
    to.ask.mockResolvedValueOnce(undefined);
    comes({ type: 'session.delegation.created', delegation: { id: 'item_2' } });
    await wait(1200);
    expect(sent('session.thinking.append').at(-1)).toMatchObject({ delegation_id: 'item_2' });
  });

  it('says nothing while they show something, and the camera comes and goes on the same line', async () => {
    const { it } = await line();
    const f = faceUp();
    await wait(200);
    it.quiet(true);
    await sound(400, 0.1);
    expect(f.sent).toBe(0);
    it.quiet(false);
    await sound(400, 0.1);
    expect(f.sent).toBeGreaterThan(10);
    it.see({ id: 'cam' } as never);
    it.see(undefined);
    expect(pc.eyes).toEqual([{ id: 'cam' }, null]);
  });

  it('gives the reason when the line goes', async () => {
    const { to } = await line();
    comes({ type: 'session.closed', reason: 'expired' });
    expect(to.ended).toHaveBeenCalledWith('closed / expired');
    const lost = await line();
    pc.connectionState = 'disconnected';
    await wait(3000);
    expect(lost.to.ended).not.toHaveBeenCalled();
    await wait(4000);
    expect(lost.to.ended).toHaveBeenCalledWith('line lost');
  });
});

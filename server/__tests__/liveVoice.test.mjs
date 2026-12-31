import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';
import { liveBrief } from '../src/claude.mjs';
import { liveVoiceFor } from '../src/liveVoice.mjs';

const ENV = { SHOWTIME_APP_KEY: 'let-me-in', OPENAI_LIVE_KEY: 'sk-live', ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an', LIVE_CAST: 'cast-1', DIRECTOR_CAST: JSON.stringify([{ name: 'Nova', avatarId: 'a1', voiceId: 'ddaddab8-019b-5518-b6f2-b8ad4921e065' }]) };
const req = (app, path, body, code = 'let-me-in') => app(new Request(`http://studio.test${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-showtime-key': code }, ...(body ? { body: JSON.stringify(body) } : {}) }));

/** The services, stood in for. `voice` answers for the voice's. */
function studio({ voice = () => Response.json({ session: { id: 'live_1' }, transport: { type: 'webrtc', sdp: 'v=0 answer' } }, { status: 201 }), faceToken = () => Response.json({ sessionToken: 'face-1' }), env = {} } = {}) {
  const sent = [];
  const fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    if (u.includes('/v1/live/sessions')) {
      sent.push({ to: 'voice', url: u, headers: init.headers, body });
      return voice(sent.filter((x) => x.to === 'voice').length);
    }
    if (u.includes('/v1/auth/session-token')) {
      sent.push({ to: 'face', body });
      return faceToken();
    }
    if (u.includes('/v1/avatars/')) return Response.json({ id: 'a1', availableVersions: ['cara-4.1-express'] });
    if (u.includes('/v1/voices/')) return Response.json({ id: 'v' });
    if (u.includes('/concurrency')) return Response.json({ limit: 1 });
    return Response.json({ data: [] });
  };
  return { sent, app: createApp({ ...ENV, ...env }, { fetch }) };
}

describe('the voice that listens and talks at once', () => {
  it('is only there for the owner, and only with a key', async () => {
    expect((await (await req(studio().app, '/v1/capabilities')).json()).liveVoice).toBe(true);
    expect((await (await req(studio({ env: { OPENAI_LIVE_KEY: '' } }).app, '/v1/capabilities')).json()).liveVoice).toBeUndefined();
    expect((await req(studio().app, '/v1/director/voice', { sdp: 'v=0 x' }, 'nope')).status).toBe(401);
  });

  it('opens the call with only the face, and says how long the face lasts apart from the talk', async () => {
    const { app, sent } = studio();
    const out = await (await req(app, '/v1/director/call', { live: true, castId: 'cast-1', project: { title: 'I Need', plan: {} } })).json();
    expect(out).toMatchObject({ live: true, sessionToken: 'face-1', name: 'Nova', seconds: 900 });
    expect(out.asks.open).toContain('The call just connected');
    expect(out.asks.event).toContain('%s');
    expect(out.asks.resume).toContain('NOT rolling');
    const { personaConfig } = sent[0].body;
    expect(personaConfig).toMatchObject({ avatarId: 'a1', enableAudioPassthrough: true, maxSessionLengthSeconds: 180 });
    expect(personaConfig.voiceId).toBeUndefined();
    expect(personaConfig.llmId).toBeUndefined();
  });

  it('still opens when there is no face to be had', async () => {
    const { app } = studio({ faceToken: () => Response.json({ message: 'No minutes left' }, { status: 402 }) });
    const res = await req(app, '/v1/director/call', { live: true, castId: 'cast-1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ live: true, sessionToken: '', name: 'Nova' });
  });

  it('leaves everybody else, and the usual call, the way they were', async () => {
    const others = await (await req(studio({ env: { LIVE_CAST: '' } }).app, '/v1/director/call', { live: true, castId: 'cast-1' })).json();
    expect(others.live).toBeUndefined();
    const { app, sent } = studio();
    const out = await (await req(app, '/v1/director/call', { castId: 'cast-1' })).json();
    expect(out.live).toBeUndefined();
    expect(sent[0].body.personaConfig).toMatchObject({ llmId: 'CUSTOMER_CLIENT_V1' });
  });

  it("puts the voice on with this video in its brief, and hands back only the answer", async () => {
    const { app, sent } = studio();
    const res = await req(app, '/v1/director/voice', { callId: 'c', castId: 'cast-1', sdp: 'v=0 offer', project: { title: 'I Need', plan: { has: {} } }, history: [{ from: 'user', text: 'by the window' }] });
    expect(await res.json()).toEqual({ sdp: 'v=0 answer' });
    const { body, headers } = sent.find((x) => x.to === 'voice');
    expect(headers.authorization).toBe('Bearer sk-live');
    expect(body.transport).toEqual({ type: 'webrtc', sdp: 'v=0 offer' });
    expect(body.session).toMatchObject({ model: 'gpt-live-1.2', delegation: { type: 'client' }, audio: { output: { voice: 'gleam' } } });
    expect(body.session.instructions).toContain('I Need');
    expect(body.session.instructions).toContain('Artist: by the window');
    expect((await req(app, '/v1/director/voice', { sdp: 'hello' })).status).toBe(400);
  });

  it('gets on with the plain setup when a voice is refused, and says why when it is the account', async () => {
    const one = studio({ voice: (n) => (n === 1 ? Response.json({ error: { code: 'invalid_value' } }, { status: 400 }) : Response.json({ transport: { sdp: 'v=0 b' } }, { status: 201 })) });
    expect(await (await req(one.app, '/v1/director/voice', { sdp: 'v=0 o' })).json()).toEqual({ sdp: 'v=0 b' });
    expect(one.sent.at(-1).body.session.audio).toBeUndefined();
    const broke = studio({ voice: () => Response.json({ error: { code: 'insufficient_quota', message: 'You exceeded your quota' } }, { status: 429 }) });
    const res = await req(broke.app, '/v1/director/voice', { sdp: 'v=0 o' });
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toBe('429 insufficient_quota');
  });

  it('hands the face back in the middle of a call', async () => {
    expect(await (await req(studio().app, '/v1/director/face', { callId: 'c', castId: 'cast-1' })).json()).toEqual({ sessionToken: 'face-1' });
  });
});

describe('what the voice goes by', () => {
  it('has no tools, so it says when to hand something off, and never talks about it', () => {
    const brief = liveBrief({ project: { plan: {} } });
    for (const part of ['# Backchannel policy', '# Interruption policy', '# Delegation policy']) expect(brief).toContain(part);
    expect(brief).not.toMatch(/write_plan|run_the_set|change_video|spot_good/);
  });
  it('fits, with a big video in it', () => {
    // Up to 16,384 tokens, and a token of JSON is about three characters.
    expect(liveBrief({ project: { x: 'y'.repeat(200_000), hook: true, onSet: {} } }).length).toBeLessThan(46_000);
  });
  it('sounds like who they are', () => {
    expect(liveVoiceFor({ id: 'nova' })).toBe('marin');
    expect(liveVoiceFor({ low: true })).toBe('meridian');
    expect(liveVoiceFor()).toBe('gleam');
  });
});

import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.mjs';
import { createPurse } from '../src/purse.mjs';
import { wav } from './wav.mjs';

const LOCKED = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.' }, { status: 403 });
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('noticing the account is empty', () => {
  it('goes by what it says to a job, and a yes ends it', async () => {
    let answer = LOCKED;
    const flags = { up: new Set(), get: async (n) => flags.up.has(n), set: async (n, on) => void (on ? flags.up.add(n) : flags.up.delete(n)) };
    const purse = createPurse({ fetch: async () => answer(), flags });
    expect(purse.dry()).toBe(false);
    const res = await purse.fetch('https://queue.fal.run/meta/muse-video-2/text-to-video', { method: 'POST' });
    // Whoever asked still gets the answer, all of it.
    expect((await res.json()).detail).toContain('Exhausted');
    expect(purse.dry()).toBe(true);
    expect([...flags.up]).toEqual(['fal-dry']);
    // An old job's status is free, so it says nothing about money.
    answer = () => Response.json({ status: 'COMPLETED' });
    await purse.fetch('https://queue.fal.run/x/requests/1/status');
    expect(purse.dry()).toBe(true);
    await purse.fetch('https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2', { method: 'POST' });
    expect(purse.dry()).toBe(false);
    expect(flags.up.size).toBe(0);
  });

  it("isn't fooled by anything else going wrong", async () => {
    for (const [url, answer] of [
      ['https://queue.fal.run/a', () => Response.json({ detail: 'Rate limited, slow down.' }, { status: 429 })],
      ['https://queue.fal.run/a', () => Response.json({ detail: 'No such key.' }, { status: 401 })],
      ['https://api.openai.com/v1/x', LOCKED],
      ['https://rest.fal.ai/storage/upload/initiate', LOCKED],
    ]) {
      const purse = createPurse({ fetch: async () => answer() });
      await purse.fetch(url, { method: 'POST' });
      expect(purse.dry()).toBe(false);
    }
  });

  it('knows when the director has nothing to think with, and a new key starts over', async () => {
    let answer = () => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 });
    const flags = { up: new Set(), get: async (n) => flags.up.has(n), set: async (n, on) => void (on ? flags.up.add(n) : flags.up.delete(n)) };
    const purse = createPurse({ fetch: async () => answer(), brain: 'aaaa', flags });
    const think = (p) => p.fetch('https://api.anthropic.com/v1/messages', { method: 'POST' });
    expect((await think(purse)).status).toBe(401);
    expect([purse.blank(), purse.dry()]).toEqual([true, false]);
    // Another copy of the server knows too. One with another key doesn't hold it against it.
    for (const [brain, blank] of [['aaaa', true], ['bbbb', false]]) {
      const other = createPurse({ fetch: async () => answer(), brain, flags });
      await other.look();
      expect(other.blank()).toBe(blank);
    }
    answer = () => Response.json({ content: [] });
    await think(purse);
    expect(purse.blank()).toBe(false);
    expect(flags.up.size).toBe(0);
    // Out of money is out. Busy, or something it was asked wrong, isn't.
    for (const [status, message, blank] of [[400, 'Your credit balance is too low to access the Anthropic API.', true], [400, 'max_tokens: must be greater', false], [429, 'rate limited', false], [529, 'Overloaded', false], [500, 'invalid x-api-key', false]]) {
      const p = createPurse({ fetch: async () => Response.json({ error: { message } }, { status }) });
      await think(p);
      expect(p.blank()).toBe(blank);
    }
  });

  it('asks the others now and then', async () => {
    let up = false;
    const purse = createPurse({ fetch: async () => LOCKED(), flags: { get: async () => up, set: async () => {} } });
    expect(await purse.look()).toBe(false);
    up = true;
    expect(await purse.look()).toBe(false);
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    expect(await purse.look()).toBe(true);
    vi.useRealTimers();
  });
});

describe('a studio with nothing left on it', () => {
  const HEARD = { lines: [{ start: 1, text: 'came up from nothing' }] };
  let db, empty;
  const studio = () =>
    createApp({ SHOWTIME_APP_KEY: 'owner-code', GEMINI_API_KEY: 'g', FAL_KEY: 'f', ANTHROPIC_API_KEY: 'c' }, {
      sql: async (text, params) => (await db.query(text, params)).rows,
      sounds: async () => undefined,
      fetch: async (url) => {
        const u = String(url);
        if (u.includes('fal.run')) return empty ? LOCKED() : Response.json({ words: [{ text: 'Came', start: 1, end: 1.2, type: 'word' }, { text: 'up', start: 1.2, end: 1.4, type: 'word' }] });
        if (u.includes('generativelanguage')) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(HEARD) }] } }] });
        return Response.json({ error: { message: 'no' } }, { status: 500 });
      },
    });
  const get = async (app, path) => (await app(new Request(`https://www.showtimeai.app/api${path}`, { headers: { 'x-showtime-key': 'owner-code' } }))).json();
  const hear = (app) => app(new Request('https://www.showtimeai.app/api/v1/song/words', { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-real-ip': '1.1.1.1' }, body: wav(4) }));
  beforeEach(async () => {
    db = new PGlite();
    empty = false;
  });

  it("only offers what it can make, on every copy of it, and it's all back with the first new hook after it's paid", async () => {
    const app = studio();
    expect(await get(app, '/v1/capabilities')).toMatchObject({ broll: ['muse', 'h3', 'omni'], sfx: true, fill: true, upscale: ['clean', 'detail'], anime: true });
    expect(await get(app, '/v1/account/options')).toMatchObject({ anime: true, bigger: true });

    empty = true;
    // The words still come: somebody else heard them.
    expect((await (await hear(app)).json()).lines).toHaveLength(1);
    // Another copy of the server, that never asked for anything itself.
    const other = studio();
    for (const one of [app, other]) {
      expect(await get(one, '/v1/capabilities')).toMatchObject({ broll: ['omni'], sfx: false, fill: false, upscale: [], anime: false, songRead: { listen: true }, director: { moving: false } });
      expect(await get(one, '/v1/account/options')).toMatchObject({ anime: false, bigger: false });
    }

    empty = false;
    await hear(other);
    expect(await get(studio(), '/v1/capabilities')).toMatchObject({ broll: ['muse', 'h3', 'omni'], anime: true, upscale: ['clean', 'detail'] });
  });

  it("doesn't offer a talk with a director who can't think, and does again with the first hook after", async () => {
    let key = 'bad';
    const make = () =>
      createApp({ SHOWTIME_APP_KEY: 'owner-code', GEMINI_API_KEY: 'g', FAL_KEY: 'f', ANAM_API_KEY: 'a', ANTHROPIC_API_KEY: 'c' }, {
        sql: async (text, params) => (await db.query(text, params)).rows,
        sounds: async () => undefined,
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('anthropic')) return key === 'bad' ? Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }) : Response.json({ content: [{ type: 'text', text: '{"lines":[]}' }], stop_reason: 'end_turn', usage: {} });
          if (u.includes('generativelanguage')) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(HEARD) }] } }] });
          return Response.json({ error: { message: 'no' } }, { status: 500 });
        },
      });
    const app = make();
    expect(await get(app, '/v1/account/options')).toMatchObject({ talk: true });
    // The words of a hook still come. It's just nobody there to go over them.
    expect((await (await hear(app)).json()).lines).toHaveLength(1);
    expect(await get(app, '/v1/account/options')).toMatchObject({ talk: false, anime: false });
    expect((await get(app, '/v1/capabilities')).director).toBeNull();
    key = 'good';
    await hear(app);
    expect(await get(make(), '/v1/account/options')).toMatchObject({ talk: true });
    expect((await get(app, '/v1/capabilities')).director).toMatchObject({ face: true });
  });

  it('listens to a whole song that comes along in the request, and puts it nowhere', async () => {
    empty = true;
    const app = studio();
    const send = (body, type = 'audio/wav', query = '?videos=0') => app(new Request(`https://www.showtimeai.app/api/v1/song/read${query}`, { method: 'POST', headers: { 'content-type': type, 'x-showtime-key': 'owner-code', 'x-showtime-song': encodeURIComponent('Big Keefing') }, body }));
    const res = await send(wav(20));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ energyLevel: 'medium', similar: [] });
    expect((await send(new Uint8Array(200))).status).toBe(400);
    expect((await send(new Uint8Array(4.5 * 1024 * 1024))).status).toBe(413);
  });
});

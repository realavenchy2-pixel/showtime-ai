import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';
import { LIVE_BRIEF, LIVE_HOW, LIVE_TOOLS, readTool } from '../src/claude.mjs';

const ENV = { SHOWTIME_APP_KEY: 'let-me-in', NUANCE_API_KEY: 'nk_x', LIVE_DIRECTOR: 'on', ANTHROPIC_API_KEY: 'ak' };
const req = (app, path, body, code = 'let-me-in') => app(new Request(`http://studio.test${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-showtime-key': code }, ...(body ? { body: JSON.stringify(body) } : {}) }));

describe('the director who listens and talks at once', () => {
  it('goes over with the same brief and tools every call, inside what the service takes', async () => {
    const sent = [];
    const fetch = async (url, init) => (String(url).includes('session-tokens') ? (sent.push({ url: String(url), init, body: JSON.parse(init.body) }), Response.json({ token: 'st_1', warnings: [] })) : Response.json({}));
    const app = createApp(ENV, { fetch });
    const res = await req(app, '/v1/director/call', { castId: 'live-nova', project: { title: 'I Need', plan: {} }, known: { name: 'Avery' } });
    const out = await res.json();
    expect(out).toMatchObject({ live: true, sessionToken: 'st_1', name: 'Nova Live', castId: 'live-nova' });
    expect(out.asks.open).toContain('The call just connected');
    expect(out.asks.event).toContain('%s');
    await req(app, '/v1/director/call', { castId: 'live-nova', project: { title: 'Another' } });
    expect(sent[0].url).toBe('https://api.nuancelabs.ai/session-tokens');
    expect(sent[0].init.headers.authorization).toBe('Bearer nk_x');
    expect(sent[0].body.personality).toEqual(sent[1].body.personality);
    expect(sent[0].body.interface_setup).toEqual(sent[1].body.interface_setup);
    expect(LIVE_BRIEF.length).toBeLessThan(20_000);
    expect(LIVE_HOW.length).toBeLessThan(65_000);
    expect(LIVE_TOOLS.length).toBeLessThanOrEqual(16);
    for (const t of LIVE_TOOLS) {
      expect(t.description.length).toBeLessThan(2000);
      expect(JSON.stringify(t.input_schema).length).toBeLessThan(16_000);
    }
  });

  it('is only there for the owner, and only with a key', async () => {
    const on = createApp(ENV, { fetch: async () => Response.json({}) });
    expect((await (await req(on, '/v1/capabilities')).json()).liveDirector).toEqual({ id: 'live-nova', name: 'Nova Live' });
    const off = createApp({ ...ENV, NUANCE_API_KEY: '' }, { fetch: async () => Response.json({}) });
    expect((await (await req(off, '/v1/capabilities')).json()).liveDirector).toBeUndefined();
    // A key on its own doesn't put them on.
    const shut = createApp({ ...ENV, LIVE_DIRECTOR: undefined }, { fetch: async () => Response.json({}) });
    expect((await (await req(shut, '/v1/capabilities')).json()).liveDirector).toBeUndefined();
    expect((await req(on, '/v1/director/call', { castId: 'live-nova' }, 'nope')).status).toBe(401);
  });

  it("says she's busy when the service is full, and names nobody", async () => {
    const app = createApp(ENV, { fetch: async () => Response.json({ code: 'capacity_unavailable', detail: 'Nuance is full' }, { status: 429 }) });
    const res = await req(app, '/v1/director/call', { castId: 'live-nova' });
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/nuance/i);
  });

  it('reads a tool the same way the other directors are read', async () => {
    expect(readTool('write_plan', { part: 'snippet', from: 10.6, seconds: 15, nonsense: 1 })).toEqual({ commands: [], plan: { part: 'snippet', from: 10.6, seconds: 15 } });
    expect(readTool('run_the_set', { call: 'fire_everyone' })).toEqual({ commands: [] });
    expect(readTool('change_video', { commands: [{ type: 'setPart', from: 72 }] }).commands).toEqual([{ type: 'setPart', from: 72 }]);
    expect(readTool('nothing', null)).toEqual({ commands: [] });
  });
});

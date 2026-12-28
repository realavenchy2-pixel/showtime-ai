import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';
import { cleanPlan, talk, toolsFor } from '../src/claude.mjs';
import { cleanWatch, looksFor, MOST_FRAMES, watchLink } from '../src/watch.mjs';

// A video the artist shows their director: a link watched where it is, or frames of a clip. What gets asked,
// what comes back to the app, and what the director does with it on a call.

const ENV = { SHOWTIME_APP_KEY: 'owner-code', GOOGLE_CLIENT_ID: 'gid', ANTHROPIC_API_KEY: 'ak', GEMINI_API_KEY: 'g' };
const JPEG = `data:image/jpeg;base64,${btoa('a frame')}`;
const LINK = 'https://youtu.be/dQw4w9WgXcQ?si=abc';
const SEEN = {
  saw: ['It opens on a slow walk to the camera', 'One take, no cuts till the hook'],
  hits: 'Nobody cuts away from him.',
  picks: [
    { label: 'One take, no cuts.', why: 'You walk your hallway and never look away.' },
    { label: 'one take, no cuts', why: 'Again' },
    { label: 'Red light behind you', why: 'A lamp and a red shirt.' },
  ],
};
const PROJECT = { title: 'Mine', song: { title: 'Broke Lil B' }, songRead: { genres: ['Drill'], moods: ['dark'], themes: ['Coming up from nothing'] }, backgrounds: 'real', scout: { spots: [{ name: 'Basement' }, { name: 'Back porch' }] } };

let app, watched, looked, oembed, gemini, claude, stored, slots, files;
const CLIP = 'https://v3.fal.media/files/a/clip.mp4';

async function fetchFake(url, init = {}) {
  const u = String(url);
  if (u.startsWith('https://oauth2.googleapis.com/')) return Response.json({ aud: 'gid', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: 'a@example.com', email_verified: 'true', sub: 'a' });
  if (u.includes('youtube.com/oembed')) return oembed(u);
  if (u.includes('/storage/upload/initiate')) {
    slots.push({ headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({ upload_url: 'https://up.fal.media/slot', file_url: CLIP });
  }
  if (u.startsWith('https://v3.fal.media/')) return stored();
  if (u.includes('generativelanguage') && u.includes('/files')) return files(u, init);
  if (u.includes('generativelanguage')) {
    watched.push({ model: /models\/([^:]+):/.exec(u)[1], ...JSON.parse(init.body) });
    return gemini(watched.length);
  }
  if (u.includes('api.anthropic.com')) {
    looked.push(JSON.parse(init.body));
    return Response.json({ content: [{ type: 'text', text: JSON.stringify(claude()) }], stop_reason: 'end_turn', usage: { input_tokens: 9000, output_tokens: 400 } });
  }
  return new Response('no', { status: 404 });
}
const said = (out) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
const watch = (body, who = { 'x-showtime-key': 'owner-code' }) =>
  app(new Request('https://x.app/api/v1/director/watch', { method: 'POST', headers: { 'content-type': 'application/json', ...who }, body: JSON.stringify({ project: PROJECT, ...body }) }));

beforeEach(() => {
  [watched, looked, slots] = [[], [], []];
  stored = () => new Response('a small clip', { headers: { 'content-type': 'video/quicktime' } });
  files = () => new Response('no', { status: 500 });
  oembed = () => Response.json({ title: 'Night Drive (Official Video)', author_name: 'Somebody' });
  gemini = () => said(SEEN);
  claude = () => SEEN;
  app = createApp(ENV, { fetch: fetchFake });
});

describe('a link', () => {
  it('is watched where it is, the first few minutes of it, for this song and where they shoot', async () => {
    const res = await watch({ url: LINK, said: 'I love how nobody cuts' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      plays: true,
      title: 'Night Drive (Official Video)',
      by: 'Somebody',
      saw: SEEN.saw,
      hits: SEEN.hits,
      picks: [SEEN.picks[0], SEEN.picks[2]].map((x) => ({ ...x, label: x.label.replace(/\.$/, '') })),
    });
    const [{ contents, generationConfig }] = watched;
    expect(contents[0].parts[0]).toEqual({ file_data: { file_uri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, video_metadata: { start_offset: '0s', end_offset: '240s', fps: 2 } });
    expect(generationConfig).toMatchObject({ responseMimeType: 'application/json', mediaResolution: 'MEDIA_RESOLUTION_LOW' });
    const brief = contents[0].parts[1].text;
    for (const bit of ['Broke Lil B', 'Coming up from nothing', 'Basement, Back porch', 'I love how nobody cuts', 'Never its story, its exact shots', 'never repeat its lyrics']) expect(brief).toContain(bit);
    expect(brief).not.toMatch(/undefined|\[object|frames of it/);
  });

  it('asked in a way the watcher does not take, it gets the whole thing instead', async () => {
    gemini = (n) => (n < 3 ? Response.json({ error: { message: 'Invalid end_offset' } }, { status: 400 }) : said(SEEN));
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(watched.at(-1).contents[0].parts[0]).toEqual({ file_data: { file_uri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } });
    expect(watched.at(-1).generationConfig).toEqual({ responseMimeType: 'application/json' });
  });

  it("from somewhere the director can't go says how to show it anyway, before anything is asked", async () => {
    for (const url of ['https://www.instagram.com/share/HzaH0oKfu', 'https://example.com/v.mp4', 'https://169.254.169.254/latest', 'nope', '', null]) {
      const res = await watch({ url });
      expect(res.status, String(url)).toBe(415);
      expect((await res.json()).error).toMatchObject({ code: 'CANT_WATCH', message: expect.stringMatching(/Save the video or screen record it/) });
    }
    expect(watched).toHaveLength(0);
  });

  it("that's gone says so, and one that only won't play elsewhere is still watched", async () => {
    oembed = () => new Response('Not Found', { status: 404 });
    const gone = await watch({ url: LINK });
    expect(gone.status).toBe(404);
    expect((await gone.json()).error.message).toMatch(/private or gone/);
    expect(watched).toHaveLength(0);
    oembed = () => new Response('Unauthorized', { status: 401 });
    expect(await (await watch({ url: LINK })).json()).toMatchObject({ plays: false, saw: SEEN.saw });
    // Not knowing what it's called never stops it.
    oembed = () => {
      throw new Error('offline');
    };
    expect(await (await watch({ url: LINK })).json()).toMatchObject({ plays: true, hits: SEEN.hits });
  });

  it('nobody made out is said plainly, in words that name nobody', async () => {
    gemini = () => said({ saw: [], hits: '', picks: [] });
    const res = await watch({ url: LINK });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatchObject({ code: 'NO_ANSWER' });
    gemini = () => Response.json({ error: { message: 'Gemini 3.8 is overloaded' } }, { status: 503 });
    expect((await (await watch({ url: LINK })).json()).error.message).not.toMatch(/gemini/i);
  });
});

describe('a clip that went up whole', () => {
  const big = () => new Response(Buffer.alloc(14 * 1024 * 1024), { headers: { 'content-type': 'video/mp4' } });
  beforeEach(() => {
    app = createApp({ ...ENV, FAL_KEY: 'f' }, { fetch: fetchFake });
  });

  it('gets a slot of its own in storage that is gone within the hour', async () => {
    const ask = (body) => app(new Request('https://x.app/api/v1/director/watch/upload', { method: 'POST', headers: { 'content-type': 'application/json', 'x-showtime-key': 'owner-code' }, body: JSON.stringify(body) }));
    expect(await (await ask({ filename: 'clip.mov', contentType: 'video/quicktime' })).json()).toEqual({ uploadUrl: 'https://up.fal.media/slot', fileUrl: CLIP });
    expect(slots[0].body).toMatchObject({ content_type: 'video/quicktime' });
    expect(JSON.parse(slots[0].headers['x-fal-object-lifecycle'])).toEqual({ expiration_duration_seconds: 3600 });
    expect((await ask({ filename: 'clip.exe', contentType: 'video/mp4' })).status).toBe(400);
  });

  it('is watched moving, with its sound, a few looks a second', async () => {
    const res = await watch({ clipUrl: CLIP, mime: 'video/quicktime', seconds: 31, said: 'the light' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ saw: SEEN.saw, hits: SEEN.hits });
    const [part, brief] = watched[0].contents[0].parts;
    expect(part.inline_data).toEqual({ mime_type: 'video/quicktime', data: Buffer.from('a small clip').toString('base64') });
    expect(part.video_metadata).toEqual({ fps: 4 });
    expect(watched[0].generationConfig.mediaResolution).toBe('MEDIA_RESOLUTION_LOW');
    // It's the video itself: it can say how it sounds, and nothing about stills.
    expect(brief.text).toMatch(/listen to how it moves with the music/);
    expect(brief.text).toMatch(/they said: "the light"/);
    expect(brief.text).not.toMatch(/frames of it|glare/);
    expect(looked).toHaveLength(0);
    // Off another screen, it looks past the glare. A long one is only watched for as long as a link is.
    await watch({ clipUrl: CLIP, seconds: 900, filmed: true });
    expect(watched[1].contents[0].parts[1].text).toMatch(/filmed it off another screen/);
    expect(watched[1].contents[0].parts[0].video_metadata).toEqual({ fps: 2, start_offset: '0s', end_offset: '240s' });
    expect(looksFor(undefined)).toBe(2);
  });

  it('too big for one request, it goes over as a file, and that is taken down whatever happens', async () => {
    stored = big;
    const steps = [];
    let looks = 0;
    files = (u, init) => {
      steps.push(`${init.method ?? 'GET'} ${new URL(u).pathname}`);
      expect(u).not.toContain('key=');
      if (init.headers['x-goog-upload-command'] === 'start') return new Response('{}', { headers: { 'x-goog-upload-url': 'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=1' } });
      if (init.headers['x-goog-upload-command']) return Response.json({ file: { name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', state: 'PROCESSING' } });
      if (init.method === 'DELETE') return new Response('{}');
      return Response.json({ name: 'files/abc', state: ++looks > 1 ? 'ACTIVE' : 'PROCESSING' });
    };
    app = createApp({ ...ENV, FAL_KEY: 'f', WATCH_POLL_MS: '1' }, { fetch: fetchFake });
    expect((await watch({ clipUrl: CLIP, mime: 'video/mp4', seconds: 40 })).status).toBe(200);
    expect(watched[0].contents[0].parts[0].file_data).toEqual({ mime_type: 'video/mp4', file_uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc' });
    expect(steps).toEqual(['POST /upload/v1beta/files', 'POST /upload/v1beta/files', 'GET /v1beta/files/abc', 'GET /v1beta/files/abc', 'DELETE /v1beta/files/abc']);
    steps.length = 0;
    gemini = () => Response.json({ error: { message: 'no' } }, { status: 500 });
    expect((await watch({ clipUrl: CLIP, seconds: 40 })).status).toBe(500);
    expect(steps.at(-1)).toBe('DELETE /v1beta/files/abc');
  });

  it('only opens what the app put up, and says when it is too big', async () => {
    const from = async (clipUrl) => (await watch({ clipUrl })).status;
    expect(await from('https://evil.example.com/clip.mp4')).toBe(400);
    expect(await from('http://169.254.169.254/latest')).toBe(400);
    expect(await from('not a link')).toBe(400);
    stored = () => new Response('x', { headers: { 'content-length': String(101 * 1024 * 1024) } });
    const res = await watch({ clipUrl: CLIP });
    expect(res.status).toBe(413);
    expect((await res.json()).error.message).toMatch(/too big to watch/);
    expect(watched).toHaveLength(0);
  });
});

describe('a clip that came as stills', () => {
  it('is looked at in pairs of frames, with no word about how it sounds', async () => {
    const res = await watch({ images: Array(MOST_FRAMES + 4).fill(JPEG), seconds: 31.4 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saw: SEEN.saw, hits: SEEN.hits, picks: expect.any(Array) });
    const { content } = looked[0].messages[0];
    expect(content.filter((x) => x.type === 'image')).toHaveLength(MOST_FRAMES);
    expect(content.at(-1).text).toMatch(/16 frames of it, in order, across 31 seconds\. They come in pairs/);
    expect(content.at(-1).text).toMatch(/say nothing about the sound/);
    expect(looked[0].output_config.format.schema.required).toEqual(['saw', 'hits', 'picks']);
    expect(watched).toHaveLength(0);
  });

  it('that never came through is asked for again', async () => {
    const res = await watch({ images: [JPEG] });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('NO_FRAMES');
    expect(looked).toHaveLength(0);
  });

  it("comes out of an artist's time with their director, and costs nothing when it isn't made out", async () => {
    const pg = new PGlite();
    const db = async (text, params) => (await pg.query(text, params)).rows;
    app = createApp(ENV, { sql: db, fetch: fetchFake });
    const { session } = await (await app(new Request('https://x.app/api/v1/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: 'a@example.com' }) }))).json();
    const talked = async () => Number((await db(`SELECT coalesce(sum(usd), 0)::float AS s FROM budgets WHERE key LIKE 'talk:%'`))[0].s);
    const mine = { authorization: `Bearer ${session}` };
    expect((await watch({ images: [JPEG, JPEG] }, mine)).status).toBe(200);
    // What the look took: 9,000 tokens in and 400 out, on the smart one.
    expect(await talked()).toBeCloseTo((9000 * 4 + 400 * 20) / 1e6, 5);
    const before = await talked();
    gemini = () => Response.json({ error: { message: 'no' } }, { status: 500 });
    expect((await watch({ url: LINK }, mine)).status).toBe(500);
    expect(await talked()).toBeCloseTo(before, 6);
    expect((await watch({ url: LINK }, {})).status).toBe(401);
  }, 20_000);
});

describe('what this studio can watch', () => {
  it('is a clip wherever there is a director, and a link where somebody can go in', async () => {
    const caps = async () => (await (await app(new Request('https://x.app/api/v1/capabilities', { headers: { 'x-showtime-key': 'owner-code' } }))).json()).director;
    expect(await caps()).toMatchObject({ watches: true, links: true, moving: false });
    app = createApp({ ...ENV, FAL_KEY: 'f' }, { fetch: fetchFake });
    expect(await caps()).toMatchObject({ moving: true });
    app = createApp({ ...ENV, GEMINI_API_KEY: undefined }, { fetch: fetchFake });
    expect(await caps()).toMatchObject({ watches: true, links: false });
    expect((await watch({ url: LINK })).status).toBe(501);
  });
});

describe('kept to what fits', () => {
  it('drops doubles, empties and anything that is not words', () => {
    expect(cleanWatch({ saw: ['a', 4, ' ', 'b'], hits: 3, picks: [{ label: ' One   take. ' }, { label: 'ONE TAKE' }, {}, { why: 'x' }, 'y'] })).toEqual({ saw: ['a', 'b'], hits: '', picks: [{ label: 'One take', why: '' }] });
    expect(cleanWatch({ saw: ['a'], picks: [] })).toBeUndefined();
    expect(cleanWatch(undefined)).toBeUndefined();
    expect(cleanWatch({ saw: Array(20).fill(0).map((_, i) => `line ${i}`), picks: Array(20).fill(0).map((_, i) => ({ label: `pick ${i} ${'x'.repeat(80)}`, why: 'y'.repeat(400) })) })).toMatchObject({ saw: { length: 5 }, picks: { length: 5 } });
    expect(watchLink('https://www.youtube.com/watch?v=short')).toBeUndefined();
  });
});

describe('on the call', () => {
  const stream = (words) => {
    const events = [
      { type: 'message_start', message: { usage: { input_tokens: 5 } } },
      { type: 'content_block_start', content_block: { type: 'text' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: words } },
      { type: 'content_block_stop' },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    ];
    return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 });
  };
  const turn = async (kind, project) => {
    let sent;
    const out = [];
    for await (const piece of talk({ apiKey: 'ak', fetch: async (_, init) => ((sent = JSON.parse(init.body)), stream('Okay, I see it. ')) }, { kind, project })) out.push(piece);
    return { sent, out, text: sent.messages[0].content.at(-1).text };
  };
  const planning = { plan: { has: {}, stillToAsk: [] }, shown: { from: 'link', title: 'Night Drive', saw: SEEN.saw, hits: SEEN.hits, offered: ['One take, no cuts'] } };

  it('says a word while it plays, then what it saw, and neither one touches the plan', async () => {
    const while_ = await turn('showing', { ...planning, shown: { watching: true } });
    expect(while_.text).toMatch(/what is it about this one that got them/);
    expect(while_.sent.tools).toBeUndefined();
    const after = await turn('shown', planning);
    expect(after.text).toMatch(/how one thing from it could live in THEIR video/);
    expect(after.text).toContain('Night Drive');
    expect(after.sent.tools).toBeUndefined();
    expect(after.out[0].text).toMatch(/^Okay, I see it\./);
  });

  it('writes down what they want from it as they say it', async () => {
    const chat = await turn('chat', planning);
    const tool = chat.sent.tools.find((t) => t.name === 'write_plan');
    expect(tool.input_schema.properties.feel.type).toBe('array');
    expect(chat.text).toMatch(/project\.shown is one they showed you/);
    expect(chat.text).toMatch(/never the same shots, places or story/);
    expect(toolsFor({ onSet: {} }, 'chat').map((t) => t.name)).not.toContain('write_plan');
    expect(cleanPlan({ feel: [' One take,  no cuts ', 4, '', 'x'.repeat(90)] })).toEqual({ feel: ['One take, no cuts', 'x'.repeat(60)] });
    // They changed their mind about all of it: that has to get through.
    expect(cleanPlan({ feel: [] })).toEqual({ feel: [] });
  });
});

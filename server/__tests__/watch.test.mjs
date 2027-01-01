import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';
import { cleanPlan, COMMAND_ENUMS, talk, toolsFor } from '../src/claude.mjs';
import { BAND } from '../../src/engine/band.ts';
import { BAND_IDS, cleanTakes, cleanWatch, fit, looksFor, MOST_FRAMES, MOST_SHOTS, shotsBetween, watchLink, EDIT_HITS, EDIT_PACKS } from '../src/watch.mjs';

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

/** Everything a turn was told: what's new this time, and the rules it already knows. */
const told = (sent) => [sent.messages[0].content.at(-1).text, ...(Array.isArray(sent.system) ? sent.system.slice(1).map((x) => x.text) : [])].join('\n\n');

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
    for (const bit of ['Broke Lil B', 'Coming up from nothing', 'Basement, Back porch', 'I love how nobody cuts', 'Never its story, its place', 'never repeat its lyrics', 'every stretch without a cut']) expect(brief).toContain(bit);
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
    expect(looked[0].output_config.format.schema.required).toEqual(['saw', 'hits', 'picks', 'takes', 'edit']);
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

describe('how it is shot, take by take', () => {
  /** A live session: seven shots, and what the watcher says about each. */
  const CUTS = [7.55, 10.47, 25.28, 28.17, 39.15, 39.6, 42.58];
  const take = (n, who, more = {}) => ({ n, who, seconds: 99, from: 'medium', to: 'close', move: 'push', say: `Order ${n}`, player: 'none', ...more });
  const TAKES = [take(1, 'artist'), take(2, 'people', { player: 'bass', move: 'sway' }), take(3, 'artist', { from: 'wide', to: 'medium' }), take(4, 'people', { player: 'drums' }), take(5, 'artist'), take(6, 'people', { player: 'drums' }), take(7, 'people', { player: 'keys', say: 'Whip over to the keys' }), take(8, 'artist', { move: 'arc' })];

  it('goes by where it was measured to cut, with every shot numbered, and a flash put back where it came from', async () => {
    claude = () => ({ ...SEEN, takes: TAKES });
    const out = await (await watch({ images: Array(16).fill(JPEG), seconds: 51.2, cuts: CUTS, byShot: true })).json();
    expect(out.takes.map((t) => [t.who, t.seconds, t.player])).toEqual([
      ['artist', 7.6, undefined],
      ['people', 2.9, 'bass'],
      ['artist', 14.8, undefined],
      ['people', 2.9, 'drums'],
      ['artist', 11, undefined],
      ['people', 3.4, 'keys'],
      ['artist', 8.6, undefined],
    ]);
    expect(out.takes[2]).toMatchObject({ from: 'wide', to: 'medium', move: 'push', say: 'Order 3' });
    expect(out.takes[5].say).toBe('Whip over to the keys');
    expect(Object.keys(out.takes[0])).not.toContain('n');
    const { text } = looked[0].messages[0].content.at(-1);
    expect(text).toMatch(/It has 8 shots: 1\. 0 to 7\.6 seconds; 2\. 7\.6 to 10\.5 seconds/);
    expect(text).toMatch(/where a shot starts, and where it ends/);
    expect(text).toMatch(/nothing about the place, the clothes/);
  });

  it("isn't a list when it cuts too fast, and says so", async () => {
    claude = () => ({ ...SEEN, takes: [take(0, 'artist', { seconds: 12 }), take(0, 'artist', { seconds: 8, say: 'Low, looking up at them' })] });
    const out = await (await watch({ images: Array(16).fill(JPEG), seconds: 60, cuts: Array.from({ length: 40 }, (_, i) => 1 + i * 1.4) })).json();
    expect(looked[0].messages[0].content.at(-1).text).toMatch(/It cuts 40 times, too fast to list/);
    expect(out.takes.map((t) => t.seconds)).toEqual([12, 8]);
  });

  it('keeps out what it could not say, and has none with nobody performing', () => {
    const read = (takes, more = {}) => cleanWatch({ ...SEEN, takes }, more)?.takes;
    expect(read([take(1, 'artist'), take(1, 'artist'), take(9, 'artist')], { cuts: [5], seconds: 10 })).toHaveLength(1);
    expect(read([{ who: 'artist', seconds: 4, say: ' ' }, 'x', null, { who: 'nobody', seconds: '6', say: 'Stay put', from: 'tiny' }])).toEqual([{ who: 'artist', seconds: 6, from: 'medium', to: 'medium', move: 'sway', say: 'Stay put' }]);
    expect(read([take(1, 'people', { player: 'bass' })])).toBeUndefined();
    expect(read(undefined)).toBeUndefined();
    expect(cleanTakes(Array.from({ length: 30 }, (_, i) => take(0, i % 2 ? 'people' : 'artist')))).toHaveLength(MOST_SHOTS);
    expect(shotsBetween([3, 1, 3, 99, 'x'], 10)).toEqual([{ start: 0, end: 1 }, { start: 1, end: 3 }, { start: 3, end: 10 }]);
    expect(shotsBetween([1], undefined)).toBeUndefined();
  });

  it('names the same players the app has', () => {
    expect(BAND_IDS.toSorted()).toEqual(BAND.map((x) => x.id).toSorted());
  });
});

describe('watching with one prepaid account', () => {
  const paid = [];
  let onFal;
  let length;
  let fetch;
  beforeEach(() => {
    paid.length = 0;
    onFal = () => Response.json({ output: `\`\`\`json\n${JSON.stringify(SEEN)}\n\`\`\`` });
    length = undefined;
    fetch = async (url, init) =>
      String(url).includes('openrouter/router/video')
        ? (paid.push(JSON.parse(init.body)), onFal(paid.length))
        : String(url).includes('/youtube/v3/videos?part=contentDetails')
          ? Response.json({ items: length ? [{ contentDetails: { duration: length } }] : [] })
          : fetchFake(url, init);
    app = createApp({ ...ENV, YOUTUBE_API_KEY: 'y', FAL_KEY: 'f', WATCH_HEDGE_MS: '20' }, { fetch });
  });

  it('goes there first, from where the clip already is, and nobody else is asked', async () => {
    expect((await watch({ clipUrl: CLIP, seconds: 31 })).status).toBe(200);
    expect(paid[0]).toMatchObject({ video_urls: [CLIP], model: 'google/gemini-3.8-flash' });
    length = 'PT3M41S';
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(paid[1].video_urls).toEqual(['https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
    expect(watched).toHaveLength(0);
  });

  it('never sits through two hours of something on it', async () => {
    length = 'PT2H1M';
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(paid).toHaveLength(0);
    expect(watched).toHaveLength(1);
    // Nobody can say how long it is: the free one first, and the paid one only when that says no.
    length = undefined;
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(paid).toHaveLength(0);
    expect(watched).toHaveLength(2);
    gemini = () => Response.json({ error: { message: 'You exceeded your current quota' } }, { status: 429 });
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(paid).toHaveLength(1);
    // With only the paid one, a long one's turned down in words.
    length = 'PT2H1M';
    app = createApp({ ...ENV, YOUTUBE_API_KEY: 'y', GEMINI_API_KEY: undefined, FAL_KEY: 'f' }, { fetch });
    const res = await watch({ url: LINK });
    expect(res.status).toBe(413);
    expect((await res.json()).error.message).toMatch(/too long for me to sit through/);
  });

  it('falls back on the free one when that says no or takes too long, and a long clip goes to whoever can stop', async () => {
    onFal = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    expect((await watch({ clipUrl: CLIP, seconds: 31 })).status).toBe(200);
    expect(paid).toHaveLength(2);
    expect(watched).toHaveLength(1);
    onFal = () => new Promise(() => {});
    expect((await watch({ url: LINK })).status).toBe(200);
    expect(watched).toHaveLength(2);
    paid.length = 0;
    expect((await watch({ clipUrl: CLIP, seconds: 900 })).status).toBe(200);
    expect(paid).toHaveLength(0);
    expect((await watch({ clipUrl: 'https://evil.example.com/clip.mp4' })).status).toBe(400);
    expect(paid).toHaveLength(0);
  });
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
    // One prepaid account is enough for this too.
    app = createApp({ ...ENV, GEMINI_API_KEY: undefined, FAL_KEY: 'f' }, { fetch: fetchFake });
    expect(await caps()).toMatchObject({ watches: true, links: true, moving: true });
  });
});

describe('kept to what fits', () => {
  it('never stops in the middle of a word', () => {
    expect(fit('Framing close to the face makes it feel like you are right there with them.', 40)).toBe('Framing close to the face makes it feel');
    expect(fit('Walk in slow. Then hold it there until the hook hits, and back up again.', 24)).toBe('Walk in slow.');
    expect(fit('x'.repeat(50), 20)).toHaveLength(20);
    expect(fit(undefined, 20)).toBe('');
  });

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
    return { sent, out, text: told(sent) };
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
    expect(chat.text).toMatch(/never its places, its people or its story/);
    expect(tool.input_schema.properties.follow.type).toBe('boolean');
    expect(cleanPlan({ follow: false })).toEqual({ follow: false });
    expect(cleanPlan({ hits: 'Hype', editLike: true })).toEqual({ hits: 'Hype', editLike: true });
    expect(cleanPlan({ hits: 'loud', editLike: 'yes' })).toBeUndefined();
    // How it's edited comes back as sets the app has, or not at all.
    expect(cleanWatch({ ...SEEN, edit: { pack: 'dark', hits: 'Unhinged' } }).edit).toEqual({ pack: 'dark', hits: 'Unhinged' });
    expect(cleanWatch({ ...SEEN, edit: { pack: 'none', hits: 'Hype' } }).edit).toBeUndefined();
    expect(EDIT_PACKS.filter((x) => x !== 'none')).toEqual(COMMAND_ENUMS.pack);
    expect(EDIT_HITS).toEqual(COMMAND_ENUMS.intensity);
    expect(cleanPlan({ follow: 'yes' })).toBeUndefined();
    expect(toolsFor({ onSet: {} }, 'chat').map((t) => t.name)).not.toContain('write_plan');
    expect(cleanPlan({ feel: [' One take,  no cuts ', 4, '', 'x'.repeat(90)] })).toEqual({ feel: ['One take, no cuts', 'x'.repeat(60)] });
    // They changed their mind about all of it: that has to get through.
    expect(cleanPlan({ feel: [] })).toEqual({ feel: [] });
  });
});

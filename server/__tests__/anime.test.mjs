import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

import { GAME_ACTIONS, GAME_CITIES, GAME_MODES } from '../../src/engine/game.ts';
import { createApp } from '../src/app.mjs';
import { ACTION_IDS, CITY_IDS, isPlayed, MODE_IDS } from '../src/game.mjs';

// Anime snippets: the storyboard, one hero in every drawing, the motion, and what all of it costs.

const ENV = { SHOWTIME_APP_KEY: 'owner-code', GOOGLE_CLIENT_ID: 'gid', FAL_KEY: 'fal', ANTHROPIC_API_KEY: 'ak', GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' };
const JPEG = `data:image/jpeg;base64,${btoa('a picture')}`;
const PNG = btoa('a drawing');
/** Whose own account was asked, and had nothing on it. */
const tried = [];

let app, db, asked, drawn, moved, stored, broken, board, waited, inline;

const shot = (n) => ({ beat: `Beat ${n}`, frame: `The hero leaps, ${n}`, motion: `They land hard, ${n}`, camera: 'Low and wide, push in' });
const words = (out) => Response.json({ content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 1500 } });

async function fetchFake(url, init = {}) {
  const u = String(url);
  if (u.startsWith('https://oauth2.googleapis.com/')) return Response.json({ aud: 'gid', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: new URL(u).searchParams.get('id_token'), email_verified: 'true', sub: new URL(u).searchParams.get('id_token') });
  if (u.includes('api.anthropic.com')) {
    asked.push(JSON.parse(init.body));
    return words(board(JSON.parse(init.body)));
  }
  if (u.includes('generativelanguage')) {
    if (broken.has('google')) return Response.json({ error: { message: 'Gemini is overloaded' } }, { status: 503 });
    if (broken.has('free plan')) return tried.push('google'), Response.json({ error: { message: 'You exceeded your current quota, please check your plan and billing details. limit: 0' } }, { status: 429 });
    const b = JSON.parse(init.body);
    drawn.push({ by: 'google', model: b.model, prompt: b.input[0].text, pictures: b.input.slice(1).map((x) => atob(x.data)), aspect: b.response_format.aspect_ratio });
    return Response.json({ steps: [{ content: [{ type: 'image', data: PNG, mime_type: 'image/png' }] }] });
  }
  if (u.includes('api.openai.com/v1/images')) {
    if (broken.has('openai')) return Response.json({ error: { message: 'no' } }, { status: 500 });
    if (broken.has('free plan')) return tried.push('openai'), Response.json({ error: { message: 'You exceeded your current quota, please check your plan and billing details.' } }, { status: 429 });
    const f = init.body;
    const said = typeof f === 'string' ? JSON.parse(f) : Object.fromEntries(['prompt', 'model', 'size', 'quality'].map((k) => [k, f.get(k)]));
    drawn.push({ by: 'openai', prompt: said.prompt, model: said.model, size: said.size, quality: said.quality, pictures: typeof f === 'string' ? [] : f.getAll('image[]').length });
    return Response.json({ data: [{ b64_json: PNG }] });
  }
  if (u.includes('/storage/upload/initiate')) return Response.json({ upload_url: `https://up.fal.test/${stored.length}`, file_url: `https://v3.fal.media/stills/${stored.length}.jpg` });
  if (u.startsWith('https://up.fal.test/')) return stored.push(init.body.length), new Response('ok');
  const paints = /queue\.fal\.run\/(openai|google|meta)\/(?:gpt-image|nano-banana|muse-image)/.exec(u)?.[1];
  if (paints) {
    if (broken.has(`fal ${paints}`)) return Response.json({ detail: 'At capacity' }, { status: 503 });
    const b = JSON.parse(init.body);
    drawn.push({ by: `fal ${paints}`, model: u.replace('https://queue.fal.run/', ''), ...b, pictures: (b.image_urls ?? []).map((x) => atob(x.split(',')[1])) });
    const at = `https://queue.fal.run/pictures/requests/p${drawn.length}`;
    return Response.json({ status_url: `${at}/status`, response_url: at });
  }
  if (u.includes('/pictures/requests/')) return u.endsWith('/status') ? Response.json({ status: (waited += 1) % 3 ? 'IN_PROGRESS' : 'COMPLETED' }) : Response.json({ images: [{ url: inline ? `data:image/jpeg;base64,${PNG}` : 'https://v3.fal.media/files/p.jpg' }] });
  if (u === 'https://v3.fal.media/files/p.jpg') return new Response('a drawing', { headers: { 'content-type': 'image/jpeg' } });
  if (u.includes('queue.fal.run') && init.method === 'POST') {
    const model = u.includes('kling') ? 'kling' : 'muse';
    if (broken.has(model)) return Response.json({ detail: 'Kling 4.0 is at capacity' }, { status: 503 });
    moved.push({ model, ...JSON.parse(init.body) });
    const at = `https://queue.fal.run/x/requests/r${moved.length}`;
    return Response.json({ status_url: `${at}/status`, response_url: at });
  }
  if (u.endsWith('/status')) return Response.json({ status: broken.has('render') ? 'FAILED' : 'COMPLETED', error: broken.has('render') ? 'Kling moderation' : undefined });
  if (u.includes('queue.fal.run') && broken.has('flagged')) return Response.json({ detail: [{ msg: 'flagged by a content checker', type: 'content_policy_violation' }] }, { status: 422 });
  if (u.includes('queue.fal.run')) return Response.json({ video: { url: 'https://v3.fal.media/files/shot.mp4' } });
  return new Response('no', { status: 404 });
}

const call = (path, { method = 'POST', body, session, project = 'anime-1', owner, kind = 'anime' } = {}) =>
  app(
    new Request(`https://x.app/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(owner ? { 'x-showtime-key': 'owner-code' } : session ? { authorization: `Bearer ${session}` } : {}), 'x-showtime-project': project, 'x-showtime-kind': kind },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
const signIn = async (email, balance = 0) => {
  const { session } = await (await call('/v1/auth/google', { body: { credential: email } })).json();
  if (balance) await db(`UPDATE users SET credits = $1 WHERE email = $2`, [balance, email]);
  return session;
};
const me = async (session) => (await (await call('/v1/me', { method: 'GET', session })).json()).user;
const SONG = { title: 'Broke Lil B', bpm: 140, genre: 'Drill', moods: ['dark'], themes: ['Coming up from nothing'] };
const SLOTS = [1, 2, 3].map((n) => ({ seconds: 2.6, energy: n / 3, line: `Line ${n} of the hook` }));
const write = (session, more = {}) => call('/v1/anime/board', { session, body: { style: 'cel', song: SONG, shots: SLOTS, ...more } });
const drawHero = (session, more = {}, kind) => call('/v1/anime/draw', { session, kind, body: { what: 'hero', style: 'cel', hero: 'Tall, long locs, red coat', jobId: 'hero-1', ...more } });
const drawShot = (session, n, more = {}, kind) => call('/v1/anime/draw', { session, kind, body: { what: 'shot', style: 'cel', hero: 'Tall, long locs, red coat', world: 'A city of bridges', ...shot(n), heroArt: JPEG, jobId: `shot-${n}`, aspect: '9:16', ...more } });
const move = (session, n, more = {}, kind) => call('/v1/anime/move', { session, kind, body: { still: JPEG, ...shot(n), seconds: 2.8, aspect: '9:16', jobId: `move-${n}`, ...more } });

beforeEach(async () => {
  const pg = new PGlite();
  db = async (text, params) => (await pg.query(text, params)).rows;
  [asked, drawn, moved, stored] = [[], [], [], []];
  broken = new Set();
  [waited, inline] = [0, true];
  board = (req) => (req.output_config.format.schema.properties.shots ? { title: 'Red coat', hero: 'Tall, long locs, a red coat', world: 'A city of bridges at dusk', shots: SLOTS.map((_, i) => shot(i + 1)), note: 'You run the city one bridge at a time.', photoProblem: '' } : { ...shot(9), note: 'New one.' });
  tried.length = 0;
  app = createApp(ENV, { sql: db, fetch: fetchFake, askMs: 1 });
});

describe('the storyboard', () => {
  it('writes a shot for every cut, from the words in it', async () => {
    const session = await signIn('a@example.com');
    const out = await (await write(session, { idea: 'Racing the police helicopter' })).json();
    expect(out).toMatchObject({ title: 'Red coat', world: 'A city of bridges at dusk', note: 'You run the city one bridge at a time.' });
    expect(out.shots).toHaveLength(3);
    // Which model wrote it, and what it took, stays here.
    expect(Object.keys(out)).not.toContain('model');
    expect(Object.keys(out)).not.toContain('usage');
    const text = JSON.stringify(asked[0].messages);
    for (const bit of ['Line 1 of the hook', 'Racing the police helicopter', '2.6 seconds', 'Coming up from nothing']) expect(text).toContain(bit);
    expect(asked[0].system[0].text).toMatch(/anime action director/);
  });

  it('is free to see: nothing is charged and the free first hook is still there', async () => {
    const session = await signIn('a@example.com');
    expect((await write(session)).status).toBe(200);
    expect(await me(session)).toMatchObject({ balance: 0, freeVideo: true });
  });

  it('somebody with nothing left still sees theirs before they pay, until their time with the director runs out', async () => {
    const session = await signIn('a@example.com');
    // Their free hook's used and they've never paid.
    const [{ id }] = await db(`SELECT id FROM users WHERE email = 'a@example.com'`);
    await db(`INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, 0, 'free')`, [`free:${id}`, id]);
    expect((await me(session)).freeVideo).toBe(false);
    for (let i = 0; i < 8; i++) expect((await write(session)).status).toBe(200);
    expect((await drawHero(session)).status).toBe(402);
    expect(drawn).toHaveLength(0);
    await db(`UPDATE budgets SET usd = 1.45 WHERE key LIKE 'talk:%'`);
    const res = await write(session);
    expect(res.status).toBe(402);
    expect((await res.json()).error).toMatchObject({ code: 'NO_BALANCE', message: expect.stringContaining('next video brings more') });
  });

  it("asked for twice by the same name, it's the one that was written", async () => {
    const session = await signIn('a@example.com');
    const one = await (await write(session, { jobId: 'board:x:0' })).json();
    const two = await (await write(session, { jobId: 'board:x:0' })).json();
    expect(two).toEqual(one);
    expect(asked).toHaveLength(1);
    await write(session, { jobId: 'board:x:1' });
    expect(asked).toHaveLength(2);
    // One that didn't come out can be asked for again.
    const good = board;
    board = () => ({ title: 'T' });
    expect((await write(session, { jobId: 'board:x:2' })).status).toBe(502);
    board = good;
    expect((await write(session, { jobId: 'board:x:2' })).status).toBe(200);
  });

  it('writes one shot again without touching the rest', async () => {
    const session = await signIn('a@example.com');
    const out = await (await write(session, { board: [1, 2, 3].map(shot), hero: 'x', world: 'y', change: { n: 2, said: 'make it rain fire' } })).json();
    expect(out.shot).toMatchObject({ beat: 'Beat 9' });
    const text = JSON.stringify(asked[0].messages);
    expect(text).toContain('Write shot 2 again');
    expect(text).toContain('make it rain fire');
  });

  it("looks at the artist's photo, and says so when it can't use it", async () => {
    const session = await signIn('a@example.com');
    board = () => ({ title: 'T', hero: 'Made up, short hair', world: 'w', shots: SLOTS.map((_, i) => shot(i + 1)), note: 'n', photoProblem: "I can't see your face in that one. Send me one with the light on you." });
    const out = await (await write(session, { photo: JPEG })).json();
    expect(asked[0].messages[0].content[0].type).toBe('image');
    expect(out.photoProblem).toMatch(/light on you/);
  });

  it('asks again rather than hand over half a storyboard', async () => {
    const session = await signIn('a@example.com');
    board = () => ({ title: 'T', hero: 'Somebody with hair', world: 'w', shots: [shot(1)], note: 'n', photoProblem: '' });
    const res = await write(session);
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toMatch(/Try it once more/);
  });
});

describe('the drawings', () => {
  it('the first one takes the price of an anime snippet, and nothing after it does', async () => {
    const session = await signIn('a@example.com', 30);
    expect(await (await call('/v1/quote', { session, body: { kind: 'anime' } })).json()).toMatchObject({ kind: null, due: 6, free: false });
    expect((await drawHero(session)).status).toBe(200);
    expect((await me(session)).balance).toBe(24);
    await Promise.all([1, 2, 3].map((n) => drawShot(session, n)));
    await move(session, 1);
    await call('/v1/videos/charge', { session, body: {} });
    expect(await me(session)).toMatchObject({ balance: 24, freeVideo: true });
    expect(await (await call('/v1/quote', { session, body: { kind: 'anime' } })).json()).toMatchObject({ kind: 'anime', due: 0 });
    // Half a minute of it is $10.
    expect((await drawHero(session, {}, 'anime30')).status).toBe(200);
    expect((await me(session)).balance).toBe(24);
    expect((await call('/v1/anime/draw', { session, kind: 'anime30', project: 'anime-2', body: { what: 'hero', style: 'cel', hero: 'Tall, long locs', jobId: 'hero-2' } })).status).toBe(200);
    expect((await me(session)).balance).toBe(14);
  });

  it("the free first hook isn't spent on it, and nothing is drawn before it's paid for", async () => {
    const session = await signIn('a@example.com', 5);
    const res = await drawHero(session);
    expect(res.status).toBe(402);
    expect(drawn).toHaveLength(0);
    expect(await me(session)).toMatchObject({ balance: 5, freeVideo: true });
    // And nothing's left set aside for it.
    expect((await db(`SELECT coalesce(sum(usd), 0)::float AS s FROM budgets`))[0].s).toBe(0);
  });

  it('puts the same hero in every shot, and the first shot shows the rest what the world looks like', async () => {
    await call('/v1/anime/draw', { owner: true, body: { what: 'shot', style: 'ink', hero: 'h', world: 'w', ...shot(2), heroArt: JPEG, seen: `data:image/jpeg;base64,${btoa('shot one')}`, aspect: '9:16' } });
    expect(drawn[0]).toMatchObject({ by: 'openai', pictures: 2, size: '1008x1792' });
    expect(drawn[0].prompt).toMatch(/hero is the character in the first picture/);
    expect(drawn[0].prompt).toMatch(/second picture is another shot/);
    // No hero yet: there's nobody to put in it.
    expect((await call('/v1/anime/draw', { owner: true, body: { what: 'shot', hero: 'h', ...shot(1) } })).status).toBe(400);
  });

  it("draws the artist from their photo, in their own skin, and never anybody else's character", async () => {
    await call('/v1/anime/draw', { owner: true, body: { what: 'hero', style: 'gloss', hero: 'Locs, beard, gold chain', photo: JPEG } });
    expect(drawn[0].pictures).toBe(1);
    expect(drawn[0].prompt).toMatch(/Keep their skin tone exactly as it is/);
    await call('/v1/anime/draw', { owner: true, body: { what: 'shot', hero: 'h', world: 'w', ...shot(1), heroArt: JPEG } });
    for (const d of drawn) {
      expect(d.prompt).toMatch(/Nothing from any existing anime, manga, game, film, mascot or brand/);
      expect(d.prompt).toMatch(/grown adult and fully dressed/);
      expect(d.prompt).toMatch(/No words, letters/);
    }
  });

  it('when one painter is down the other draws it, and a redo starts with the other one', async () => {
    broken.add('openai');
    expect((await drawHero(undefined, {})).status).toBe(401);
    // Down at home, the same painter's still there on fal. Down there too, it's the other one.
    const hero = () => call('/v1/anime/draw', { owner: true, body: { what: 'hero', hero: 'h' } });
    expect((await hero()).status).toBe(200);
    expect(drawn.at(-1).by).toBe('fal openai');
    broken.add('fal openai');
    expect((await hero()).status).toBe(200);
    expect(drawn.at(-1).by).toBe('google');
    broken.clear();
    await call('/v1/anime/draw', { owner: true, body: { what: 'hero', hero: 'h', redo: true } });
    expect(drawn.at(-1).by).toBe('google');
  });

  it('draws with nothing on anybody but fal: the same painters are on there', async () => {
    broken.add('free plan');
    const one = await (await call('/v1/anime/draw', { owner: true, body: { what: 'shot', hero: 'h', world: 'w', ...shot(1), heroArt: JPEG, aspect: '9:16' } })).json();
    expect(drawn).toHaveLength(1);
    // The same painter, from the same picture, and nothing of it is kept over there.
    expect(drawn[0]).toMatchObject({ by: 'fal openai', model: 'openai/gpt-image-2.6/sunburst/edit', pictures: ['a picture'], image_size: { width: 1008, height: 1792 }, quality: 'high', num_images: 1, output_format: 'jpeg', sync_mode: true });
    expect(JSON.stringify(one)).toContain(PNG);
    expect(JSON.stringify(one)).not.toMatch(/fal|openai|gpt|sunburst/i);
    // The hero has nothing to go by, and gets the most care.
    await call('/v1/anime/draw', { owner: true, body: { what: 'hero', style: 'game', hero: 'h', aspect: '9:16' } });
    expect(drawn[1]).toMatchObject({ by: 'fal openai', model: 'openai/gpt-image-2.6/sunburst/text-to-image', image_size: { width: 1792, height: 1008 }, quality: 'xhigh' });
    expect(drawn[1].image_urls).toBeUndefined();
    // Whoever said there's nothing to pay with isn't asked again for a while.
    await call('/v1/anime/draw', { owner: true, body: { what: 'shot', hero: 'h', world: 'w', ...shot(2), heroArt: JPEG, redo: true } });
    expect(drawn[2]).toMatchObject({ by: 'fal google', model: 'google/nano-banana-3/edit', aspect_ratio: '9:16' });
    expect(tried).toEqual(['openai', 'google']);
  });

  it("goes to Meta's when both of them are full, and takes a file as well as a picture in the answer", async () => {
    for (const x of ['google', 'openai', 'fal google', 'fal openai']) broken.add(x);
    inline = false;
    const session = await signIn('a@example.com', 19);
    const out = await (await drawShot(session, 1)).json();
    expect(drawn[0]).toMatchObject({ by: 'fal meta', model: 'meta/muse-image-2/edit', aspect_ratio: '9:16' });
    expect(JSON.stringify(out)).toContain(PNG);
    expect(Number((await db(`SELECT usd FROM usage WHERE provider = 'image'`))[0].usd)).toBeCloseTo(0.01, 4);
    broken.add('fal meta');
    expect((await drawShot(session, 2)).status).toBeGreaterThanOrEqual(500);
  });
});

describe('the motion', () => {
  it('animates from the drawing, just long enough for the cut', async () => {
    const out = await (await call('/v1/anime/move', { owner: true, body: { still: JPEG, ...shot(1), seconds: 3.4, aspect: '9:16' } })).json();
    expect(moved[0]).toMatchObject({ model: 'muse', image_url: 'https://v3.fal.media/stills/0.jpg', duration: 4, resolution: '720p', aspect_ratio: '9:16' });
    expect(moved[0].prompt).toMatch(/They land hard, 1/);
    expect(moved[0].prompt).toMatch(/The drawing never changes/);
    expect(out).toMatchObject({ status: 'queued', seconds: 4 });
    expect(JSON.stringify(out)).not.toMatch(/muse|kling/i);
    const status = await (await call(`/v1/broll/${encodeURIComponent(out.id)}`, { method: 'GET', owner: true })).json();
    expect(status).toMatchObject({ status: 'ready', url: 'https://v3.fal.media/files/shot.mp4' });
  });

  it('goes to the backup when the first engine is full, and starts there for a shot it could not finish', async () => {
    broken.add('muse');
    const out = await (await call('/v1/anime/move', { owner: true, body: { still: JPEG, ...shot(1), seconds: 2 } })).json();
    expect(moved[0]).toMatchObject({ model: 'kling', start_image_url: 'https://v3.fal.media/stills/0.jpg', duration: 3, resolution: '720p' });
    expect(out.seconds).toBe(3);
    broken.clear();
    await call('/v1/anime/move', { owner: true, body: { still: JPEG, ...shot(2), seconds: 2, backup: true } });
    expect(moved[1].model).toBe('kling');
  });

  it('asked for twice, it runs once', async () => {
    const session = await signIn('a@example.com', 19);
    const [a, b] = [await (await move(session, 1)).json(), await (await move(session, 1)).json()];
    expect(b.id).toBe(a.id);
    expect(moved).toHaveLength(1);
  });

  it('a shot that fails gives its money back, in words that name nobody', async () => {
    const session = await signIn('a@example.com', 19);
    const out = await (await move(session, 1)).json();
    const held = async () => Number((await db(`SELECT usd FROM budgets WHERE key LIKE 'video:%'`))[0].usd);
    expect(await held()).toBeCloseTo(4 * 0.08, 3);
    broken.add('render');
    const status = await (await call(`/v1/broll/${encodeURIComponent(out.id)}`, { method: 'GET', session })).json();
    expect(status.status).toBe('failed');
    expect(await held()).toBe(0);
    // One a content check stopped is the same: failed, and free again.
    broken.delete('render');
    broken.add('flagged');
    const two = await (await move(session, 2)).json();
    expect(await held()).toBeGreaterThan(0);
    const flagged = await (await call(`/v1/broll/${encodeURIComponent(two.id)}`, { method: 'GET', session })).json();
    expect(flagged).toMatchObject({ status: 'failed', error: 'The safety check stopped that one. Say it another way.' });
    expect(await held()).toBe(0);
  });

  it.each([
    ['anime', 15, 6, 2.7, 6],
    ['anime30', 30, 10, 3.2, 10],
  ])('a whole %s, %i seconds, fits in what it was sold for, with a couple of shots made again on the other engine', async (kind, _, shots, seconds, price) => {
    const session = await signIn('a@example.com', price);
    // A game is the dearer one to draw.
    const game = { style: 'game', mode: 'drive' };
    await drawHero(session, game, kind);
    for (let n = 1; n <= shots; n++) {
      expect((await drawShot(session, n, game, kind)).status).toBe(200);
      expect((await move(session, n, { ...game, seconds }, kind)).status).toBe(200);
    }
    for (let n = 1; n <= 2; n++) {
      expect((await drawShot(session, n, { ...game, redo: true, jobId: `again-${n}` }, kind)).status).toBe(200);
      expect((await move(session, n, { ...game, seconds, backup: true, jobId: `moves-again-${n}` }, kind)).status).toBe(200);
    }
    expect((await me(session)).balance).toBe(0);
    // It stops somewhere, and what they have is theirs.
    let last;
    for (let n = 0; n < 9 && last?.status !== 429; n++) last = await move(session, 1, { ...game, seconds, jobId: `more-${n}` }, kind);
    expect((await last.json()).error).toMatchObject({ code: 'SPEND_LIMIT', message: expect.stringContaining('Everything you have is saved') });
  });

  it("half a minute of it can't be made for the price of fifteen seconds", async () => {
    const session = await signIn('a@example.com', 6);
    await drawHero(session);
    let made = 0;
    while (made < 12 && (await drawShot(session, made)).status === 200 && (await move(session, made, { seconds: 3.2 })).status === 200) made++;
    expect(made).toBeLessThan(10);
  });
});

describe('what this server can do', () => {
  it('only offers anime when it has everything it takes', async () => {
    const caps = async () => (await (await call('/v1/capabilities', { method: 'GET', owner: true })).json()).anime;
    expect(await caps()).toBe(true);
    for (const missing of ['FAL_KEY', 'ANTHROPIC_API_KEY']) {
      app = createApp({ ...ENV, [missing]: undefined }, { sql: db, fetch: fetchFake });
      expect(await caps()).toBe(false);
    }
    expect((await call('/v1/anime/board', { owner: true, body: { shots: SLOTS } })).status).toBe(501);
    // The painters are on fal too, so nobody else has to be here.
    app = createApp({ ...ENV, GEMINI_API_KEY: undefined, OPENAI_API_KEY: undefined }, { sql: db, fetch: fetchFake, askMs: 1 });
    expect(await caps()).toBe(true);
    await call('/v1/anime/draw', { owner: true, body: { what: 'hero', hero: 'h' } });
    expect(drawn.at(-1).by).toBe('fal openai');
  });
});

describe('the video game', () => {
  const played = (n, more = {}) => ({ ...shot(n), mode: 'drive', task: 'Get to the block', heat: 0, cash: 0, ...more });
  const mission = (shots) => (board = (req) => (req.output_config.format.schema.properties.shots ? { title: 'Big Keefing', hero: 'Red jacket, a white stripe across the back', world: 'A lakefront city', shots, note: 'n', photoProblem: '' } : { ...shots[0], note: 'New one.' }));

  it('gets a mission director, a game character and game motion, and nothing about anime', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1), played(2), played(3)]);
    expect((await write(session, { style: 'game' })).status).toBe(200);
    const brief = asked[0].system[0].text;
    expect(brief).toMatch(/mission director of an original open-world city video game/);
    expect(brief).not.toMatch(/anime|spirit beasts|undefined|\[object/);
    // It knows how one of these goes: the job, the trouble, the way out, the money. And it's never a crime.
    for (const bit of [/There's a job/, /They come after you/, /you get paid/, /never an order to hurt, rob or sell/, /no real guns or drugs/, /The first shot is played/, /show us their face twice/]) expect(brief).toMatch(bit);
    for (const mode of MODE_IDS.filter((x) => x !== 'fight')) expect(brief).toContain(`  ${mode}: `);
    // The words run it, and nothing in them turns into a fight.
    expect(brief).toMatch(/it has to be those words/);
    expect(brief).toMatch(/never a weapon, a deal, a robbery or somebody getting hurt/);
    expect(brief).not.toContain('  fight: ');
    expect(JSON.stringify(asked[0].messages)).toMatch(/Nothing from a game that exists/);
    await drawHero(session, { style: 'game', photo: JPEG });
    expect(drawn[0].prompt).toMatch(/^A real screenshot from the character viewer of an original open-world city video game/);
    expect(drawn[0].prompt).toMatch(/scanned into the game\. Anyone who knows them has to know them here/);
    // They're seen from behind most of the time, so that's drawn too.
    expect(drawn[0].prompt).toMatch(/the full body from behind/);
    await drawShot(session, 1, { style: 'game', mode: 'scene' });
    expect(drawn[1].prompt).toMatch(/captured in the game's own engine during a story scene/);
    expect(drawn[1].prompt).toMatch(/nobody is armed or hurt/);
    await drawShot(session, 2, { style: 'game', mode: 'drive' });
    // Never somebody else's game, and nothing that sounds like a drawing: saying it is how you get one.
    expect(drawn[2].prompt).toMatch(/nothing from a game, film or show that exists, no real brand and no famous person/);
    for (const d of drawn) {
      expect(d.prompt).toMatch(/grown adult and fully dressed/);
      expect(d.prompt).not.toMatch(/anime|manga|comic|speech bubble|Draw them/i);
    }
    // No menus or maps on the ones a screen goes over.
    for (const d of drawn.slice(1)) expect(d.prompt).toMatch(/no menus, maps, health bars/);
    // The light of a hot day, not of a poster.
    expect(drawn[2].prompt).toMatch(/hard sun through humid haze/);
    expect(drawn[2].prompt).toMatch(/no golden glow/);
    await move(session, 1, { style: 'game' });
    expect(moved[0].prompt).toMatch(/real gameplay footage/);
    expect(moved[0].prompt).not.toMatch(/Hand-drawn|stays 2D/);
    // It costs what an anime one does.
    expect((await me(session)).balance).toBe(34);
  });

  it('says what is played in every shot, kept to what the screen can show', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1, { task: '  Get to   the block. ', from: ' Cuz ', text: 'Everybody  outside already', area: 'The Low End' }), played(2, { mode: 'chase', task: 'Lose them', heat: 44, cash: -5, from: '', text: '', area: '' }), played(3, { mode: 'fly', cash: 250000 })]);
    const out = await (await write(session, { style: 'game' })).json();
    expect(out.shots[0]).toEqual({ ...shot(1), play: { mode: 'drive', task: 'Get to the block', heat: 0, cash: 0, from: 'Cuz', text: 'Everybody outside already', area: 'The Low End' } });
    expect(out.shots[1].play).toEqual({ mode: 'chase', task: 'Lose them', heat: 5, cash: 0 });
    // Not something you can play: the app works that one out from its words.
    expect(out.shots[2]).toEqual(shot(3));
    const shape = asked[0].output_config.format.schema.properties.shots.items;
    expect(shape.required.slice(0, 7)).toEqual(['mode', 'task', 'from', 'text', 'area', 'heat', 'cash']);
    // The texts sound like somebody who knows them, and nobody real sends one.
    expect(asked[0].system[0].text).toMatch(/a text on the hero's phone.*Never a real person/);
    expect(shape.properties.heat.enum).toEqual([0, 1, 2, 3, 4, 5]);
    // A drawn one isn't asked, and doesn't say.
    board = () => ({ title: 'T', hero: 'Somebody with hair', world: 'w', shots: [1, 2, 3].map((n) => played(n)), note: 'n', photoProblem: '' });
    const anime = await (await write(session, { style: 'ink' })).json();
    expect(anime.shots[0]).toEqual(shot(1));
    expect(asked[1].output_config.format.schema.properties.shots.items.properties).not.toHaveProperty('mode');
    expect(asked[1].system[0].text).toMatch(/anime action director/);
  });

  it('knows the mission so far when one shot is written again', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(9, { mode: 'stunt', task: 'Make the jump', heat: 3 })]);
    const so = [1, 2, 3].map((n) => ({ ...shot(n), play: { mode: 'foot', task: `Task ${n}`, heat: n, cash: n * 100 } }));
    const out = await (await write(session, { style: 'game', board: so, hero: 'x', world: 'y', change: { n: 2, said: 'jump the bridge' } })).json();
    expect(out.shot).toMatchObject({ beat: 'Beat 9', play: { mode: 'stunt', task: 'Make the jump', heat: 3 } });
    const text = asked[0].messages[0].content[0].text;
    for (const bit of ['"task":"Task 2"', '"heat":3', '"mode":"foot"', 'jump the bridge']) expect(text).toContain(bit);
    expect(asked[0].output_config.format.schema.required).toEqual(expect.arrayContaining(['mode', 'task', 'heat', 'cash', 'note']));
  });

  it('puts the camera where a game has it, for the picture and for the motion', async () => {
    const session = await signIn('g@example.com', 40);
    await drawHero(session, { style: 'game' });
    for (const mode of MODE_IDS) {
      drawn.length = 0;
      moved.length = 0;
      await drawShot(session, 1, { style: 'game', mode, jobId: `s-${mode}` });
      await move(session, 1, { style: 'game', mode, jobId: `m-${mode}` });
      const [{ prompt }] = drawn;
      // Ours first, then what the director said about this one, each a sentence.
      expect(prompt).toMatch(/Camera: .{60,}\. Low and wide, push in\.\n/);
      if (mode === 'scene') {
        expect(prompt).not.toMatch(/top quarter|gameplay/);
        expect(moved[0].prompt).toMatch(/A story scene in an original open-world video game/);
      } else {
        // The corners the screen sits in stay simple, and it isn't told why: a painter told there's a map draws one.
        expect(prompt).toMatch(/^A real screenshot of gameplay/);
        expect(prompt).toMatch(/everything in focus/);
        expect(prompt).toMatch(/The top quarter is only sky/);
        expect(moved[0].prompt).toMatch(/real gameplay footage/);
      }
      expect(`${prompt} ${moved[0].prompt}`).not.toMatch(/undefined|\[object|\.\./);
    }
    // One written before there were modes is drawn the way it was.
    drawn.length = 0;
    await drawShot(session, 2, { style: 'game', mode: 'toString', jobId: 's-old' });
    expect(drawn[0].prompt).toMatch(/Camera: Low and wide, push in\.\n/);
  });

  it('goes to the painter that gives it a screenshot and the engine with real speed, and the others cover', async () => {
    const session = await signIn('g@example.com', 40);
    await drawHero(session, { style: 'game' });
    await drawShot(session, 1, { style: 'game', mode: 'drive' });
    // In the shape of the video, so nothing gets cropped off before it moves.
    expect(drawn[0]).toMatchObject({ by: 'openai', model: 'gpt-image-2.6-sunburst', size: '1792x1008', quality: 'xhigh' });
    // The hero gets the most care: every shot's drawn from it.
    expect(drawn[1]).toMatchObject({ by: 'openai', size: '1008x1792', quality: 'high', pictures: 1 });
    await drawShot(session, 1, { style: 'game', mode: 'drive', redo: true, jobId: 'again' });
    expect(drawn[2]).toMatchObject({ by: 'google', model: 'gemini-nano-banana-3' });
    const held = async () => Number((await db(`SELECT usd FROM budgets WHERE key LIKE 'video:%'`))[0].usd);
    const before = await held();
    await move(session, 1, { style: 'game', mode: 'drive' });
    expect(moved[0]).toMatchObject({ model: 'muse', duration: 4, resolution: '720p', aspect_ratio: '9:16' });
    expect((await held()) - before).toBeCloseTo(4 * 0.08, 4);
    await move(session, 2, { style: 'game', mode: 'drive', backup: true });
    expect(moved[1].model).toBe('kling');
    broken.add('muse');
    await move(session, 3, { style: 'game', mode: 'drive' });
    expect(moved[2].model).toBe('kling');
  });

  it('puts them in the ride they asked for, and only a game has one', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1), played(2), played(3)]);
    await write(session, { style: 'game', ride: 'Candy red box on 26s' });
    expect(JSON.stringify(asked[0].messages)).toContain('What they drive: \\"Candy red box on 26s\\"');
    expect(asked[0].system[0].text).toMatch(/only looks like its kind, with no badge and no brand/);
    board = () => ({ title: 'T', hero: 'Somebody with hair', world: 'w', shots: [1, 2, 3].map(shot), note: 'n', photoProblem: '' });
    await write(session, { style: 'ink', ride: 'Candy red box on 26s' });
    expect(JSON.stringify(asked[1].messages)).not.toContain('Candy red');
    // Drawn or played, every shot has to be the words sung over it.
    for (const a of asked) expect(a.system[0].text).toMatch(/it has to be those words/);
  });

  it('a cutscene takes its place from the shot next to it, not from a paragraph about it', async () => {
    const session = await signIn('g@example.com', 40);
    await drawShot(session, 1, { style: 'game', mode: 'scene' });
    expect(drawn[0].prompt).toMatch(/The world: A city of bridges/);
    await drawShot(session, 2, { style: 'game', mode: 'scene', seen: JPEG });
    expect(drawn[1].prompt).not.toMatch(/The world:/);
    expect(drawn[1].prompt).toMatch(/second picture is another moment from the same game/);
    await drawShot(session, 3, { style: 'game', mode: 'drive', seen: JPEG });
    expect(drawn[2].prompt).toMatch(/The world: A city of bridges/);
  });

  it('is in the city they picked, or one that fits the song', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1), played(2), played(3)]);
    const city = async (id) => (await write(session, { style: 'game', city: id }), JSON.stringify(asked.at(-1).messages));
    expect(await city('lake')).toMatch(/lakefront city: towers of glass and stone, elevated train tracks/);
    expect(await city('beach')).toMatch(/palms, long bridges/);
    for (const id of ['song', undefined, 'constructor']) expect(await city(id)).toMatch(/a big invented city that fits the song/);
  });

  it('goes nonstop when they ask for it: one wild scene that never lets up, and nobody bleeds', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1, { mode: 'chase', task: 'Lose them', heat: 3 }), played(2, { mode: 'fight', task: 'Break through', heat: 5 }), played(3, { mode: 'scene', cash: 900000 })]);
    const out = await (await write(session, { style: 'game', action: 'shootout', idea: 'a tank' })).json();
    expect(out.shots[1].play).toEqual({ mode: 'fight', task: 'Break through', heat: 5, cash: 0 });
    const [{ system, messages, output_config }] = asked;
    const brief = system[0].text;
    expect(brief).toMatch(/doesn't follow the words\. The artist wants one wild scene, nonstop\. A shootout\./);
    expect(brief).toContain('  fight: ');
    // None of what makes a mission out of the words, or slows it down.
    expect(brief).not.toMatch(/it has to be those words|Follow the words|Quiet ones breathe|0 for most/);
    // As wild as an action movie, and no wilder: nobody real, nobody hurt, nothing that looks like a real gun.
    for (const bit of [/Nobody gets shot, nobody dies, nobody bleeds/, /the hero only ever outruns them\. Never somebody from the street, and never anybody real/, /leave them out of it and say so/, /Never a real gun, and never one that looks like it/, /no real guns or drugs/, /never an order to hurt, rob or sell/]) expect(brief).toMatch(bit);
    expect(brief).not.toMatch(/undefined|\[object/);
    expect(output_config.format.schema.properties.shots.items.properties.mode.enum).toContain('fight');
    expect(JSON.stringify(messages)).toMatch(/What the artist wants in it: \\"a tank/);
    // One shot of it again is still that scene.
    await write(session, { style: 'game', action: 'shootout', board: out.shots, hero: 'x', world: 'y', change: { n: 2 } });
    expect(asked[1].system[0].text).toMatch(/A shootout\./);
    // Every kind there is has a scene behind it, and they're all different.
    const scenes = [];
    for (const { id } of GAME_ACTIONS) scenes.push((await write(session, { style: 'game', action: id }), /one wild scene, nonstop\. (.*)/.exec(asked.at(-1).system[0].text)[1]));
    expect(new Set(scenes).size).toBe(GAME_ACTIONS.length);
    // Something that isn't one, or a look that isn't a game, goes by the words.
    await write(session, { style: 'game', action: 'constructor' });
    expect(asked.at(-1).system[0].text).toMatch(/Follow the words/);
    await write(session, { style: 'ink', action: 'chase' });
    expect(asked.at(-1).system[0].text).toMatch(/anime action director/);
  });

  it('frames a shootout over the shoulder, and moves it with made-up gear and no blood', async () => {
    const session = await signIn('g@example.com', 40);
    mission([played(1), played(2), played(3)]);
    await write(session, { style: 'game', action: 'shootout' });
    await drawHero(session, { style: 'game' });
    await drawShot(session, 1, { style: 'game', mode: 'fight' });
    expect(drawn[1].prompt).toMatch(/Over-the-shoulder gameplay camera/);
    expect(drawn[1].prompt).toMatch(/No blood, no gore, no real guns/);
    await move(session, 1, { style: 'game', mode: 'fight' });
    expect(moved[0].prompt).toMatch(/kicks with every hit/);
    expect(moved[0].prompt).toMatch(/no real guns and no blood/);
    await move(session, 2, { style: 'game', mode: 'drive' });
    expect(moved[1].prompt).toMatch(/no weapons and no blood/);
  });

  it('plays the same things and offers the same cities and scenes as the app', () => {
    expect(ACTION_IDS.toSorted()).toEqual(GAME_ACTIONS.map((x) => x.id).toSorted());
    expect(MODE_IDS.toSorted()).toEqual(Object.keys(GAME_MODES).toSorted());
    expect(CITY_IDS.toSorted()).toEqual(GAME_CITIES.map((c) => c.id).toSorted());
    for (const mode of MODE_IDS) expect(isPlayed(mode)).toBe(GAME_MODES[mode].played);
  });
});

describe("a close-up of the band, played to the song", () => {
  const PLAYED = { room: JPEG, audioUrl: 'https://v3.fal.media/files/part.wav', bpm: 82, beats: [{ t: 0.4, one: true }, { t: 1.13 }, { t: 1.86 }] };
  const broll = (more = {}) => call('/v1/broll', { owner: true, project: 'take-1', kind: 'video', body: { model: 'muse', prompt: "Close on a drummer's hands and sticks", durationSec: 5, aspect: '9:16', jobId: 'hands-1', played: PLAYED, ...more } });

  it('goes to the one that plays along, with the room and that part of the song', async () => {
    const res = await broll();
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(moved[0]).toMatchObject({ reference_image_urls: ['https://v3.fal.media/stills/0.jpg'], reference_audio_urls: [PLAYED.audioUrl], duration: 5, resolution: '720p', aspect_ratio: '9:16', audio: true });
    for (const bit of [/Image 1 is a room with a live band/, /drummer's hands and sticks\. It is the player from Image 1/, /82 beats a minute/, /The beat falls at 0\.40, 1\.13, 1\.86 seconds, and the first beat of each bar, the hardest one, at 0\.40\./, /no slow motion/, /No faces/, /Audio 1 as the soundtrack/]) expect(moved[0].prompt).toMatch(bit);
    expect(await (await call(`/v1/broll/${encodeURIComponent(out.id)}`, { method: 'GET', owner: true })).json()).toMatchObject({ status: 'ready', url: 'https://v3.fal.media/files/shot.mp4' });
    // A clip like any other when there's no room to put them in.
    await broll({ played: undefined, jobId: 'hands-2' });
    expect(moved[1]).not.toHaveProperty('reference_audio_urls');
  });

  it('only opens a song the app put in storage', async () => {
    expect((await broll({ played: { ...PLAYED, audioUrl: 'https://evil.example.com/part.wav' } })).status).toBe(400);
    expect((await broll({ played: { ...PLAYED, audioUrl: undefined }, jobId: 'hands-3' })).status).toBe(400);
    expect(moved).toHaveLength(0);
  });
});

describe('a song taken apart', () => {
  const PART = 'https://v3.fal.media/files/part.wav';
  const split = (body, who = { owner: true }) => call('/v1/song/split', { ...who, project: 'band-1', body: { audioUrl: PART, seconds: 19, jobId: 'split-1', ...body } });

  it('goes to fal once, and comes back in four', async () => {
    const res = await split({});
    expect(res.status).toBe(200);
    const { id } = await res.json();
    expect(moved.at(-1)).toMatchObject({ audio_url: PART, model: 'htdemucs', output_format: 'wav' });
    expect(await (await split({})).json()).toMatchObject({ id });
    expect(moved).toHaveLength(1);
  });

  it('only opens a song the app put in storage', async () => {
    expect((await split({ audioUrl: 'https://evil.example.com/song.mp3' })).status).toBe(400);
    expect((await split({ audioUrl: undefined })).status).toBe(400);
    expect(moved).toHaveLength(0);
  });
});

describe('the finished frame, for switching by hand', () => {
  const look = (who, more = {}) => call('/v1/look', { ...who, project: 'take-1', body: { photo: JPEG, words: 'A back patio with a drummer behind.', held: 'standIn', aspect: '9:16', jobId: 'look-1', ...more } });

  it("is the owner's: made from a frame of the take, with the artist left as they are", async () => {
    const res = await look({ owner: true });
    expect(res.status).toBe(200);
    expect((await res.json()).dataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(drawn[0]).toMatchObject({ by: 'openai', size: '1008x1792', quality: 'xhigh', pictures: 1 });
    for (const bit of [/artist does not change at all/, /becomes a real handheld wired vocal microphone/, /back patio with a drummer/, /No drawing, no illustration/]) expect(drawn[0].prompt).toMatch(bit);
    // A real mic is left alone, and another go starts with the other painter.
    await look({ owner: true }, { held: 'mic', redo: true, jobId: 'look-2' });
    expect(drawn[1].by).toBe('google');
    expect(drawn[1].prompt).toMatch(/microphone in their hand stays exactly as it is/);
  });

  it('is that room and that band when there is a picture of it, and the picture of it is made from words', async () => {
    const res = await look({ owner: true }, { photo: undefined, what: 'room', jobId: 'room-1' });
    expect(res.status).toBe(200);
    expect(drawn[0]).toMatchObject({ by: 'openai', quality: 'xhigh' });
    expect(drawn[0].pictures).toHaveLength(0);
    for (const bit of [/Nobody is at the front/, /clear patch of empty floor/, /back patio with a drummer/, /two stops darker/, /never at the camera/]) expect(drawn[0].prompt).toMatch(bit);
    await look({ owner: true }, { room: JPEG, jobId: 'look-room' });
    expect(drawn[1].pictures).toBe(2);
    expect(drawn[1].prompt).toMatch(/You get two pictures.*the place in the second picture: the same room, the same lamps, the same players/s);
    expect(drawn[1].prompt).toMatch(/artist does not change at all/);
    const { session } = { session: await signIn('b@example.com', 100) };
    expect((await look({ session }, { photo: undefined, what: 'room' })).status).toBe(403);
  });

  it('turns everybody else away, and asks for what it needs', async () => {
    const session = await signIn('a@example.com', 100);
    const res = await look({ session });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('OWNER_ONLY');
    expect((await look({ owner: true }, { photo: 'nope' })).status).toBe(400);
    expect((await look({ owner: true }, { words: ' ' })).status).toBe(400);
    expect(drawn).toHaveLength(0);
  });
});

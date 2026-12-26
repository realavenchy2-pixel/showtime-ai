import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';
import { FACES } from '../src/directors.mjs';

// What a stranger with a new account can and can't do: the free video survives signing in, one video's
// price can't turn into unlimited work, and nobody's word is taken for how long a call ran.

const ENV = {
  SHOWTIME_APP_KEY: 'owner-code',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Showtime AI <hello@showtimeai.app>',
  GOOGLE_CLIENT_ID: 'gid',
  STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_WEBHOOK_SECRET: 'whsec_x',
  APP_URL: 'https://www.showtimeai.app',
  FAL_KEY: 'fal',
  ANAM_API_KEY: 'an',
  OWNER_EMAILS: 'boss@example.com',
};

let app, db, mail, jobs, sessions, tokens, stripeSessions, brollDown, failed;

/** Every outside service as far as these tests go. */
async function fetchFake(url, init = {}) {
  const u = String(url);
  const body = typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : undefined;
  if (u.startsWith('https://api.resend.com/')) return mail.push(body), Response.json({ id: 'e' });
  if (u.startsWith('https://oauth2.googleapis.com/')) return Response.json({ aud: 'gid', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: new URL(u).searchParams.get('id_token'), email_verified: 'true', sub: new URL(u).searchParams.get('id_token') });
  if (u.startsWith('https://api.stripe.com/v1/checkout/sessions/')) return stripeSessions[u.split('/').pop()] ? Response.json(stripeSessions[u.split('/').pop()]) : Response.json({ error: {} }, { status: 404 });
  if (u.includes('/v1/auth/session-token')) return tokens.push(body), Response.json({ sessionToken: 'jwt' });
  if (u.includes('/v1/sessions/concurrency')) return Response.json({ limit: 3 });
  if (u.includes('api.anam.ai/v1/sessions?')) return Response.json({ data: sessions.filter((s) => s.clientLabel === new URL(u).searchParams.get('search')) });
  if (u.includes('api.anam.ai/v1/avatars/')) return Response.json({ id: u.split('/').pop(), availableVersions: ['cara-4'] });
  if (u.includes('api.anam.ai/v1/avatars')) return Response.json({ data: FACES.map((f) => ({ id: f.id, displayName: f.name, imageUrl: 'https://lab.anam.ai/x.jpg', renderStyle: 'realistic', availableVersions: ['cara-4'] })) });
  if (u.includes('api.anam.ai/v1/voices/')) return Response.json({ id: u.split('/').pop() });
  if (u.includes('api.anam.ai/v1/personas')) return Response.json({ data: [] });
  if (u.includes('queue.fal.run') && (init.method ?? 'GET') === 'POST') {
    jobs.push(body);
    if (brollDown) return Response.json({ detail: 'down' }, { status: 503 });
    return Response.json({ request_id: `r${jobs.length}`, status_url: `https://queue.fal.run/x/requests/r${jobs.length}/status`, response_url: `https://queue.fal.run/x/requests/r${jobs.length}` });
  }
  if (u.includes('queue.fal.run')) return Response.json(failed ? { status: 'COMPLETED', error: 'nope' } : { status: 'IN_PROGRESS' });
  return new Response('no', { status: 404 });
}

const call = (path, { method = 'GET', body, session, key, project, real = true } = {}) =>
  app(
    new Request(`https://x.app/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}), ...(key ? { 'x-showtime-key': key } : {}), ...(project ? { 'x-showtime-project': project } : {}), ...(real ? { 'x-showtime-real': '1' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
const google = async (email) => (await call('/v1/auth/google', { method: 'POST', body: { credential: email } })).json();
const broll = (session, project, jobId, more = {}) => call('/v1/broll', { method: 'POST', session, project, body: { prompt: 'rain on a window', durationSec: 5, jobId, ...more } });

const start = (env = {}) => (app = createApp({ ...ENV, ...env }, { sql: db, fetch: fetchFake }));

beforeEach(async () => {
  const pg = new PGlite();
  db = async (text, params) => (await pg.query(text, params)).rows;
  [mail, jobs, sessions, tokens] = [[], [], [], []];
  stripeSessions = {};
  brollDown = failed = false;
  start();
});

describe('signing in', () => {
  it('says the first video is free right away, however they sign in', async () => {
    expect((await google('new@example.com')).user).toEqual({ email: 'new@example.com', credits: 0, freeVideo: true });
    await call('/v1/auth/email', { method: 'POST', body: { email: 'mail@example.com' } });
    const token = decodeURIComponent(mail[0].text.match(/token=([^\s]+)/)[1]);
    const byMail = await (await call('/v1/auth/verify', { method: 'POST', body: { token } })).json();
    expect(byMail.user).toEqual({ email: 'mail@example.com', credits: 0, freeVideo: true });
    // The same person, the same answer, from everywhere the app asks.
    expect((await (await call('/v1/me', { session: byMail.session })).json()).user).toEqual(byMail.user);
    expect((await (await call('/v1/capabilities', { session: byMail.session })).json()).account).toEqual(byMail.user);
  });

  it('knows the owner from the first second', async () => {
    expect((await google('boss@example.com')).user.owner).toBe(true);
  });
});

describe('what one video can spend', () => {
  it('starts one job for a job, however many times it is asked for', async () => {
    const { session } = await google('a@example.com');
    const [one, two] = await Promise.all([broll(session, 'proj-1', 'idea1:0'), broll(session, 'proj-1', 'idea1:0')]);
    const again = await broll(session, 'proj-1', 'idea1:0');
    expect(jobs).toHaveLength(1);
    // The second is told it's on its way, or gets the same job if it just started.
    expect([200, 409]).toContain(two.status);
    expect(await again.json()).toEqual(await (one.status === 200 ? one : two).json());
    // A different cutaway is a different job.
    await broll(session, 'proj-1', 'idea2:0');
    expect(jobs).toHaveLength(2);
  });

  it('stops at a limit for a free video, and says the work is safe', async () => {
    const { session } = await google('a@example.com');
    let last;
    for (let i = 0; i < 40; i++) {
      last = await broll(session, 'proj-1', `idea${i}:0`);
      if (last.status !== 200) break;
    }
    expect(last.status).toBe(429);
    const { error } = await last.json();
    expect(error.code).toBe('SPEND_LIMIT');
    expect(error.message).toMatch(/saved/);
    // $6 for a free video, at 40 cents a clip.
    expect(jobs).toHaveLength(15);
    // Many at once can't slip past it either.
    const { session: other } = await google('b@example.com');
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => broll(other, 'proj-2', `x${i}:0`)));
    expect(all.filter((r) => r.status === 200)).toHaveLength(15);
    // The owner isn't held to it.
    expect((await call('/v1/broll', { method: 'POST', key: 'owner-code', project: 'proj-9', body: { prompt: 'x', durationSec: 5, jobId: 'o:0' } })).status).toBe(200);
  });

  it('has a limit for the whole studio in a day, and keeps a third of it for artists who have paid', async () => {
    start({ SPEND_STUDIO_DAY_USD: '1.2' });
    const codes = [];
    for (const who of ['a', 'b', 'c', 'd']) codes.push((await broll((await google(`${who}@example.com`)).session, `proj-${who}`, 'i:0')).status);
    expect(codes).toEqual([200, 200, 429, 429]);
    const { session } = await google('paid@example.com');
    await db(`UPDATE users SET credits = 3 WHERE email = 'paid@example.com'`);
    expect((await broll(session, 'proj-p', 'i:0')).status).toBe(200);
    expect((await broll(session, 'proj-p', 'j:0')).status).toBe(429);
  });

  it('gives back what a job that never worked had set aside, once', async () => {
    start({ SPEND_PROJECT_FREE_USD: '0.4' });
    const { session } = await google('a@example.com');
    brollDown = true;
    expect((await broll(session, 'proj-1', 'i:0')).status).toBeGreaterThanOrEqual(400);
    brollDown = false;
    const job = await (await broll(session, 'proj-1', 'i:0')).json();
    expect(job.id).toBeTruthy();
    expect((await broll(session, 'proj-1', 'j:0')).status).toBe(429);
    failed = true;
    for (let i = 0; i < 3; i++) await call(`/v1/broll/${encodeURIComponent(job.id)}`, { session, project: 'proj-1' });
    failed = false;
    expect((await broll(session, 'proj-1', 'i:1')).status).toBe(200);
    expect((await broll(session, 'proj-1', 'k:0')).status).toBe(429);
  });

  it('uses the free video up on one project, in one step, with two jobs starting at once', async () => {
    const { session } = await google('a@example.com');
    const both = await Promise.all([broll(session, 'proj-1', 'a:0'), broll(session, 'proj-1', 'b:0')]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const refs = (await db(`SELECT ref FROM ledger ORDER BY ref`)).map((r) => r.ref.split(':')[0]);
    expect(refs).toEqual(['free', 'real']);
    expect((await broll(session, 'proj-2', 'a:0')).status).toBe(402);
  });
});

describe('the price of an export', () => {
  const quote = async (session, body) => (await call('/v1/quote', { method: 'POST', session, project: 'proj-1', body: { real: true, ...body } })).json();
  const upscale = (session, body) => call('/v1/upscale', { method: 'POST', session, project: 'proj-1', body: { videoUrl: 'https://v3b.fal.media/files/x/v.mp4', ...body } });
  it('is one number, and it is the number taken', async () => {
    const { session } = await google('a@example.com');
    await db(`UPDATE users SET credits = 5`);
    // The free video, at 4K: the video is free, the size isn't.
    expect(await quote(session, {})).toMatchObject({ free: true, due: 0, extras: 0 });
    expect(await quote(session, { factor: 2, look: 'clean' })).toMatchObject({ free: true, due: 0, extras: 1 });
    expect(await quote(session, { factor: 2, look: 'detail' })).toMatchObject({ extras: 2 });
    expect((await upscale(session, { factor: 2, look: 'detail', exportId: 'e1' })).status).toBe(200);
    expect((await quote(session, {})).credits).toBe(3);
    // Been to 4K: 4K again is paid for, and so is anything smaller. Max detail is per export.
    expect(await quote(session, { factor: 2, look: 'clean' })).toMatchObject({ free: true, due: 0, extras: 0 });
    expect(await quote(session, { factor: 1.33, look: 'clean' })).toMatchObject({ extras: 0 });
    expect(await quote(session, { factor: 1.33, look: 'detail' })).toMatchObject({ extras: 1 });
    expect((await upscale(session, { factor: 1.33, look: 'clean', exportId: 'e2' })).status).toBe(200);
    expect((await quote(session, {})).credits).toBe(3);
    // Bigger than it's been is new.
    expect(await quote(session, { factor: 3 })).toMatchObject({ extras: 1 });
  });
});

describe('an answer that got lost', () => {
  it('asking again for the same upscale takes no second credit and starts no second job', async () => {
    const { session } = await google('a@example.com');
    await db(`UPDATE users SET credits = 3`);
    const ask = () => call('/v1/upscale', { method: 'POST', session, project: 'proj-1', body: { videoUrl: 'https://v3b.fal.media/files/x/v.mp4', factor: 2, look: 'detail', exportId: 'e1', seconds: 30, jobId: 'e1:abc:0' } });
    const one = await (await ask()).json();
    expect(await (await ask()).json()).toEqual(one);
    expect(jobs).toHaveLength(1);
    expect(Number((await db(`SELECT credits FROM users`))[0].credits)).toBe(1);
    // It never works out: the credits come back, and what was set aside for it too.
    failed = true;
    for (let i = 0; i < 2; i++) await call(`/v1/upscale/${encodeURIComponent(one.id)}`, { session, project: 'proj-1' });
    expect(Number((await db(`SELECT credits FROM users`))[0].credits)).toBe(3);
  });

  it('what they paid credits for is never stopped by the day, and what comes free is', async () => {
    start({ SPEND_DAY_USD: '3', SPEND_STUDIO_DAY_USD: '3' });
    const { session } = await google('a@example.com');
    await db(`UPDATE users SET credits = 5`);
    const ask = (jobId, more) => call('/v1/upscale', { method: 'POST', session, project: 'proj-1', body: { videoUrl: 'https://v3b.fal.media/files/x/v.mp4', factor: 2, look: 'clean', seconds: 30, jobId, ...more } });
    // Three minutes at the most detail costs us more than a whole day here. They paid for it, so it runs.
    expect((await ask('one', { look: 'detail', seconds: 180, exportId: 'e1' })).status).toBe(200);
    // The same size again is free to them ($2.40 of ours each): one fits the day, two don't.
    expect((await ask('two', { exportId: 'e2' })).status).toBe(200);
    const more = await ask('three', { exportId: 'e3' });
    expect(more.status).toBe(429);
    expect(Number((await db(`SELECT credits FROM users`))[0].credits)).toBe(3);
  });
});

describe('how long a call ran', () => {
  const ring = (session) => call('/v1/director/call', { method: 'POST', session, body: {} });
  it('comes from the service, not from the browser', async () => {
    const { session } = await google('a@example.com');
    const first = await (await ring(session)).json();
    expect(first.seconds).toBe(480);
    expect(tokens[0].clientLabel).toBe(`showtime:${first.callId}`);
    // The app says it was nothing. The service says seven minutes.
    await call('/v1/director/call/end', { method: 'POST', session, body: { callId: first.callId, seconds: 0 } });
    sessions = [{ clientLabel: `showtime:${first.callId}`, sessionLengthMs: 420_000, endTime: 'x' }];
    expect((await (await ring(session)).json()).seconds).toBe(60);
  });
  it('counts a call that is still going in full, and an honest short one for what it was', async () => {
    const { session } = await google('a@example.com');
    const first = await (await ring(session)).json();
    await call('/v1/director/call/end', { method: 'POST', session, body: { callId: first.callId, seconds: 1 } });
    sessions = [{ clientLabel: `showtime:${first.callId}`, sessionLengthMs: null, endTime: null }];
    expect((await ring(session)).status).toBe(429);
    sessions = [{ clientLabel: `showtime:${first.callId}`, sessionLengthMs: 60_000, endTime: 'x' }];
    expect((await (await ring(session)).json()).seconds).toBe(420);
  });
  it('counts toward the day, and only for the minutes it really ran', async () => {
    const { session } = await google('a@example.com');
    const spent = async () => (await db(`SELECT key, usd FROM budgets ORDER BY key`)).map((r) => [r.key.split(':')[0], Number(r.usd)]);
    const first = await (await ring(session)).json();
    // Eight minutes at 14 cents, set aside before it starts.
    expect(await spent()).toEqual([['day', 1.12], ['studio', 1.12]]);
    await call('/v1/director/call/end', { method: 'POST', session, body: { callId: first.callId, seconds: 60 } });
    expect(await spent()).toEqual([['day', 0.14], ['studio', 0.14]]);
    // The service says it was two: both days square up, once, as the next call starts (six more minutes).
    sessions = [{ clientLabel: `showtime:${first.callId}`, sessionLengthMs: 120_000, endTime: 'x' }];
    await ring(session);
    expect(await spent()).toEqual([['day', 1.12], ['studio', 1.12]]);
  });
});

describe('coming back from paying', () => {
  const back = (session, id) => call(`/v1/billing/session?id=${id}`, { session }).then((r) => r.json().then((d) => ({ status: r.status, ...d })));
  it('checks the payment is theirs and really went through, and adds the credits once', async () => {
    const { session } = await google('a@example.com');
    const [me] = await db(`SELECT id FROM users`);
    const made = { id: 'cs_test_1', mode: 'payment', client_reference_id: me.id, metadata: { user_id: me.id, item: 'pack1' }, payment_intent: 'pi_1', payment_status: 'unpaid', status: 'open' };
    stripeSessions.cs_test_1 = made;
    expect(await back(session, 'cs_test_1')).toMatchObject({ status: 200, paid: false, ready: false, user: { credits: 0 } });
    stripeSessions.cs_test_1 = { ...made, payment_status: 'paid', status: 'complete' };
    expect(await back(session, 'cs_test_1')).toMatchObject({ paid: true, ready: true, user: { credits: 1 } });
    expect(await back(session, 'cs_test_1')).toMatchObject({ paid: true, ready: true, user: { credits: 1 } });
    // Somebody else's payment is nobody's business.
    const other = await google('b@example.com');
    expect((await back(other.session, 'cs_test_1')).status).toBe(404);
    expect((await back(session, 'nonsense')).status).toBe(400);
  });
  it('starts a plan once, whichever of the two hears about it first', async () => {
    const { session } = await google('a@example.com');
    const [me] = await db(`SELECT id FROM users`);
    stripeSessions.cs_test_2 = { id: 'cs_test_2', mode: 'subscription', client_reference_id: me.id, metadata: { user_id: me.id, item: 'standard' }, invoice: 'in_1', customer: 'cus_1', payment_status: 'paid', status: 'complete' };
    expect(await back(session, 'cs_test_2')).toMatchObject({ paid: true, ready: true, user: { credits: 2, plan: 'Standard' } });
    expect(await back(session, 'cs_test_2')).toMatchObject({ user: { credits: 2 } });
    // Cancelled since: the old receipt says it was paid, and the plan stays off.
    await db(`UPDATE users SET plan = 'none'`);
    const old = await back(session, 'cs_test_2');
    expect(old.user.plan).toBeUndefined();
    expect(old.user.credits).toBe(2);
    // Paid with no invoice yet: the credits are on their way.
    stripeSessions.cs_test_3 = { ...stripeSessions.cs_test_2, id: 'cs_test_3', invoice: null };
    expect(await back(session, 'cs_test_3')).toMatchObject({ paid: true, ready: false });
  });
});

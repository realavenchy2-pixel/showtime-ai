import { PGlite } from '@electric-sql/pglite';
import { Webhook } from 'standardwebhooks';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';

// Accounts, credits and payments against a real Postgres (in memory) and Whop's signatures.

const WEBHOOK_SECRET = 'ws_test_showtime';
// Whop signs the Standard Webhooks way, keyed with the `ws_` secret's own bytes.
const signer = new Webhook(btoa(WEBHOOK_SECRET));

function fakeWhop() {
  const calls = [];
  const memberships = {};
  const handle = async (url, init) => {
    const u = new URL(url);
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push([init?.method ?? 'GET', u.pathname, body, init?.headers]);
    if (u.pathname === '/api/v1/checkout_configurations')
      return Response.json({ id: 'ch_1', account_id: 'biz_1', mode: 'payment', purchase_url: 'https://sandbox.whop.com/checkout/plan_x?session=ch_1', metadata: body.metadata });
    const m = u.pathname.match(/^\/api\/v1\/memberships\/(.+)$/);
    if (m && memberships[m[1]]) return Response.json(memberships[m[1]]);
    return Response.json({ error: { message: 'not found' } }, { status: 404 });
  };
  return { calls, memberships, handle };
}

function mailbox(whop) {
  const sent = [];
  const fn = async (url, init) => {
    const u = String(url);
    if (u.startsWith('https://sandbox-api.whop.com/')) return whop.handle(url, init);
    if (u.startsWith('https://api.resend.com/emails')) {
      sent.push(JSON.parse(init.body));
      return Response.json({ id: 'email_1' });
    }
    if (u.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      const token = new URL(u).searchParams.get('id_token');
      if (token !== 'good-google-token') return Response.json({ error: 'invalid_token' }, { status: 400 });
      return Response.json({ aud: 'client.apps.googleusercontent.com', iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: 'Artist@Example.com', email_verified: 'true', sub: 'g-123' });
    }
    return new Response('no', { status: 404 });
  };
  return { sent, fn };
}

const ENV = {
  SHOWTIME_APP_KEY: 'owner-code',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Showtime AI <hello@showtimeai.app>',
  GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
  WHOP_API_KEY: 'whop_test_key',
  WHOP_WEBHOOK_SECRET: WEBHOOK_SECRET,
  WHOP_ENVIRONMENT: 'sandbox',
  APP_URL: 'https://www.showtimeai.app',
  // The free first video has its own tests below; the rest test paying.
  FREE_FIRST_VIDEO: 'off',
};

let app, whop, mail, db;

beforeEach(async () => {
  const pg = new PGlite();
  db = (text, params) => pg.query(text, params).then((r) => r.rows);
  whop = fakeWhop();
  mail = mailbox(whop);
  app = createApp(ENV, { sql: db, fetch: mail.fn });
});

function call(path, { method = 'GET', body, session, key, project, real, headers = {} } = {}) {
  return app(
    new Request(`https://www.showtimeai.app/api${path}`, {
      method,
      headers: {
        origin: 'https://www.showtimeai.app',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(session ? { authorization: `Bearer ${session}` } : {}),
        ...(key ? { 'x-showtime-key': key } : {}),
        ...(project ? { 'x-showtime-project': project } : {}),
        ...(real ? { 'x-showtime-real': '1' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

async function signIn(email = 'artist@example.com') {
  expect((await call('/v1/auth/email', { method: 'POST', body: { email } })).status).toBe(200);
  const link = mail.sent.at(-1).text.match(/https:\S+/)[0];
  const token = new URL(link).searchParams.get('token');
  const res = await call('/v1/auth/verify', { method: 'POST', body: { token } });
  expect(res.status).toBe(200);
  return (await res.json()).session;
}

let n = 0;
async function webhook(type, data) {
  const id = `msg_${++n}`;
  const payload = JSON.stringify({ id, type, api_version: 'v1', data });
  const signature = signer.sign(id, new Date(), payload);
  return call('/v1/whop/webhook', { method: 'POST', body: payload, headers: { 'webhook-id': id, 'webhook-timestamp': String(Math.floor(Date.now() / 1000)), 'webhook-signature': signature } });
}

const me = async (session) => (await (await call('/v1/me', { session })).json()).user;

describe('signing in', () => {
  it('emails a one-time link back to the app, and the link gives a session', async () => {
    const options = await (await call('/v1/account/options')).json();
    expect(options).toEqual({ accounts: true, signIn: { email: true, google: 'client.apps.googleusercontent.com' }, payments: true });
    const session = await signIn('Artist@Example.com ');
    expect(mail.sent[0]).toMatchObject({ to: ['artist@example.com'], from: 'Showtime AI <hello@showtimeai.app>', subject: 'Your Showtime AI sign-in link' });
    expect(mail.sent[0].text).toContain('https://www.showtimeai.app/signin?token=');
    expect(await me(session)).toEqual({ email: 'artist@example.com', plan: undefined, credits: 0, freeVideo: false });
    // The link works once.
    const token = new URL(mail.sent[0].text.match(/https:\S+/)[0]).searchParams.get('token');
    const again = await call('/v1/auth/verify', { method: 'POST', body: { token } });
    expect(again.status).toBe(401);
    expect((await again.json()).error.code).toBe('LINK_EXPIRED');
  });

  it('refuses bad emails, and too many links in an hour', async () => {
    expect((await call('/v1/auth/email', { method: 'POST', body: { email: 'not an email' } })).status).toBe(400);
    for (let i = 0; i < 5; i++) await call('/v1/auth/email', { method: 'POST', body: { email: 'a@b.co' } });
    const sixth = await call('/v1/auth/email', { method: 'POST', body: { email: 'a@b.co' } });
    expect(sixth.status).toBe(429);
  });

  it('signs in with Google, to the same account as the email', async () => {
    const byEmail = await signIn('artist@example.com');
    const res = await call('/v1/auth/google', { method: 'POST', body: { credential: 'good-google-token' } });
    expect(res.status).toBe(200);
    const byGoogle = (await res.json()).session;
        expect(await me(byGoogle)).toEqual(await me(byEmail));
    expect((await call('/v1/auth/google', { method: 'POST', body: { credential: 'forged' } })).status).toBe(401);
  });

  it('needs a session or the access code for everything else, and signing out ends the session', async () => {
    const none = await call('/v1/capabilities');
    expect(none.status).toBe(401);
    expect((await none.json()).error.code).toBe('SIGN_IN');
    expect((await call('/v1/capabilities', { key: 'owner-code' })).status).toBe(200);
    expect((await call('/v1/capabilities', { key: 'wrong' })).status).toBe(401);
    const session = await signIn();
    expect((await call('/v1/capabilities', { session })).status).toBe(200);
    await call('/v1/auth/signout', { method: 'POST', session });
    expect((await call('/v1/me', { session })).status).toBe(401);
  });
});

describe('payments', () => {
  const checkoutBody = () => whop.calls.filter((c) => c[1] === '/api/v1/checkout_configurations').at(-1)[2];

  it('opens a Whop checkout for a pack and adds credits only when Whop says it was paid, once', async () => {
    const session = await signIn();
    const res = await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack3' } });
    expect(await res.json()).toEqual({ url: 'https://sandbox.whop.com/checkout/plan_x?session=ch_1' });
    const body = checkoutBody();
    expect(body).toMatchObject({
      mode: 'payment',
      metadata: { item: 'pack3' },
      redirect_url: 'https://www.showtimeai.app/paid?item=pack3',
      variant: { title: 'Showtime credits (3 videos)', billing_type: 'one_time', initial_price: 199, currency: 'usd', visibility: 'hidden' },
    });
    expect(whop.calls.at(-1)[3]).toMatchObject({ authorization: 'Bearer whop_test_key', 'api-version-date': '2026-11-13-1' });
    expect((await me(session)).credits).toBe(0);

    const paid = { id: 'pay_1', status: 'paid', billing_reason: 'one_time', metadata: body.metadata, membership_id: 'mem_pack' };
    expect((await webhook('payment.succeeded', paid)).status).toBe(200);
    expect((await me(session)).credits).toBe(3);
    // Whop delivers at least once: the same payment again is still 3.
    await webhook('payment.succeeded', paid);
    expect((await me(session)).credits).toBe(3);
    // Not paid yet adds nothing.
    await webhook('payment.succeeded', { ...paid, id: 'pay_2', status: 'pending' });
    expect((await me(session)).credits).toBe(3);
  });

  it('rejects a webhook without Whop’s signature', async () => {
    const payload = JSON.stringify({ type: 'payment.succeeded', data: { id: 'pay_x', metadata: { user_id: 'x', item: 'pack3' } } });
    const res = await call('/v1/whop/webhook', { method: 'POST', body: payload, headers: { 'webhook-id': 'msg_x', 'webhook-timestamp': String(Math.floor(Date.now() / 1000)), 'webhook-signature': 'v1,forged' } });
    expect(res.status).toBe(400);
  });

  it('grants a plan’s credits when it starts and renews, not on a plan change, and follows cancellation', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'standard' } });
    const body = checkoutBody();
    expect(body.variant).toMatchObject({ billing_type: 'renewal', renewal_price: 149, initial_price: 0, billing_period: 30 });
    whop.memberships.mem_1 = { id: 'mem_1', status: 'active', metadata: body.metadata, manage_url: 'https://whop.com/billing/manage/mem_1' };
    await webhook('payment.succeeded', { id: 'pay_s1', status: 'paid', billing_reason: 'subscription_create', metadata: body.metadata, membership_id: 'mem_1' });
    expect(await me(session)).toMatchObject({ plan: 'Standard', credits: 2 });
    // A renewal without metadata on the payment: read from the membership.
    await webhook('payment.succeeded', { id: 'pay_s2', status: 'paid', billing_reason: 'subscription_update', metadata: null, membership_id: 'mem_1' });
    expect((await me(session)).credits).toBe(2);
    await webhook('payment.succeeded', { id: 'pay_s3', status: 'paid', billing_reason: 'subscription_cycle', metadata: null, membership_id: 'mem_1' });
    expect((await me(session)).credits).toBe(4);
    // One plan at a time: changes go through the artist's Whop page.
    expect((await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'premium' } })).status).toBe(409);
    const portal = await call('/v1/billing/portal', { method: 'POST', session });
    expect(await portal.json()).toEqual({ url: 'https://whop.com/billing/manage/mem_1' });
    // Cancelling keeps the plan until the period ends, then it's gone; credits stay.
    await webhook('membership.updated', { ...whop.memberships.mem_1, status: 'canceling' });
    expect((await me(session)).plan).toBe('Standard');
    await webhook('membership.updated', { ...whop.memberships.mem_1, status: 'canceled' });
    const after = await me(session);
    expect(after.plan).toBeUndefined();
    expect(after.credits).toBe(4);
  });
});

describe('paying for a video', () => {
  async function withCredits(n) {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack1' } });
    const { metadata } = whop.calls.filter((c) => c[1] === '/api/v1/checkout_configurations').at(-1)[2];
    for (let i = 0; i < n; i++) await webhook('payment.succeeded', { id: `pay_c${i}`, status: 'paid', billing_reason: 'one_time', metadata });
    return session;
  }

  it('needs credits before the light steps, and charges a video once on its first heavy step', async () => {
    const broke = await signIn('broke@example.com');
    const light = await call('/v1/song/read', { method: 'POST', session: broke, body: {} });
    expect(light.status).toBe(402);
    expect((await call('/v1/switch/abc', { session: broke, project: 'proj-1' })).status).toBe(402);

    const session = await withCredits(2);
    expect((await me(session)).credits).toBe(2);
    // The first heavy step charges the video (the provider isn't set up here, so the step itself answers 501).
    expect((await call('/v1/switch/abc', { session, project: 'proj-1' })).status).toBe(501);
    expect((await me(session)).credits).toBe(1);
    // The same video again, and its status polls, cost nothing.
    await call('/v1/switch/abc', { session, project: 'proj-1' });
    await call('/v1/broll/abc', { session, project: 'proj-1' });
    expect((await me(session)).credits).toBe(1);
    // Two requests for a new video at the same moment charge it once.
    await Promise.all([call('/v1/switch/x', { session, project: 'proj-2' }), call('/v1/switch/y', { session, project: 'proj-2' })]);
    expect((await me(session)).credits).toBe(0);
    const out = await call('/v1/switch/abc', { session, project: 'proj-3' });
    expect(out.status).toBe(402);
    expect((await out.json()).error.code).toBe('NO_CREDITS');
    // A heavy step must say which video it's for.
    expect((await call('/v1/broll/abc', { session })).status).toBe(400);
  });

  it('charges half for a video shot where the artist is, and keeps the switch off it', async () => {
    const session = await withCredits(1);
    // Past the charge, the step itself answers (no provider in this test).
    expect([402, 409]).not.toContain((await call('/v1/broll/abc', { session, project: 'real-1', real: true })).status);
    expect((await me(session)).credits).toBe(0.5);
    const sw = await call('/v1/switch/abc', { session, project: 'real-1' });
    expect(sw.status).toBe(409);
    expect((await sw.json()).error.code).toBe('REAL_VIDEO');
  });

  it('charges a bigger size once per video and max detail every time, with Premium’s sizes included', async () => {
    const session = await withCredits(5);
    const up = (input) => call('/v1/upscale', { method: 'POST', session, project: 'p-up', body: { videoUrl: 'https://v3.fal.media/x.mp4', ...input } });
    await up({ factor: 2, look: 'clean', exportId: 'e1' });
    // The video (1) and its first time at 2x (1).
    expect((await me(session)).credits).toBe(3);
    await up({ factor: 2, look: 'clean', exportId: 'e2' });
    expect((await me(session)).credits).toBe(3);
    await up({ factor: 2, look: 'detail', exportId: 'e3' });
    expect((await me(session)).credits).toBe(2);
    await up({ factor: 2, look: 'detail', exportId: 'e3' });
    expect((await me(session)).credits).toBe(2);
  });

  it('never charges the owner’s access code', async () => {
    expect((await call('/v1/switch/abc', { key: 'owner-code', project: 'p-owner' })).status).toBe(501);
  });
});

describe('the free first video (shot where you are, no switch)', () => {
  beforeEach(() => {
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined }, { sql: db, fetch: mail.fn });
  });

  it('is free once, keeps the studio open while it is made, and asks for credits after', async () => {
    const session = await signIn('new@example.com');
    expect((await me(session)).freeVideo).toBe(true);
    // Before paying anything, the light steps answer (the provider isn't set up here, so not 402).
    expect((await call('/v1/song/read', { method: 'POST', session, body: {} })).status).not.toBe(402);
    // The first heavy step of a no-switch video is free.
    expect([402, 409]).not.toContain((await call('/v1/broll/abc', { session, project: 'free-1', real: true })).status);
    expect(await me(session)).toMatchObject({ credits: 0, freeVideo: false });
    // Working on it, the studio still answers; the same video again costs nothing.
    expect((await call('/v1/song/read', { method: 'POST', session, project: 'free-1', body: {} })).status).not.toBe(402);
    expect([402, 409]).not.toContain((await call('/v1/broll/abc', { session, project: 'free-1', real: true })).status);
    // A second video, and the studio for it, need credits.
    expect((await call('/v1/broll/abc', { session, project: 'free-2', real: true })).status).toBe(402);
    expect((await call('/v1/song/read', { method: 'POST', session, project: 'free-2', body: {} })).status).toBe(402);
  });

  it('never covers a switched video, and two at once get one free', async () => {
    const session = await signIn('switch@example.com');
    expect((await call('/v1/switch/abc', { session, project: 'sw-1' })).status).toBe(402);
    expect((await me(session)).freeVideo).toBe(true);
    const both = await Promise.all([call('/v1/broll/a', { session, project: 'real-a', real: true }), call('/v1/broll/b', { session, project: 'real-b', real: true })]);
    expect(both.filter((r) => r.status === 402)).toHaveLength(1);
  });
});

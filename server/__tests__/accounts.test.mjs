import { PGlite } from '@electric-sql/pglite';
import Stripe from 'stripe';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.mjs';

// Accounts, credits and payments against a real Postgres (in memory) and Stripe's own signatures.

const WEBHOOK_SECRET = 'whsec_test_showtime';
const signer = new Stripe('sk_test_signer');

const PRICES = {
  showtime_standard_monthly: { id: 'price_std', product: 'prod_std', lookup_key: 'showtime_standard_monthly', metadata: { credits: '2', plan: 'Standard' } },
  showtime_premium_monthly: { id: 'price_pre', product: 'prod_pre', lookup_key: 'showtime_premium_monthly', metadata: { credits: '2', plan: 'Premium' } },
  showtime_pack_1: { id: 'price_p1', product: 'prod_p1', lookup_key: 'showtime_pack_1', metadata: { credits: '1' } },
  showtime_pack_3: { id: 'price_p3', product: 'prod_p3', lookup_key: 'showtime_pack_3', metadata: { credits: '3' } },
};

function fakeStripe() {
  const calls = [];
  const subs = {};
  const stripe = {
    calls,
    subs,
    webhooks: signer.webhooks,
    prices: { list: async ({ lookup_keys }) => ({ data: lookup_keys.map((k) => PRICES[k]).filter(Boolean) }) },
    customers: {
      create: async (params) => (calls.push(['customer', params]), { id: 'cus_1' }),
      retrieve: async (id) => ({ id, metadata: {} }),
    },
    checkout: {
      sessions: {
        create: async (params) => (calls.push(['checkout', params]), { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }),
        listLineItems: async () => ({ data: [{ price: PRICES.showtime_pack_3, quantity: 1 }] }),
      },
    },
    subscriptions: { retrieve: async (id) => subs[id] },
    billingPortal: {
      configurations: { list: async () => ({ data: [] }), create: async (params) => (calls.push(['portalConfig', params]), { id: 'bpc_1' }) },
      sessions: { create: async (params) => (calls.push(['portal', params]), { url: 'https://billing.stripe.com/p/session/1' }) },
    },
  };
  return stripe;
}

function mailbox() {
  const sent = [];
  const fn = async (url, init) => {
    const u = String(url);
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
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  APP_URL: 'https://www.showtimeai.app',
};

let app, stripe, mail, db;

beforeEach(async () => {
  const pg = new PGlite();
  db = (text, params) => pg.query(text, params).then((r) => r.rows);
  stripe = fakeStripe();
  mail = mailbox();
  app = createApp(ENV, { sql: db, stripe, fetch: mail.fn });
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

async function webhook(type, object) {
  const payload = JSON.stringify({ id: `evt_${Math.random()}`, object: 'event', type, data: { object } });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': header } });
}

const me = async (session) => (await (await call('/v1/me', { session })).json()).user;

describe('signing in', () => {
  it('emails a one-time link back to the app, and the link gives a session', async () => {
    const options = await (await call('/v1/account/options')).json();
    expect(options).toEqual({ accounts: true, signIn: { email: true, google: 'client.apps.googleusercontent.com' }, payments: true });
    const session = await signIn('Artist@Example.com ');
    expect(mail.sent[0]).toMatchObject({ to: ['artist@example.com'], from: 'Showtime AI <hello@showtimeai.app>', subject: 'Your Showtime AI sign-in link' });
    expect(mail.sent[0].text).toContain('https://www.showtimeai.app/signin?token=');
    expect(await me(session)).toEqual({ email: 'artist@example.com', plan: undefined, credits: 0 });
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
    await call('/v1/stripe/webhook', { method: 'POST' }); // nothing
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
  it('opens Stripe Checkout for a pack and adds credits only when Stripe says it was paid, once', async () => {
    const session = await signIn();
    const res = await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack3' } });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_1' });
    const checkout = stripe.calls.find((c) => c[0] === 'checkout')[1];
    expect(checkout).toMatchObject({ mode: 'payment', customer: 'cus_1', line_items: [{ price: 'price_p3', quantity: 1 }], success_url: 'https://www.showtimeai.app/paid?item=pack3', cancel_url: 'https://www.showtimeai.app/paywall' });
    expect((await me(session)).credits).toBe(0);

    const paid = { id: 'cs_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', customer: 'cus_1', client_reference_id: checkout.client_reference_id };
    expect((await webhook('checkout.session.completed', paid)).status).toBe(200);
    expect((await me(session)).credits).toBe(3);
    // Stripe retries a webhook: still 3.
    await webhook('checkout.session.completed', paid);
    expect((await me(session)).credits).toBe(3);
    // Unpaid (a delayed bank payment) adds nothing yet.
    await webhook('checkout.session.completed', { ...paid, id: 'cs_2', payment_status: 'unpaid' });
    expect((await me(session)).credits).toBe(3);
  });

  it('rejects a webhook without Stripe’s signature', async () => {
    const res = await call('/v1/stripe/webhook', { method: 'POST', body: JSON.stringify({ type: 'checkout.session.completed' }), headers: { 'stripe-signature': 't=1,v1=forged' } });
    expect(res.status).toBe(400);
  });

  it('grants a plan’s credits when it starts and renews, not on a plan change, and follows cancellation', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'standard' } });
    expect(stripe.calls.find((c) => c[0] === 'checkout')[1]).toMatchObject({ mode: 'subscription', line_items: [{ price: 'price_std', quantity: 1 }] });
    stripe.subs.sub_1 = { id: 'sub_1', customer: 'cus_1', status: 'active', items: { data: [{ price: PRICES.showtime_standard_monthly }] } };
    const invoice = (id, reason) => ({ id, object: 'invoice', billing_reason: reason, parent: { subscription_details: { subscription: 'sub_1' } } });
    await webhook('invoice.paid', invoice('in_1', 'subscription_create'));
    expect(await me(session)).toMatchObject({ plan: 'Standard', credits: 2 });
    await webhook('invoice.paid', invoice('in_1', 'subscription_create'));
    await webhook('invoice.paid', invoice('in_2', 'subscription_update'));
    expect((await me(session)).credits).toBe(2);
    await webhook('invoice.paid', invoice('in_3', 'subscription_cycle'));
    expect((await me(session)).credits).toBe(4);
    // One plan at a time: changes go through the portal.
    expect((await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'premium' } })).status).toBe(409);
    const portal = await call('/v1/billing/portal', { method: 'POST', session });
    expect(await portal.json()).toEqual({ url: 'https://billing.stripe.com/p/session/1' });
    expect(stripe.calls.find((c) => c[0] === 'portal')[1]).toMatchObject({ customer: 'cus_1', return_url: 'https://www.showtimeai.app/account', configuration: 'bpc_1' });
    await webhook('customer.subscription.deleted', { ...stripe.subs.sub_1 });
    const after = await me(session);
    expect(after.plan).toBeUndefined();
    expect(after.credits).toBe(4);
  });
});

describe('paying for a video', () => {
  async function withCredits(n) {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack1' } });
    const ref = stripe.calls.find((c) => c[0] === 'checkout')[1].client_reference_id;
    stripe.checkout.sessions.listLineItems = async () => ({ data: [{ price: PRICES.showtime_pack_1, quantity: n }] });
    await webhook('checkout.session.completed', { id: `cs_${n}`, mode: 'payment', payment_status: 'paid', customer: 'cus_1', client_reference_id: ref });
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

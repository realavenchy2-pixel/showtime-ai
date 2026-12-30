import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAccounts } from '../src/accounts.mjs';
import { createApp } from '../src/app.mjs';
import { FACES, LINEUP } from '../src/directors.mjs';
import { PRICES } from '../src/prices.mjs';
import { formEncode, signStripe, verifyStripeSignature } from '../src/stripe.mjs';
import { wav } from './wav.mjs';

// Accounts, balances and payments against a real Postgres (in memory) and Stripe's signatures.

const WEBHOOK_SECRET = 'whsec_test_showtime';

/** Stripe's REST API as far as the server uses it, recording each call with its form body. */
function fakeStripe() {
  const calls = [];
  const paymentIntents = {};
  /** Customers this key doesn't know. */
  const gone = new Set();
  let n = 0;
  const handle = async (url, init) => {
    const u = new URL(url);
    const body = init?.body ? Object.fromEntries(new URLSearchParams(init.body)) : undefined;
    calls.push([init?.method ?? 'GET', u.pathname, body, init?.headers]);
    if (u.pathname === '/v1/checkout/sessions') {
      if (gone.has(body.customer)) return Response.json({ error: { type: 'invalid_request_error', code: 'resource_missing', param: 'customer', message: `No such customer: '${body.customer}'` } }, { status: 400 });
      n += 1;
      return Response.json({ id: `cs_test_${n}`, url: `https://checkout.stripe.com/c/pay/cs_test_${n}` });
    }
    const m = u.pathname.match(/^\/v1\/payment_intents\/(.+)$/);
    if (m && paymentIntents[m[1]]) return Response.json(paymentIntents[m[1]]);
    return Response.json({ error: { message: 'not found' } }, { status: 404 });
  };
  return { calls, paymentIntents, gone, handle };
}

function mailbox(stripe) {
  const sent = [];
  const fn = async (url, init) => {
    const u = String(url);
    if (u.startsWith('https://api.stripe.com/')) return stripe.handle(url, init);
    if (u.startsWith('https://api.resend.com/emails')) {
      sent.push(JSON.parse(init.body));
      return Response.json({ id: 'email_1' });
    }
    if (u.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      const token = new URL(u).searchParams.get('id_token');
      if (token !== 'good-google-token') return Response.json({ error: 'invalid_token' }, { status: 400 });
      return Response.json({ aud: 'client.apps.googleusercontent.com', iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: 'Artist@Example.com', email_verified: 'true', sub: 'g-123', given_name: ' Avery ' });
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
  STRIPE_SECRET_KEY: 'sk_live_showtime',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  APP_URL: 'https://www.showtimeai.app',
  // The free first hook has its own tests below; the rest test paying.
  FREE_FIRST_VIDEO: 'off',
};
/** With the switch open, so a switched video has its price. What happens while it's closed is in margins.test.mjs. */
const OPEN = { ...ENV, SWITCH: 'on', BEEBLE_API_KEY: 'bk' };

let app, stripe, mail, db;

/** The same accounts the app uses, on the same database, for checks the routes don't expose. */
function accountsFor() {
  return createAccounts({ sql: db, env: ENV });
}

beforeEach(async () => {
  const pg = new PGlite();
  db = (text, params) => pg.query(text, params).then((r) => r.rows);
  stripe = fakeStripe();
  mail = mailbox(stripe);
  app = createApp(ENV, { sql: db, fetch: mail.fn });
});

function call(path, { method = 'GET', body, session, key, project, kind = 'switched', headers = {} } = {}) {
  return app(
    new Request(`https://www.showtimeai.app/api${path}`, {
      method,
      headers: {
        origin: 'https://www.showtimeai.app',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(session ? { authorization: `Bearer ${session}` } : {}),
        ...(key ? { 'x-showtime-key': key } : {}),
        ...(project ? { 'x-showtime-project': project } : {}),
        'x-showtime-kind': kind,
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
/** A Stripe event, signed the way Stripe signs it. */
async function webhook(type, object) {
  const payload = JSON.stringify({ id: `evt_${++n}`, object: 'event', type, data: { object } });
  return call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': await signStripe(payload, WEBHOOK_SECRET) } });
}

/** The metadata the server put on its newest Checkout Session. */
const lastCheckout = () => stripe.calls.filter((c) => c[1] === '/v1/checkout/sessions').at(-1)[2];
const metaOf = (body) => ({ user_id: body['metadata[user_id]'], item: body['metadata[item]'], amount: body['metadata[amount]'] });

const me = async (session) => (await (await call('/v1/me', { session })).json()).user;

describe('signing in', () => {
  it('emails a one-time link back to the app, and the link gives a session', async () => {
    const options = await (await call('/v1/account/options')).json();
    expect(options).toEqual({ accounts: true, signIn: { email: true, google: 'client.apps.googleusercontent.com' }, payments: true, switch: { on: false, when: 'early January' }, anime: false, bigger: false, talk: false });
    const session = await signIn('Artist@Example.com ');
    expect(mail.sent[0]).toMatchObject({ to: ['artist@example.com'], from: 'Showtime AI <hello@showtimeai.app>', subject: 'Your Showtime AI sign-in link' });
    expect(mail.sent[0].text).toContain('https://www.showtimeai.app/signin?token=');
    expect(await me(session)).toEqual({ email: 'artist@example.com', balance: 0, freeVideo: false });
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

  describe('with Google in the same tab, the way a phone does it', () => {
    /** Google's page posting its form back, from its own address. */
    const back = (fields, cookie) =>
      app(
        new Request('https://www.showtimeai.app/api/v1/auth/google/return', {
          method: 'POST',
          headers: { origin: 'https://accounts.google.com', 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
          body: new URLSearchParams(fields).toString(),
        }),
      );
    const landed = (res) => {
      expect(res.status).toBe(303);
      // On this site, whatever address Google came from.
      expect(res.headers.get('location')).toMatch(/^\/signin\?/);
      return new URL(res.headers.get('location'), 'https://www.showtimeai.app').searchParams;
    };

    it('goes on to the app with a token that signs them in once, to the same account', async () => {
      const byEmail = await signIn('artist@example.com');
      const at = landed(await back({ credential: 'good-google-token', g_csrf_token: 'word' }, 'other=1; g_csrf_token=word'));
      expect(at.get('by')).toBe('google');
      const token = at.get('token');
      const res = await call('/v1/auth/verify', { method: 'POST', body: { token } });
      expect(res.status).toBe(200);
      expect(await me((await res.json()).session)).toEqual(await me(byEmail));
      expect((await call('/v1/auth/verify', { method: 'POST', body: { token } })).status).toBe(401);
      // Some browsers don't send a cookie along with a form from another site. The app checks who left for Google.
      expect(landed(await back({ credential: 'good-google-token', g_csrf_token: 'word' })).get('token')).toBeTruthy();
    });

    it("sends anything else back to try again, without a token", async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      for (const res of [await back({ credential: 'good-google-token', g_csrf_token: 'word' }, 'g_csrf_token=another'), await back({ credential: 'forged', g_csrf_token: 'word' }, 'g_csrf_token=word'), await back({})]) {
        const at = landed(res);
        expect([at.get('problem'), at.get('token')]).toEqual(['1', null]);
      }
      vi.restoreAllMocks();
    });

    it('is on once Google has the address on its list, and asks it no more than it has to', async () => {
      let list = false;
      let now = Date.now();
      const asks = [];
      const google = async (url, init) => {
        asks.push(new URL(url));
        expect(init.redirect).toBe('manual');
        return new Response(null, { status: 302, headers: { location: list ? 'https://accounts.google.com/v3/signin/identifier?x=1' : 'https://accounts.google.com/signin/oauth/error?authError=x' } });
      };
      const accounts = createAccounts({ sql: db, env: ENV, fetch: google, now: () => now });
      const sameTab = async () => (await accounts.signInOptions('https://www.showtimeai.app')).sameTab;
      expect(await sameTab()).toBeUndefined();
      expect(asks[0].searchParams.get('redirect_uri')).toBe('https://www.showtimeai.app/api/v1/auth/google/return');
      list = true;
      expect([await sameTab(), asks.length]).toEqual([undefined, 1]);
      now += 61_000;
      expect([await sameTab(), asks.length]).toEqual([true, 2]);
      now += 60 * 60 * 1000;
      expect([await sameTab(), asks.length]).toEqual([true, 2]);
      // Google not answering changes nothing.
      now += 24 * 60 * 60 * 1000;
      const down = createAccounts({ sql: db, env: ENV, fetch: async () => Promise.reject(new Error('down')), now: () => now });
      expect((await down.signInOptions('https://www.showtimeai.app')).sameTab).toBeUndefined();
    });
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

describe('what the director remembers', () => {
  const put = (session, memory) => call('/v1/me/memory', { method: 'PUT', session, body: { memory } });

  it('knows what to call them from Google, and nothing from an email', async () => {
    const { session, user } = await (await call('/v1/auth/google', { method: 'POST', body: { credential: 'good-google-token' } })).json();
    expect(user.name).toBe('Avery');
    expect((await me(session)).name).toBe('Avery');
    expect(await me(await signIn('other@example.com'))).not.toHaveProperty('name');
  });

  it('comes along on every device, whatever order the pieces were in, and only what it is made of', async () => {
    const session = await signIn();
    expect(await me(session)).not.toHaveProperty('memory');
    const memory = { name: 'Avery', namedAt: 5, videos: [{ id: 'p1', title: 'Big Keefing', kind: 'hook', at: 10, saved: true, fix: 'Chin up a little' }], notes: [{ id: 'hates smiling', text: 'Hates smiling', at: 11 }] };
    const res = await put(session, { ...memory, password: 'x', videos: [...memory.videos, { id: 'p2' }, 'x'], notes: [...memory.notes, { id: 'y', text: 'z'.repeat(900), at: 12 }] });
    expect(res.status).toBe(200);
    const kept = (await me(await signIn())).memory;
    expect(kept).toEqual({ ...memory, notes: [memory.notes[0], { id: 'y', text: 'z'.repeat(140), at: 12 }] });
    // The same thing back is the same thing: the app doesn't send it again.
    expect(JSON.stringify((await (await put(session, kept)).json()).memory)).toBe(JSON.stringify(kept));
    // Theirs alone.
    expect(await me(await signIn('other@example.com'))).not.toHaveProperty('memory');
    expect((await call('/v1/me/memory', { method: 'PUT', body: { memory } })).status).toBe(401);
    // Forgotten is forgotten, and it remembers that much, so another device doesn't bring it back.
    await put(session, { videos: [], notes: [], clearedAt: 99 });
    expect((await me(session)).memory).toEqual({ videos: [], notes: [], clearedAt: 99 });
  });

  it('never keeps more than a page of it', async () => {
    const session = await signIn();
    const many = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, title: `v${i}`, kind: 'hook', text: 'x'.repeat(500), at: i + 1 }));
    const { memory } = await (await put(session, { videos: many, notes: many })).json();
    expect([memory.videos.length, memory.notes.length]).toEqual([12, 20]);
    expect(JSON.stringify(memory).length).toBeLessThan(6000);
  });
});

describe('payments', () => {
  it('opens a Stripe Checkout for the exact amount and adds it only when Stripe says it was paid, once', async () => {
    const session = await signIn();
    const res = await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add', amount: 9 } });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    const body = lastCheckout();
    expect(body).toMatchObject({
      mode: 'payment',
      'metadata[item]': 'add',
      'metadata[amount]': '9',
      'payment_intent_data[metadata][amount]': '9',
      'line_items[0][price_data][unit_amount]': '900',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][product_data][name]': '$9 to spend on Showtime AI',
      success_url: 'https://www.showtimeai.app/paid?session_id={CHECKOUT_SESSION_ID}',
      customer_email: 'artist@example.com',
    });
    // Nothing that renews, ever.
    expect(JSON.stringify(body)).not.toMatch(/recurring|subscription/);
    expect(stripe.calls.at(-1)[3]).toMatchObject({ authorization: 'Bearer sk_live_showtime' });
    expect((await me(session)).balance).toBe(0);

    const paid = { id: 'cs_test_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1', customer: 'cus_1', metadata: metaOf(body) };
    expect((await webhook('checkout.session.completed', paid)).status).toBe(200);
    expect((await me(session)).balance).toBe(9);
    // Stripe delivers at least once: the same payment again is still $9.
    await webhook('checkout.session.completed', paid);
    await webhook('checkout.session.async_payment_succeeded', paid);
    expect((await me(session)).balance).toBe(9);
    // Not paid yet (a bank transfer still clearing) adds nothing.
    await webhook('checkout.session.completed', { ...paid, id: 'cs_2', payment_intent: 'pi_2', payment_status: 'unpaid' });
    expect((await me(session)).balance).toBe(9);
    // The next checkout reuses the Stripe customer.
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add50' } });
    expect(lastCheckout()).toMatchObject({ customer: 'cus_1' });
  });

  it('checks somebody out as a new customer when Stripe no longer knows the one they were', async () => {
    const session = await signIn();
    // From practice mode: the live key has never heard of it.
    await db(`UPDATE users SET billing_ref = 'cus_practice'`);
    stripe.gone.add('cus_practice');
    const pay = () => call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add', amount: 9 } });
    expect((await pay()).status).toBe(200);
    expect(lastCheckout()).toMatchObject({ customer_creation: 'always', customer_email: 'artist@example.com' });
    await webhook('checkout.session.completed', { id: 'cs_new', livemode: true, mode: 'payment', payment_status: 'paid', payment_intent: 'pi_new', customer: 'cus_live', metadata: metaOf(lastCheckout()) });
    expect((await me(session)).balance).toBe(9);
    await pay();
    expect(lastCheckout()).toMatchObject({ customer: 'cus_live' });
    // Anything else that's wrong is still wrong.
    stripe.handle = async () => Response.json({ error: { message: 'down' } }, { status: 500 });
    expect((await pay()).status).toBe(502);
  });

  it('puts more on the balance than a bigger load costs, and takes whole dollars from $5 up', async () => {
    const session = await signIn();
    const add = async (body) => {
      await call('/v1/billing/checkout', { method: 'POST', session, body });
      const made = lastCheckout();
      await webhook('checkout.session.completed', { id: `cs_${n}`, mode: 'payment', payment_status: 'paid', payment_intent: `pi_x${n}`, metadata: metaOf(made) });
      return [Number(made['line_items[0][price_data][unit_amount]']) / 100, (await me(session)).balance];
    };
    // Three hooks for $24.
    expect(await add({ item: 'add24' })).toEqual([24, 27]);
    expect(await add({ item: 'add50' })).toEqual([50, 82]);
    expect(await add({ item: 'add100' })).toEqual([100, 202]);
    // What they're short of, rounded up to a whole dollar and never under $5.
    expect(await add({ item: 'add', amount: 2 })).toEqual([5, 207]);
    expect(await add({ item: 'add', amount: 16.5 })).toEqual([17, 224]);
    expect(await add({ item: 'add', amount: 1e9 })).toEqual([500, 724]);
    for (const item of ['pack1', 'standard', 'constructor', undefined]) expect((await call('/v1/billing/checkout', { method: 'POST', session, body: { item } })).status).toBe(400);
  });

  it('a code that takes the whole price off still puts it on the balance', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add50' } });
    const free = { id: 'cs_gift', mode: 'payment', payment_status: 'no_payment_required', payment_intent: null, metadata: metaOf(lastCheckout()) };
    await webhook('checkout.session.completed', free);
    await webhook('checkout.session.completed', free);
    expect((await me(session)).balance).toBe(55);
  });

  it('takes a refund back off the balance once, never below zero', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add50' } });
    const meta = metaOf(lastCheckout());
    await webhook('checkout.session.completed', { id: 'cs_r', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_r', metadata: meta });
    expect((await call('/v1/videos/charge', { method: 'POST', session, project: 'proj-r', kind: 'hook', body: {} })).status).toBe(200);
    expect((await me(session)).balance).toBe(46);
    stripe.paymentIntents.pi_r = { id: 'pi_r', metadata: meta };
    // A partial refund changes nothing; a full one takes back what's left of it, once.
    await webhook('charge.refunded', { id: 'ch_r', refunded: false, payment_intent: 'pi_r', metadata: {} });
    expect((await me(session)).balance).toBe(46);
    await webhook('charge.refunded', { id: 'ch_r', refunded: true, payment_intent: 'pi_r', metadata: {} });
    await webhook('charge.refunded', { id: 'ch_r', refunded: true, payment_intent: 'pi_r', metadata: {} });
    expect((await me(session)).balance).toBe(0);
  });

  it('rejects a webhook without Stripe’s signature, or an old one', async () => {
    const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_x', mode: 'payment', payment_status: 'paid', metadata: { user_id: 'x', item: 'add50' } } } });
    expect((await call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': 't=1,v1=forged' } })).status).toBe(400);
    const old = await signStripe(payload, WEBHOOK_SECRET, Date.now() - 10 * 60 * 1000);
    expect((await call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': old } })).status).toBe(400);
    await expect(verifyStripeSignature(payload, await signStripe(payload, 'whsec_other'), WEBHOOK_SECRET)).rejects.toThrow();
  });

  it('encodes nested fields the way Stripe reads them', () => {
    expect(formEncode({ a: { b: 1 }, list: [{ q: 2 }], skip: undefined }).toString()).toBe('a%5Bb%5D=1&list%5B0%5D%5Bq%5D=2');
  });
});

describe('practice mode: a test key, where anybody can look up a card number that works', () => {
  const on = (env) => (app = createApp({ ...ENV, STRIPE_SECRET_KEY: 'sk_test_showtime', ...env }, { sql: db, fetch: mail.fn }));
  const options = async () => (await call('/v1/account/options')).json();
  const madeUp = async (id) => ({ id, livemode: false, mode: 'payment', payment_status: 'paid', payment_intent: `pi_${id}`, metadata: { user_id: (await db('SELECT id FROM users'))[0].id, item: 'add100' } });

  it('is not open to pay, and a payment that slips in adds nothing', async () => {
    on();
    expect((await options()).payments).toBe(false);
    const session = await signIn();
    const res = await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add', amount: 9 } });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatchObject({ code: 'PAY_CLOSED', message: expect.stringContaining("isn't open yet") });
    expect(stripe.calls).toEqual([]);
    // A page of it that was already open, and its webhook still coming in.
    expect((await webhook('checkout.session.completed', await madeUp('cs_test_a'))).status).toBe(200);
    expect((await call('/v1/billing/session?id=cs_test_a', { session })).status).toBe(409);
    expect((await me(session)).balance).toBe(0);
  });

  it('is worth nothing on the live key either', async () => {
    const session = await signIn();
    await webhook('checkout.session.completed', await madeUp('cs_test_b'));
    expect((await me(session)).balance).toBe(0);
    expect((await options()).payments).toBe(true);
  });

  it('counts only where the server says it is for trying things out', async () => {
    on({ STRIPE_TEST: 'open' });
    expect((await options()).payments).toBe(true);
    const session = await signIn();
    expect((await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add100' } })).status).toBe(200);
    await webhook('checkout.session.completed', await madeUp('cs_test_c'));
    expect((await me(session)).balance).toBe(120);
  });
});

describe('paying for a video', () => {
  beforeEach(() => {
    app = createApp(OPEN, { sql: db, fetch: mail.fn });
  });

  /** Somebody who paid this much. */
  async function withBalance(amount, email) {
    const session = await signIn(email);
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add', amount } });
    await webhook('checkout.session.completed', { id: `cs_c${n}`, mode: 'payment', payment_status: 'paid', payment_intent: `pi_c${n}`, metadata: metaOf(lastCheckout()) });
    return session;
  }
  const charge = (session, project, kind) => call('/v1/videos/charge', { method: 'POST', session, project, kind, body: {} });
  const quote = async (session, project, body) => (await call('/v1/quote', { method: 'POST', session, project, body })).json();

  it('takes each video’s own price, once', async () => {
    const session = await withBalance(9 + 17 + 39);
    expect((await charge(session, 'proj-1', 'hook')).status).toBe(200);
    expect((await me(session)).balance).toBe(56);
    // The same video again, and checking on its jobs, cost nothing.
    await charge(session, 'proj-1', 'hook');
    await call('/v1/broll/abc', { session, project: 'proj-1', kind: 'hook' });
    expect((await me(session)).balance).toBe(56);
    // Two requests for a new video at the same moment charge it once.
    await Promise.all([charge(session, 'proj-2', 'video'), charge(session, 'proj-2', 'video')]);
    expect((await me(session)).balance).toBe(39);
    await charge(session, 'proj-3', 'switched');
    expect((await me(session)).balance).toBe(0);
    const out = await charge(session, 'proj-4', 'hook');
    expect(out.status).toBe(402);
    expect((await out.json()).error.code).toBe('NO_BALANCE');
    // A paid step must say which video it's for.
    expect((await charge(session)).status).toBe(400);
  });

  it('a video that grows pays the difference, and one that shrinks owes nothing', async () => {
    const session = await withBalance(60);
    await charge(session, 'grow-1', 'hook');
    // The hook turns into the whole song.
    expect(await quote(session, 'grow-1', { kind: 'video' })).toMatchObject({ kind: 'real', paid: 9, due: 8 });
    await charge(session, 'grow-1', 'video');
    expect((await me(session)).balance).toBe(43);
    expect(await quote(session, 'grow-1', { kind: 'hook' })).toMatchObject({ due: 0 });
    // Then one scene goes somewhere new.
    expect(await quote(session, 'grow-1', { kind: 'switched', seconds: 30 })).toMatchObject({ paid: 17, due: 22 });
    await charge(session, 'grow-1', 'switched');
    await charge(session, 'grow-1', 'switched');
    expect((await me(session)).balance).toBe(21);
    expect(await quote(session, 'grow-1', { kind: 'video' })).toMatchObject({ kind: 'video', paid: 39, due: 0 });
  });

  it('a snippet with no camera goes by how long it is, and a longer one pays the difference', async () => {
    const session = await withBalance(30);
    expect(await quote(session, 'game-1', { kind: 'anime' })).toMatchObject({ kind: null, due: 6, free: false });
    expect(await quote(session, 'game-1', { kind: 'anime30' })).toMatchObject({ due: 10 });
    await charge(session, 'game-1', 'anime');
    await charge(session, 'game-1', 'anime');
    expect((await me(session)).balance).toBe(24);
    // Half a minute of it after all.
    expect(await quote(session, 'game-1', { kind: 'anime30' })).toMatchObject({ kind: 'anime', paid: 6, due: 4 });
    await Promise.all([charge(session, 'game-1', 'anime30'), charge(session, 'game-1', 'anime30')]);
    expect((await me(session)).balance).toBe(20);
    // And back to fifteen seconds: nothing more, nothing back.
    expect(await (await charge(session, 'game-1', 'anime')).json()).toMatchObject({ charged: false, balance: 20 });
    await charge(session, 'game-2', 'anime30');
    expect((await me(session)).balance).toBe(10);
  });

  it('never charges a request that fails its own checks or has no provider', async () => {
    const session = await withBalance(40);
    // Bad input, or nothing set up to do it: the money stays.
    expect((await call('/v1/broll', { method: 'POST', session, project: 'p-x-1', body: { prompt: ' ' } })).status).toBe(400);
    expect((await call('/v1/broll', { method: 'POST', session, project: 'p-x-1', body: { prompt: 'Rain on a window' } })).status).toBe(501);
    expect((await call('/v1/uploads', { method: 'POST', session, project: 'p-x-1', body: { filename: 'x.exe' } })).status).toBe(400);
    expect((await me(session)).balance).toBe(40);
  });

  it('keeps the switch off a video shot where the artist is', async () => {
    const session = await withBalance(40);
    expect((await charge(session, 'real-1', 'video')).status).toBe(200);
    const sw = await call('/v1/switch', { method: 'POST', session, project: 'real-1', kind: 'video', body: { sourceUri: 'beeble://uploads/1/a.mp4' } });
    expect(sw.status).toBe(409);
    expect((await sw.json()).error.code).toBe('REAL_VIDEO');
    expect((await me(session)).balance).toBe(23);
  });

  it('prices footage in new places by the minute, counts a shot once, and quotes the same price', async () => {
    const session = await withBalance(39 * 3, 'minutes@example.com');
    const user = await accountsFor().userBy('email', 'minutes@example.com');
    const acc = accountsFor();
    expect(await quote(session, 'song-1', { kind: 'switched', seconds: 150 })).toMatchObject({ kind: null, due: 39 * 3, paid: 0 });
    // Half a minute of a song is whole bars, so a minute that runs a couple of seconds over is still a minute.
    expect(await quote(session, 'song-1', { kind: 'switched', seconds: 63 })).toMatchObject({ due: 39 });
    await charge(session, 'song-1', 'switched');
    expect((await me(session)).balance).toBe(78);
    // The first minute is the video's own price.
    await acc.chargeSwitch(user.id, 'song-1', 50, 'shot-1');
    expect((await me(session)).balance).toBe(78);
    // A redo of the same shot counts nothing more.
    await acc.chargeSwitch(user.id, 'song-1', 50, 'shot-1');
    expect(await acc.switchedSeconds(user.id, 'song-1')).toBe(50);
    // Into the second minute: one more, once.
    await acc.chargeSwitch(user.id, 'song-1', 20, 'shot-2');
    expect((await me(session)).balance).toBe(39);
    await acc.chargeSwitch(user.id, 'song-1', 20, 'shot-3');
    expect((await me(session)).balance).toBe(39);
    expect(await quote(session, 'song-1', { kind: 'switched', seconds: 150 })).toMatchObject({ kind: 'video', paid: 78, switchedSeconds: 90, due: 39 });
    // Into a third minute with one left on the balance: fine. A fourth with none: nothing starts.
    await acc.chargeSwitch(user.id, 'song-1', 50, 'shot-4');
    expect((await me(session)).balance).toBe(0);
    await expect(acc.chargeSwitch(user.id, 'song-1', 60, 'shot-5')).rejects.toThrow("runs past 3 minutes: that's $39 more");
    expect(await acc.switchedSeconds(user.id, 'song-1')).toBe(140);
  });

  it('turns what somebody had in credits into dollars that buy the same, once', async () => {
    const session = await signIn('early@example.com');
    const [{ id }] = await db(`SELECT id FROM users WHERE email = 'early@example.com'`);
    // From before: two and a half credits, one video shot at home for half a credit.
    await db(`UPDATE users SET credits = 2.5, in_dollars = false`);
    await db(`INSERT INTO ledger (ref, user_id, delta, reason, in_dollars) VALUES ($1, $2, -0.5, 'real', false)`, [`real:${id}:old-1`, id]);
    app = createApp(OPEN, { sql: db, fetch: mail.fn });
    expect((await me(session)).balance).toBe(97.5);
    expect(await quote(session, 'old-1', { kind: 'video' })).toMatchObject({ kind: 'real', paid: 19.5, due: 0 });
    app = createApp(OPEN, { sql: db, fetch: mail.fn });
    expect((await me(session)).balance).toBe(97.5);
  });

  it('never charges the owner’s access code', async () => {
    app = createApp(ENV, { sql: db, fetch: mail.fn });
    expect((await call('/v1/switch/abc', { key: 'owner-code', project: 'p-owner' })).status).toBe(501);
    expect(await (await call('/v1/videos/charge', { method: 'POST', key: 'owner-code', project: 'p-owner', body: {} })).json()).toEqual({ owner: true });
  });
});

describe('the owner', () => {
  it('is whoever signs in with an owner email: full access, never charged, no code', async () => {
    app = createApp({ ...ENV, OWNER_EMAILS: 'Boss@Example.com, other@example.com' }, { sql: db, fetch: mail.fn });
    const boss = await signIn('boss@example.com');
    expect(await me(boss)).toMatchObject({ email: 'boss@example.com', owner: true });
    const caps = await (await call('/v1/capabilities', { session: boss })).json();
    expect(caps).toMatchObject({ admin: true, account: { owner: true } });
    // Paid steps run with nothing on the account, and nothing is taken.
    expect(await (await call('/v1/videos/charge', { method: 'POST', session: boss, project: 'boss-1', body: {} })).json()).toEqual({ owner: true });
    expect(await (await call('/v1/quote', { method: 'POST', session: boss, project: 'boss-1', body: { kind: 'switched', seconds: 200 } })).json()).toEqual({ owner: true, due: 0 });
    expect((await me(boss)).balance).toBe(0);
    // Everyone else is an artist, however close the email.
    const fan = await signIn('boss@example.co');
    expect((await me(fan)).owner).toBeUndefined();
    expect((await call('/v1/videos/charge', { method: 'POST', session: fan, project: 'fan-1', body: {} })).status).toBe(402);
  });

  it('alone can run the checkup, which says what works, what has no money behind it, and what is still to come', async () => {
    const services = {
      'api.anthropic.com': () => Response.json({ content: [{ type: 'text', text: 'ok' }] }),
      'api.anam.ai': (url) =>
        Response.json(
          url.includes('/session-token')
            ? { sessionToken: 'jwt' }
            : url.includes('/v1/personas')
              ? { data: [] }
              : { data: FACES.map((f) => ({ id: f.id, displayName: f.name, availableVersions: ['cara-4.1-express'] })) },
        ),
      'fal.run': () => Response.json({ detail: 'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.' }, { status: 403 }),
      'generativelanguage.googleapis.com': () => Response.json({ error: { message: 'You exceeded your current quota, limit: 0' } }, { status: 429 }),
      'api.openai.com': () => Response.json({ error: { message: 'Incorrect API key provided' } }, { status: 401 }),
      'api.stripe.com': () => Response.json({ livemode: false }),
    };
    const fetch = async (url, init) => {
      const host = Object.keys(services).find((h) => String(url).includes(h));
      return host ? services[host](String(url)) : mail.fn(url, init);
    };
    const env = { ...ENV, OWNER_EMAILS: 'boss@example.com', ANTHROPIC_API_KEY: 'a', ANAM_API_KEY: 'b', FAL_KEY: 'c', GEMINI_API_KEY: 'd', OPENAI_API_KEY: 'e', BEEBLE_API_KEY: 'f', YOUTUBE_API_KEY: undefined };
    app = createApp(env, { sql: db, fetch });
    const fan = await signIn('fan@example.com');
    const no = await call('/v1/checkup', { session: fan });
    expect(no.status).toBe(403);
    expect(await no.text()).not.toMatch(/claude|anam|openai/i);
    const boss = await signIn('boss@example.com');
    const out = Object.fromEntries((await (await call('/v1/checkup', { session: boss })).json()).services.map((x) => [x.id, x]));
    expect(out.director.state).toBe('ok');
    expect(out.face).toMatchObject({ state: 'ok', detail: expect.stringContaining(`${LINEUP.length} directors ready and ${FACES.length} faces`) });
    expect(out.broll.state).toBe('billing');
    expect(out.google.state).toBe('billing');
    expect(out.openai.state).toBe('key');
    expect(out.stripe).toMatchObject({ state: 'test' });
    expect(out.database.state).toBe('ok');
    expect(out.youtube.state).toBe('off');
    expect(out.switch).toMatchObject({ state: 'soon', detail: expect.stringContaining('early January') });
    // No key ever comes back with it.
    expect(JSON.stringify(out)).not.toMatch(/sk_live_showtime|whsec_/);
  });

  it('is told what is left before strangers: a line for more than one, the live key, and its own webhook', async () => {
    let live = false;
    let lines = 1;
    let hooks = [];
    const fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('/v1/balance')) return Response.json({ livemode: live });
      if (u.includes('/v1/webhook_endpoints')) return Response.json({ data: hooks });
      if (u.includes('/v1/sessions/concurrency')) return Response.json({ limit: lines });
      if (u.includes('/session-token')) return Response.json({ sessionToken: 'jwt' });
      if (u.includes('/v1/personas')) return Response.json({ data: [] });
      if (u.includes('api.anam.ai')) return Response.json({ data: FACES.map((f) => ({ id: f.id, displayName: f.name, availableVersions: ['cara-4.1-express'] })) });
      return mail.fn(url, init);
    };
    app = createApp({ ...ENV, OWNER_EMAILS: 'boss@example.com', ANAM_API_KEY: 'b' }, { sql: db, fetch });
    const boss = await signIn('boss@example.com');
    const run = async () => Object.fromEntries((await (await call('/v1/checkup', { session: boss })).json()).services.map((x) => [x.id, x]));
    let out = await run();
    expect(out.stripe).toMatchObject({ state: 'test', detail: expect.stringContaining('nobody can pay yet') });
    expect(out.face).toMatchObject({ state: 'small', detail: expect.stringContaining('one call at a time') });
    expect(out.signin.detail).toContain('anybody with a Google account');

    live = true;
    lines = 3;
    const url = 'https://www.showtimeai.app/api/v1/stripe/webhook';
    const events = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'charge.refunded'];
    // The bare domain only redirects, and Stripe doesn't follow one.
    hooks = [{ url: 'https://showtimeai.app/api/v1/stripe/webhook', status: 'enabled', enabled_events: events }];
    out = await run();
    expect(out.stripe).toMatchObject({ state: 'error', detail: expect.stringContaining(url) });
    expect(out.face).toMatchObject({ state: 'ok', detail: expect.stringContaining('3 calls at a time') });
    hooks = [{ url, status: 'enabled', enabled_events: events.slice(0, 2) }];
    expect((await run()).stripe).toMatchObject({ state: 'error', detail: expect.stringContaining('charge.refunded') });
    hooks = [{ url, status: 'enabled', enabled_events: events }];
    expect((await run()).stripe).toMatchObject({ state: 'ok' });
  });
});

describe('face time with the director', () => {
  it('gives each artist a share a day, counts what a call really ran, and leaves the owner alone', async () => {
    const minutes = [];
    let lines = 3;
    const fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('/v1/sessions/concurrency')) return Response.json({ limit: lines });
      if (u.includes('/v1/personas')) return Response.json({ data: [{ id: 'p1', name: 'Dre', avatar: { id: 'a1', renderStyle: 'realistic' }, voice: { id: 'v1' } }] });
      if (u.includes('/v1/auth/session-token')) {
        minutes.push(JSON.parse(init.body).personaConfig.maxSessionLengthSeconds / 60);
        return Response.json({ sessionToken: 'jwt' });
      }
      return mail.fn(url, init);
    };
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined, OWNER_EMAILS: 'boss@example.com', ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an', FACE_MINUTES_START: '20', SPEND_TALK_USD: '5' }, { sql: db, fetch });
    const session = await signIn('new@example.com');
    const start = () => call('/v1/director/call', { method: 'POST', session, body: { castId: 'p1' } });
    // Before paying for anything: 8 minutes a day.
    const first = await (await start()).json();
    expect(first).toMatchObject({ sessionToken: 'jwt', seconds: 480, more: false });
    // While it runs the whole share is spoken for, so two calls at once can't run past it.
    const second = await start();
    expect(second.status).toBe(429);
    expect((await second.json()).error).toMatchObject({ code: 'FACE_LIMIT', message: expect.stringContaining('back on camera tomorrow') });
    // Hung up after 90 seconds: the rest comes back.
    await call('/v1/director/call/end', { method: 'POST', session, body: { callId: first.callId, seconds: 90 } });
    expect(await (await start()).json()).toMatchObject({ seconds: 390 });
    // Someone else can't hand minutes back on a call that isn't theirs, and a call can't grow.
    const other = await signIn('other@example.com');
    await call('/v1/director/call/end', { method: 'POST', session: other, body: { callId: first.callId, seconds: 0 } });
    await call('/v1/director/call/end', { method: 'POST', session, body: { callId: first.callId, seconds: 9999 } });
    const used = await db(`SELECT units FROM usage WHERE ref = $1`, [`face:${first.callId}`]);
    expect(Number(used[0].units)).toBe(1.5);
    // The owner calls as long as the line allows, every time.
    const boss = await signIn('boss@example.com');
    for (let i = 0; i < 6; i++) expect((await call('/v1/director/call', { method: 'POST', session: boss, body: {} })).status).toBe(200);
    expect(minutes).toEqual([8, 6.5, 10, 10, 10, 10, 10, 10]);
    // On a plan that cuts calls at 3 minutes, a call is 3 minutes and they can call right back.
    lines = 1;
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined, ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an', FACE_MINUTES_START: '20', SPEND_TALK_USD: '5' }, { sql: db, fetch });
    const fresh = await signIn('third@example.com');
    const short = () => call('/v1/director/call', { method: 'POST', session: fresh, body: {} }).then((r) => r.json());
    expect(await short()).toMatchObject({ seconds: 180, more: true });
    expect(await short()).toMatchObject({ seconds: 180, more: true });
    // The last of the day's 8: two minutes, and that's it for today.
    expect(await short()).toMatchObject({ seconds: 120, more: false });
  });
});

describe('the free first hook', () => {
  beforeEach(() => {
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined }, { sql: db, fetch: mail.fn });
  });
  const charge = (session, project, kind) => call('/v1/videos/charge', { method: 'POST', session, project, kind, body: {} });
  const quote = async (session, project, kind) => (await call('/v1/quote', { method: 'POST', session, project, body: { kind } })).json();

  it('is free once, and only for as long as it is a hook', async () => {
    const session = await signIn('new@example.com');
    expect((await me(session)).freeVideo).toBe(true);
    // A whole video never is.
    expect(await quote(session, 'whole-1', 'video')).toMatchObject({ free: false, due: PRICES.video });
    expect((await charge(session, 'whole-1', 'video')).status).toBe(402);
    expect((await me(session)).freeVideo).toBe(true);
    // One made all on the device records the free one as it exports.
    expect(await (await charge(session, 'free-1', 'hook')).json()).toMatchObject({ free: true, kind: 'real', balance: 0 });
    expect(await me(session)).toMatchObject({ balance: 0, freeVideo: false });
    // Saved again, it's still the free one.
    expect(await quote(session, 'free-1', 'hook')).toMatchObject({ free: true, due: 0 });
    expect((await charge(session, 'free-1', 'hook')).status).toBe(200);
    // The next one says its price before anything is made.
    expect(await quote(session, 'free-2', 'hook')).toMatchObject({ free: false, due: PRICES.hook });
    expect((await charge(session, 'free-2', 'hook')).status).toBe(402);
    // The hook turns into the whole song: that's a whole video, and it's paid for like one.
    expect(await quote(session, 'free-1', 'video')).toMatchObject({ kind: 'real', free: false, due: PRICES.video });
    expect((await charge(session, 'free-1', 'video')).status).toBe(402);
    await db(`UPDATE users SET credits = 20 WHERE email = 'new@example.com'`);
    await charge(session, 'free-1', 'video');
    await charge(session, 'free-1', 'video');
    expect((await me(session)).balance).toBe(20 - PRICES.video);
    expect(await quote(session, 'free-1', 'video')).toMatchObject({ free: false, paid: PRICES.video, due: 0 });
  });

  it('what was given free while a whole video was the free one stays free', async () => {
    const session = await signIn('early@example.com');
    await charge(session, 'gift-1', 'hook');
    await db(`UPDATE ledger SET created_at = '2026-12-28T12:00:00Z'`);
    expect(await quote(session, 'gift-1', 'video')).toMatchObject({ free: true, due: 0 });
    expect(await (await charge(session, 'gift-1', 'video')).json()).toMatchObject({ charged: false, balance: 0 });
    // It was the one: nothing else is.
    expect(await quote(session, 'gift-2', 'hook')).toMatchObject({ free: false, due: PRICES.hook });
  });

  it('never covers a video in new places, and two at once get one free', async () => {
    app = createApp({ ...OPEN, FREE_FIRST_VIDEO: '' }, { sql: db, fetch: mail.fn });
    const session = await signIn('switch@example.com');
    expect(await quote(session, 'quote-1', 'hook')).toMatchObject({ free: true, due: 0 });
    expect(await quote(session, 'quote-1', 'switched')).toMatchObject({ free: false, due: PRICES.minute });
    expect((await charge(session, 'swap-1', 'switched')).status).toBe(402);
    expect((await me(session)).freeVideo).toBe(true);
    const both = await Promise.all([charge(session, 'real-a', 'hook'), charge(session, 'real-b', 'hook')]);
    expect(both.filter((r) => r.status === 402)).toHaveLength(1);
  });
});

describe('the director’s time', () => {
  it('comes with the account, brings more with every dollar, and says so when it runs out', async () => {
    const answer = (init) => (JSON.parse(init.body).stream ? undefined : Response.json({ content: [{ type: 'text', text: '{"reply":"Yeah.","commands":[]}' }], stop_reason: 'end_turn', usage: { input_tokens: 100_000, output_tokens: 10_000 } }));
    const fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('api.anthropic.com')) return answer(init);
      if (u.includes('/v1/sessions/concurrency')) return Response.json({ limit: 3 });
      if (u.includes('/v1/personas')) return Response.json({ data: [{ id: 'p1', name: 'Dre', avatar: { id: 'a1', renderStyle: 'realistic' }, voice: { id: 'v1' } }] });
      if (u.includes('/v1/auth/session-token')) return Response.json({ sessionToken: 'jwt' });
      return mail.fn(url, init);
    };
    const env = { ...ENV, FREE_FIRST_VIDEO: undefined, ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an', SPEND_DAY_FREE_USD: '100', SPEND_DAY_USD: '100', SPEND_STUDIO_DAY_USD: '1000', FACE_MINUTES_FREE: '40' };
    app = createApp(env, { sql: db, fetch });
    const session = await signIn('talker@example.com');
    const ring = async () => {
      const res = await call('/v1/director/call', { method: 'POST', session, body: {} });
      const out = await res.json();
      return res.status === 200 ? out.seconds / 60 : out.error;
    };
    // Three minutes come with the account, once.
    expect(await ring()).toBe(3);
    expect(await ring()).toMatchObject({ code: 'FACE_SPENT', message: expect.stringContaining('next video brings more') });
    // $9 paid in: nine more.
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'add', amount: 9 } });
    await webhook('checkout.session.completed', { id: 'cs_t', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_t', metadata: metaOf(lastCheckout()) });
    expect(await ring()).toBe(9);
    expect(await ring()).toMatchObject({ code: 'FACE_SPENT' });

    // Chat comes out of the same time: each of these cost 30 cents, out of $1.50.
    const typing = await signIn('typer@example.com');
    const say = () => call('/v1/director', { method: 'POST', session: typing, body: { text: 'yo', project: { title: 'x' } } });
    let said = 0;
    let last;
    while (said < 40 && (last = await say()).status === 200) said++;
    expect(said).toBe(5);
    expect(last.status).toBe(402);
    expect((await last.json()).error.code).toBe('NO_BALANCE');
    // Never the video they already have: that's paid for by itself.
    expect((await call('/v1/videos/charge', { method: 'POST', session: typing, project: 'mine-1', kind: 'hook', body: {} })).status).toBe(200);
  });
});

describe('the words of a hook, before signing in', () => {
  const LINES = { lines: [{ start: 0.4, end: 1.9, text: 'came up from nothing' }] };
  let heard;
  const studio = (env = {}, answer = () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(LINES) }] } }] })) =>
    createApp({ ...ENV, GEMINI_API_KEY: 'gk', ...env }, { sql: db, sounds: async () => undefined, fetch: async (url, init) => (String(url).includes('generativelanguage') ? ((heard += 1), answer()) : mail.fn(url, init)) });
  const send = (to, body, { from = '1.2.3.4', session, key } = {}) =>
    to(new Request('https://www.showtimeai.app/api/v1/song/words', { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-real-ip': from, ...(session ? { authorization: `Bearer ${session}` } : {}), ...(key ? { 'x-showtime-key': key } : {}) }, body }));
  const budget = async (like) => (await db(`SELECT key, usd::float AS usd FROM budgets WHERE key LIKE $1`, [like])).map((r) => r.usd);
  beforeEach(() => (heard = 0));

  it('anybody can have theirs heard, a dozen times a day from one address', async () => {
    const to = studio();
    for (let i = 0; i < 12; i++) expect((await send(to, wav(16))).status).toBe(200);
    expect(await (await send(to, wav(16), { from: '5.6.7.8' })).json()).toEqual({ lines: [{ start: 0.4, end: 1.9, text: 'came up from nothing' }] });
    const over = await send(to, wav(16));
    expect(over.status).toBe(429);
    expect((await over.json()).error.code).toBe('SPEND_LIMIT');
    // Three of them listened to each one, and here somebody had to say when.
    expect(heard).toBe(52);
    // The address itself is never written down.
    expect(await db(`SELECT key FROM budgets WHERE key LIKE '%1.2.3.4%'`)).toEqual([]);
    expect((await budget('guests:%'))[0]).toBeCloseTo(13 * 0.07, 6);
  });

  it('comes from another company when the first is busy, for the same go and the same money', async () => {
    const asked = [];
    const to = createApp({ ...ENV, GEMINI_API_KEY: 'gk', FAL_KEY: 'fk' }, {
      sql: db,
      sounds: async () => undefined,
      fetch: async (url, init) => {
        const u = String(url);
        if (u.includes('generativelanguage')) return asked.push('first') && Response.json({ error: { message: 'This model is currently experiencing high demand.' } }, { status: 503 });
        if (u.startsWith('https://fal.run/')) return asked.push('other') && Response.json({ words: [{ text: 'Came', start: 0.4, end: 0.6, type: 'word' }, { text: 'up', start: 0.6, end: 0.9, type: 'word' }] });
        return mail.fn(url, init);
      },
    });
    const res = await send(to, wav(16));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ lines: [{ start: 0.4, end: 0.6, text: 'Came up' }] });
    // The other one comes along every time, and here it's the only one that's back with anything.
    expect(asked).toContain('other');
    expect(asked).toContain('first');
    expect(await budget('guest:%')).toEqual([1]);
    expect(await budget('guests:%')).toEqual([0.07]);
    // Asked again after it didn't come out, it's there again.
    asked.length = 0;
    const again = await to(new Request('https://www.showtimeai.app/api/v1/song/words?again=1', { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-real-ip': '9.9.9.9' }, body: wav(16) }));
    expect(again.status).toBe(200);
    expect(asked).toContain('other');
  });

  it('is told the title and which piece of it goes on the screen', async () => {
    const briefs = [];
    const to = createApp({ ...ENV, GEMINI_API_KEY: 'gk' }, {
      sql: db,
      sounds: async () => undefined,
      fetch: async (url, init) => {
        if (!String(url).includes('generativelanguage')) return mail.fn(url, init);
        const brief = JSON.parse(init.body).contents[0].parts[1]?.text;
        // Three a minute, for the one that only writes down speech.
        if (!brief) return Response.json({ error: { message: 'limit: 3' } }, { status: 429 });
        briefs.push(brief);
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: [{ start: 2, text: 'before it' }, { start: 5.5, text: 'came up from nothing' }, { start: 15, text: 'after it' }] }) }] } }] });
      },
    });
    const ask = (query, title) => to(new Request(`https://www.showtimeai.app/api/v1/song/words${query}`, { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-real-ip': '7.7.7.7', ...(title ? { 'x-showtime-song': title } : {}) }, body: wav(16) }));
    expect(await (await ask('?from=5.00&to=14.00', encodeURIComponent('Más Dinero'))).json()).toEqual({ lines: [{ start: 0.5, text: 'came up from nothing' }] });
    expect(briefs[0]).toContain('called "Más Dinero"');
    expect(briefs[0]).toContain('between 5 and 14 seconds');
    // Something that isn't a piece of it, or a title nobody can read: all of it, and no title.
    expect((await (await ask('?from=9&to=3', '%E0%A4%A')).json()).lines).toHaveLength(3);
    expect(briefs.at(-1)).not.toContain('called');
  });

  it('everybody who is not signed in shares one ceiling, inside the day of the studio', async () => {
    const to = studio({ SPEND_GUEST_DAY_USD: '0.14' });
    expect((await send(to, wav(16), { from: 'a' })).status).toBe(200);
    expect((await send(to, wav(16), { from: 'b' })).status).toBe(200);
    expect((await send(to, wav(16), { from: 'c' })).status).toBe(429);
    // Turned away, it took nothing: not a go, not a cent.
    expect(await budget('guest:%')).toEqual(expect.arrayContaining([1, 1, 0]));
    expect(await budget('studio:%')).toEqual([0.14]);
  });

  it('signed in it comes out of their own time, and the owner has no limit', async () => {
    const to = studio();
    const session = await signIn();
    expect((await send(to, wav(16), { session })).status).toBe(200);
    expect(await budget('talk:%')).toEqual([0.07]);
    for (let i = 0; i < 14; i++) expect((await send(to, wav(16), { key: 'owner-code' })).status).toBe(200);
    expect(await budget('guest%')).toEqual([]);
  });

  it('only takes a short piece of sound, and gives it back when nothing was heard', async () => {
    const to = studio();
    await accountsFor().migrate();
    for (const [body, status] of [['just words', 400], [wav(0.2), 400], [wav(50, { rate: 8000 }), 413], [new Uint8Array(3_000_000), 413]]) expect((await send(to, body)).status).toBe(status);
    expect(heard).toBe(0);
    expect(await budget('guest%')).toEqual([]);
    const down = studio({}, () => Response.json({ error: { message: 'Gemini is down' } }, { status: 503 }));
    const res = await send(down, wav(16));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toEqual({ code: 'NOT_HEARD', message: "The words didn't come through. Try again in a minute." });
    expect(await budget('guest%')).toEqual([0, 0]);
    expect((await send(createApp(ENV, { sql: db, fetch: mail.fn }), wav(16))).status).toBe(501);
  });
});

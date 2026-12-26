import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAccounts } from '../src/accounts.mjs';
import { createApp } from '../src/app.mjs';
import { FACES, LINEUP } from '../src/directors.mjs';
import { formEncode, signStripe, verifyStripeSignature } from '../src/stripe.mjs';

// Accounts, credits and payments against a real Postgres (in memory) and Stripe's signatures.

const WEBHOOK_SECRET = 'whsec_test_showtime';

/** Stripe's REST API as far as the server uses it, recording each call with its form body. */
function fakeStripe() {
  const calls = [];
  const subscriptions = {};
  const paymentIntents = {};
  let n = 0;
  const handle = async (url, init) => {
    const u = new URL(url);
    const body = init?.body ? Object.fromEntries(new URLSearchParams(init.body)) : undefined;
    calls.push([init?.method ?? 'GET', u.pathname, body, init?.headers]);
    if (u.pathname === '/v1/checkout/sessions') {
      n += 1;
      return Response.json({ id: `cs_test_${n}`, url: `https://checkout.stripe.com/c/pay/cs_test_${n}` });
    }
    if (u.pathname === '/v1/billing_portal/sessions') return Response.json({ id: 'bps_1', url: `https://billing.stripe.com/p/session/${body.customer}` });
    let m = u.pathname.match(/^\/v1\/subscriptions\/(.+)$/);
    if (m && subscriptions[m[1]]) return Response.json(subscriptions[m[1]]);
    m = u.pathname.match(/^\/v1\/payment_intents\/(.+)$/);
    if (m && paymentIntents[m[1]]) return Response.json(paymentIntents[m[1]]);
    return Response.json({ error: { message: 'not found' } }, { status: 404 });
  };
  return { calls, subscriptions, paymentIntents, handle };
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
  STRIPE_SECRET_KEY: 'sk_test_showtime',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  APP_URL: 'https://www.showtimeai.app',
  // The free first video has its own tests below; the rest test paying.
  FREE_FIRST_VIDEO: 'off',
};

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
/** A Stripe event, signed the way Stripe signs it. */
async function webhook(type, object) {
  const payload = JSON.stringify({ id: `evt_${++n}`, object: 'event', type, data: { object } });
  return call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': await signStripe(payload, WEBHOOK_SECRET) } });
}

/** The metadata the server put on its newest Checkout Session. */
const lastCheckout = () => stripe.calls.filter((c) => c[1] === '/v1/checkout/sessions').at(-1)[2];
const metaOf = (body) => ({ user_id: body['metadata[user_id]'], item: body['metadata[item]'] });

const me = async (session) => (await (await call('/v1/me', { session })).json()).user;

describe('signing in', () => {
  it('emails a one-time link back to the app, and the link gives a session', async () => {
    const options = await (await call('/v1/account/options')).json();
    expect(options).toEqual({ accounts: true, signIn: { email: true, google: 'client.apps.googleusercontent.com' }, payments: true, switch: { on: false, when: 'early January' } });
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
  it('opens a Stripe Checkout for a pack and adds credits only when Stripe says it was paid, once', async () => {
    const session = await signIn();
    const res = await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack3' } });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    const body = lastCheckout();
    expect(body).toMatchObject({
      mode: 'payment',
      'metadata[item]': 'pack3',
      'payment_intent_data[metadata][item]': 'pack3',
      'line_items[0][price_data][unit_amount]': '19900',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][product_data][name]': '3 Showtime credits',
      success_url: 'https://www.showtimeai.app/paid?item=pack3&session_id={CHECKOUT_SESSION_ID}',
      customer_email: 'artist@example.com',
    });
    expect(stripe.calls.at(-1)[3]).toMatchObject({ authorization: 'Bearer sk_test_showtime' });
    expect((await me(session)).credits).toBe(0);

    const paid = { id: 'cs_test_1', object: 'checkout.session', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1', customer: 'cus_1', metadata: metaOf(body) };
    expect((await webhook('checkout.session.completed', paid)).status).toBe(200);
    expect((await me(session)).credits).toBe(3);
    // Stripe delivers at least once: the same payment again is still 3.
    await webhook('checkout.session.completed', paid);
    await webhook('checkout.session.async_payment_succeeded', paid);
    expect((await me(session)).credits).toBe(3);
    // Not paid yet (a bank transfer still clearing) adds nothing.
    await webhook('checkout.session.completed', { ...paid, id: 'cs_2', payment_intent: 'pi_2', payment_status: 'unpaid' });
    expect((await me(session)).credits).toBe(3);
    // The next checkout reuses the Stripe customer.
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack1' } });
    expect(lastCheckout()).toMatchObject({ customer: 'cus_1' });
  });

  it('takes a refunded pack’s credits back once, never below zero', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack3' } });
    const meta = metaOf(lastCheckout());
    await webhook('checkout.session.completed', { id: 'cs_r', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_r', metadata: meta });
    expect((await me(session)).credits).toBe(3);
    stripe.paymentIntents.pi_r = { id: 'pi_r', metadata: meta };
    // A partial refund changes nothing; a full one takes the 3 back, once.
    await webhook('charge.refunded', { id: 'ch_r', refunded: false, payment_intent: 'pi_r', metadata: {} });
    expect((await me(session)).credits).toBe(3);
    await webhook('charge.refunded', { id: 'ch_r', refunded: true, payment_intent: 'pi_r', metadata: {} });
    await webhook('charge.refunded', { id: 'ch_r', refunded: true, payment_intent: 'pi_r', metadata: {} });
    expect((await me(session)).credits).toBe(0);
  });

  it('rejects a webhook without Stripe’s signature, or an old one', async () => {
    const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_x', mode: 'payment', payment_status: 'paid', metadata: { user_id: 'x', item: 'pack3' } } } });
    expect((await call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': 't=1,v1=forged' } })).status).toBe(400);
    const old = await signStripe(payload, WEBHOOK_SECRET, Date.now() - 10 * 60 * 1000);
    expect((await call('/v1/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': old } })).status).toBe(400);
    await expect(verifyStripeSignature(payload, await signStripe(payload, 'whsec_other'), WEBHOOK_SECRET)).rejects.toThrow();
  });

  it('grants a plan’s credits when it starts and renews, not on a plan change, and follows cancellation', async () => {
    const session = await signIn();
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'standard' } });
    const body = lastCheckout();
    expect(body).toMatchObject({ mode: 'subscription', 'subscription_data[metadata][item]': 'standard', 'line_items[0][price_data][recurring][interval]': 'month', 'line_items[0][price_data][unit_amount]': '14900' });
    const meta = metaOf(body);
    stripe.subscriptions.sub_1 = { id: 'sub_1', status: 'active', metadata: meta };
    await webhook('checkout.session.completed', { id: 'cs_s', mode: 'subscription', customer: 'cus_9', subscription: 'sub_1', metadata: meta });
    // The current invoice shape carries the subscription's metadata.
    await webhook('invoice.paid', { id: 'in_1', billing_reason: 'subscription_create', customer: 'cus_9', parent: { subscription_details: { subscription: 'sub_1', metadata: meta } } });
    expect(await me(session)).toMatchObject({ plan: 'Standard', credits: 2 });
    // A mid-cycle change grants nothing.
    await webhook('invoice.paid', { id: 'in_2', billing_reason: 'subscription_update', customer: 'cus_9', subscription: 'sub_1' });
    expect((await me(session)).credits).toBe(2);
    // A renewal with no metadata on the invoice: read from the subscription.
    await webhook('invoice.paid', { id: 'in_3', billing_reason: 'subscription_cycle', customer: 'cus_9', subscription: 'sub_1' });
    await webhook('invoice.paid', { id: 'in_3', billing_reason: 'subscription_cycle', customer: 'cus_9', subscription: 'sub_1' });
    expect((await me(session)).credits).toBe(4);
    // One plan at a time: changes go through Stripe's billing page.
    expect((await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'premium' } })).status).toBe(409);
    const portal = await call('/v1/billing/portal', { method: 'POST', session });
    expect(await portal.json()).toEqual({ url: 'https://billing.stripe.com/p/session/cus_9' });
    // Cancelling at period end keeps the plan; when it ends, it's gone. Credits stay.
    await webhook('customer.subscription.updated', { id: 'sub_1', status: 'active', cancel_at_period_end: true, metadata: meta });
    expect((await me(session)).plan).toBe('Standard');
    await webhook('customer.subscription.deleted', { id: 'sub_1', status: 'canceled', metadata: meta });
    const after = await me(session);
    expect(after.plan).toBeUndefined();
    expect(after.credits).toBe(4);
  });

  it('encodes nested fields the way Stripe reads them', () => {
    expect(formEncode({ a: { b: 1 }, list: [{ q: 2 }], skip: undefined }).toString()).toBe('a%5Bb%5D=1&list%5B0%5D%5Bq%5D=2');
  });
});

describe('paying for a video', () => {
  async function withCredits(n, email) {
    const session = await signIn(email);
    await call('/v1/billing/checkout', { method: 'POST', session, body: { item: 'pack1' } });
    const metadata = metaOf(lastCheckout());
    for (let i = 0; i < n; i++) await webhook('checkout.session.completed', { id: `cs_c${i}`, mode: 'payment', payment_status: 'paid', payment_intent: `pi_c${i}_${session.slice(-6)}`, metadata });
    return session;
  }
  const charge = (session, project, real) => call('/v1/videos/charge', { method: 'POST', session, project, real, body: {} });

  it('needs credits before the light steps, and charges a video once on its first paid step', async () => {
    const broke = await signIn('broke@example.com');
    expect((await call('/v1/song/read', { method: 'POST', session: broke, body: {} })).status).toBe(402);
    expect((await charge(broke, 'proj-1')).status).toBe(402);

    const session = await withCredits(2);
    expect((await me(session)).credits).toBe(2);
    expect((await charge(session, 'proj-1')).status).toBe(200);
    expect((await me(session)).credits).toBe(1);
    // The same video again, and checking on its jobs, cost nothing.
    await charge(session, 'proj-1');
    await call('/v1/switch/abc', { session, project: 'proj-1' });
    await call('/v1/broll/abc', { session, project: 'proj-1' });
    expect((await me(session)).credits).toBe(1);
    // Two requests for a new video at the same moment charge it once.
    await Promise.all([charge(session, 'proj-2'), charge(session, 'proj-2')]);
    expect((await me(session)).credits).toBe(0);
    const out = await charge(session, 'proj-3');
    expect(out.status).toBe(402);
    expect((await out.json()).error.code).toBe('NO_CREDITS');
    // A paid step must say which video it's for.
    expect((await charge(session)).status).toBe(400);
  });

  it('never charges a request that fails its own checks or has no provider', async () => {
    const session = await withCredits(1);
    // Bad input, or nothing set up to do it: the credit stays.
    expect((await call('/v1/broll', { method: 'POST', session, project: 'p-x', body: { prompt: ' ' } })).status).toBe(400);
    expect((await call('/v1/broll', { method: 'POST', session, project: 'p-x', body: { prompt: 'Rain on a window' } })).status).toBe(501);
    expect((await call('/v1/uploads', { method: 'POST', session, project: 'p-x', body: { filename: 'x.exe' } })).status).toBe(400);
    expect((await me(session)).credits).toBe(1);
  });

  it('charges half for a video shot where the artist is, keeps the switch off it, and charges the difference to switch a scene', async () => {
    const session = await withCredits(2);
    expect((await charge(session, 'real-1', true)).status).toBe(200);
    expect((await me(session)).credits).toBe(1.5);
    // Still asking as a video shot where you are: the switch stays off.
    const beebleApp = createApp({ ...ENV, BEEBLE_API_KEY: 'bk', SWITCH: 'on' }, { sql: db, fetch: mail.fn });
    const sw = await beebleApp(
      new Request('https://www.showtimeai.app/api/v1/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${session}`, 'x-showtime-project': 'real-1', 'x-showtime-real': '1' },
        body: JSON.stringify({ sourceUri: 'beeble://uploads/1/a.mp4' }),
      }),
    );
    expect(sw.status).toBe(409);
    expect((await sw.json()).error.code).toBe('REAL_VIDEO');
    // A scene goes to the switch: it becomes a switched video and pays the other half, once.
    await charge(session, 'real-1', false);
    await charge(session, 'real-1', false);
    expect((await me(session)).credits).toBe(1);
  });

  it('prices switched footage by the started minute, counts a shot once, and quotes the same price', async () => {
    const session = await withCredits(3, 'minutes@example.com');
    const user = await accountsFor().userBy('email', 'minutes@example.com');
    const acc = accountsFor();
    expect(await (await call('/v1/quote', { method: 'POST', session, project: 'song-1', body: { seconds: 150 } })).json()).toMatchObject({ kind: null, due: 3, paid: 0 });
    await charge(session, 'song-1');
    expect((await me(session)).credits).toBe(2);
    // The first minute is the video's own credit.
    await acc.chargeSwitch(user.id, 'song-1', 50, 'shot-1');
    expect((await me(session)).credits).toBe(2);
    // A redo of the same shot counts nothing more.
    await acc.chargeSwitch(user.id, 'song-1', 50, 'shot-1');
    expect(await acc.switchedSeconds(user.id, 'song-1')).toBe(50);
    // Into the second minute: one more credit, once.
    await acc.chargeSwitch(user.id, 'song-1', 20, 'shot-2');
    expect((await me(session)).credits).toBe(1);
    await acc.chargeSwitch(user.id, 'song-1', 20, 'shot-3');
    expect((await me(session)).credits).toBe(1);
    const quote = await (await call('/v1/quote', { method: 'POST', session, project: 'song-1', body: { seconds: 150 } })).json();
    expect(quote).toMatchObject({ kind: 'video', paid: 2, switchedSeconds: 90, due: 1 });
    // Into a third minute with 1 credit left: fine. A fourth with none: nothing starts.
    await acc.chargeSwitch(user.id, 'song-1', 40, 'shot-4');
    expect((await me(session)).credits).toBe(0);
    await expect(acc.chargeSwitch(user.id, 'song-1', 60, 'shot-5')).rejects.toThrow('needs 1 more credit');
    expect(await acc.switchedSeconds(user.id, 'song-1')).toBe(130);
  });

  it('takes the size and detail credits together or not at all, and gives them back when the upscale fails', async () => {
    const fal = { started: 0 };
    const fetch = async (url, init) => {
      const u = String(url);
      if (u.startsWith('https://queue.fal.run/') && init?.method === 'POST') {
        fal.started += 1;
        return Response.json({ request_id: `r${fal.started}`, status_url: `https://queue.fal.run/fal-ai/topaz/requests/r${fal.started}/status`, response_url: `https://queue.fal.run/fal-ai/topaz/requests/r${fal.started}` });
      }
      if (u.startsWith('https://queue.fal.run/') && u.endsWith('/status')) return Response.json({ status: 'FAILED', error: 'GPU fell over' });
      return mail.fn(url, init);
    };
    const upApp = createApp({ ...ENV, FAL_KEY: 'fk' }, { sql: db, fetch });
    const session = await withCredits(3, 'upscale@example.com');
    const up = (input) =>
      upApp(
        new Request('https://www.showtimeai.app/api/v1/upscale', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${session}`, 'x-showtime-project': 'p-up' },
          body: JSON.stringify({ videoUrl: 'https://v3.fal.media/x.mp4', ...input }),
        }),
      );
    // The video (1), its first time at 2x (1) and max detail (1).
    const started = await (await up({ factor: 2, look: 'detail', exportId: 'e1' })).json();
    expect((await me(session)).credits).toBe(0);
    // With nothing left, another detail export takes nothing, not even part.
    expect((await up({ factor: 3, look: 'detail', exportId: 'e2' })).status).toBe(402);
    expect((await me(session)).credits).toBe(0);
    // The upscale fails: the size and detail credits come back, once, however often it's checked.
    const check = () => upApp(new Request(`https://www.showtimeai.app/api/v1/upscale/${encodeURIComponent(started.id)}`, { headers: { authorization: `Bearer ${session}`, 'x-showtime-project': 'p-up' } }));
    expect((await (await check()).json()).status).toBe('failed');
    await check();
    expect((await me(session)).credits).toBe(2);
    // Trying the same size again charges it again.
    await up({ factor: 2, look: 'clean', exportId: 'e3' });
    expect((await me(session)).credits).toBe(1);
  });

  it('never charges the owner’s access code', async () => {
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
    // Paid steps run with no credits on the account, and nothing is taken.
    expect(await (await call('/v1/videos/charge', { method: 'POST', session: boss, project: 'boss-1', body: {} })).json()).toEqual({ owner: true });
    expect(await (await call('/v1/quote', { method: 'POST', session: boss, project: 'boss-1', body: { seconds: 200 } })).json()).toEqual({ owner: true, due: 0 });
    expect((await me(boss)).credits).toBe(0);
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
    expect(JSON.stringify(out)).not.toMatch(/sk_test_showtime|whsec_/);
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
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined, OWNER_EMAILS: 'boss@example.com', ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an' }, { sql: db, fetch });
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
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined, ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an' }, { sql: db, fetch });
    const fresh = await signIn('third@example.com');
    const short = () => call('/v1/director/call', { method: 'POST', session: fresh, body: {} }).then((r) => r.json());
    expect(await short()).toMatchObject({ seconds: 180, more: true });
    expect(await short()).toMatchObject({ seconds: 180, more: true });
    // The last of the day's 8: two minutes, and that's it for today.
    expect(await short()).toMatchObject({ seconds: 120, more: false });
  });
});

describe('the free first video (shot where you are, no switch)', () => {
  beforeEach(() => {
    app = createApp({ ...ENV, FREE_FIRST_VIDEO: undefined }, { sql: db, fetch: mail.fn });
  });
  const charge = (session, project, real) => call('/v1/videos/charge', { method: 'POST', session, project, real, body: {} });

  it('is free once, keeps the studio open while it is made, and asks for credits after', async () => {
    const session = await signIn('new@example.com');
    expect((await me(session)).freeVideo).toBe(true);
    // Before paying anything, the light steps answer (the provider isn't set up here, so not 402).
    expect((await call('/v1/song/read', { method: 'POST', session, body: {} })).status).not.toBe(402);
    // A video made all on the device records the free one as it exports.
    expect(await (await charge(session, 'free-1', true)).json()).toMatchObject({ free: true, kind: 'real' });
    expect(await me(session)).toMatchObject({ credits: 0, freeVideo: false });
    // Working on it, the studio still answers; the same video again costs nothing.
    expect((await call('/v1/song/read', { method: 'POST', session, project: 'free-1', body: {} })).status).not.toBe(402);
    expect((await charge(session, 'free-1', true)).status).toBe(200);
    // A second video, and the studio for it, need credits.
    expect((await charge(session, 'free-2', true)).status).toBe(402);
    expect((await call('/v1/song/read', { method: 'POST', session, project: 'free-2', body: {} })).status).toBe(402);
    // The quote says so before anything is made.
    expect(await (await call('/v1/quote', { method: 'POST', session, project: 'free-3', body: { real: true } })).json()).toMatchObject({ free: false, due: 0.5 });
  });

  it('never covers a switched video, and two at once get one free', async () => {
    const session = await signIn('switch@example.com');
    expect(await (await call('/v1/quote', { method: 'POST', session, project: 'quote-1', body: { real: true } })).json()).toMatchObject({ free: true, due: 0 });
    expect((await charge(session, 'sw-1', false)).status).toBe(402);
    expect((await me(session)).freeVideo).toBe(true);
    const both = await Promise.all([charge(session, 'real-a', true), charge(session, 'real-b', true)]);
    expect(both.filter((r) => r.status === 402)).toHaveLength(1);
  });
});

// Payments on Stripe: a Stripe-hosted Checkout that adds dollars to an artist's balance, once each, and a
// signed webhook that is the only thing that ever does it. No plans and nothing that renews.
//
// Prices live in prices.mjs (inline price_data), so nothing has to be set up by hand in Stripe. The artist's
// id and what they bought ride in metadata on the Checkout Session and its PaymentIntent, so every event can
// find them, and the amount in it was written here, not by the app.
//
//   - Paid: `checkout.session.completed` once it's settled (or `checkout.session.async_payment_succeeded`),
//     keyed by the PaymentIntent, so a retried webhook never adds it twice. A code that takes the whole price
//     off has no PaymentIntent, so that one is keyed by the session.
//   - Refunded in full: it comes back off the balance (`charge.refunded`), once, never below zero.
//   - On a test key nothing's real, and anybody can look up a card number that works. So until the live key is in,
//     nobody can check out and a test payment adds nothing, unless the server says it's a place for trying it out
//     (`STRIPE_TEST=open`). The AI it would be spent on is always real.
//
// Uses Stripe's REST API with fetch (no SDK) so it runs on Vercel, Node and Workers alike.
// Signatures are checked the way Stripe documents: HMAC-SHA256 of `${t}.${body}` with the `whsec_`
// secret, compared to each `v1` in the Stripe-Signature header, within a 5-minute window.

import { ProviderError } from './beeble.mjs';
import { ADD_LEAST, ADD_MOST, LOADS } from './prices.mjs';

const API = 'https://api.stripe.com/v1';
const TOLERANCE_SEC = 300;

/** What one payment is: what it costs, what it puts on the balance, and its name at checkout. Undefined if it isn't for sale. */
export function saleFor(item, amount) {
  const load = Object.hasOwn(LOADS, item) ? LOADS[item] : undefined;
  if (load) return { pay: load.pay, gives: load.gives, title: `$${load.gives} to spend on Showtime AI` };
  if (item !== 'add') return undefined;
  const pay = Math.min(ADD_MOST, Math.max(ADD_LEAST, Math.ceil(Number(amount) || 0)));
  return { pay, gives: pay, title: `$${pay} to spend on Showtime AI` };
}

/** Settled: paid for, or a code took the whole price off. */
const settled = (session) => ['paid', 'no_payment_required'].includes(session.payment_status);
/** A key that only takes Stripe's made-up cards. */
export const isTestKey = (key) => /^(sk|rk)_test_/.test(String(key ?? ''));
const idOf = (x) => (typeof x === 'string' ? x : x?.id);
const refOf = (session) => `stripe:${idOf(session.payment_intent) ?? session.id}`;

/** Stripe's form encoding, nested keys included: { a: { b: 1 } } -> a[b]=1. */
export function formEncode(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === 'object' ? formEncode(item, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(item))));
    else if (typeof v === 'object') formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Stripe-Signature: t=...,v1=...[,v1=...]. Throws unless one v1 matches within the window. */
export async function verifyStripeSignature(rawBody, header, secret, now = Date.now()) {
  const parts = String(header ?? '')
    .split(',')
    .map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || sigs.length === 0) throw new Error('no signature');
  if (Math.abs(now / 1000 - Number(t)) > TOLERANCE_SEC) throw new Error('too old');
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  if (!sigs.some((s) => safeEqual(s, expected))) throw new Error('bad signature');
}

/** For tests and tools: a Stripe-Signature header for a body. */
export async function signStripe(rawBody, secret, now = Date.now()) {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${await hmacHex(secret, `${t}.${rawBody}`)}`;
}

/**
 * `testing`: test payments count here. Never on the site artists use.
 *
 * @param {{ secretKey?: string, webhookSecret?: string, testing?: boolean, accounts: ReturnType<typeof import('./accounts.mjs').createAccounts>, fetch?: typeof fetch }} cfg
 */
export function createStripe(cfg) {
  const { accounts } = cfg;
  const doFetch = cfg.fetch ?? fetch;
  const open = !!cfg.testing || !isTestKey(cfg.secretKey);
  const mustBeOpen = () => {
    if (!open) throw new ProviderError("Paying isn't open yet. What you made is saved.", 409, 'PAY_CLOSED');
  };

  async function stripe(method, path, body) {
    const res = await doFetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.secretKey}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: body ? formEncode(body).toString() : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) {
      console.error('stripe:', method, path, res.status, data?.error?.message);
      throw new ProviderError('Payments are not answering right now. Try again in a minute.', 502, data?.error?.code === 'resource_missing' ? 'MISSING' : undefined);
    }
    return data;
  }

  const userFor = async (meta) => (meta?.user_id ? await accounts.userBy('id', String(meta.user_id)) : undefined);

  /** A payment that's settled goes on the balance, once. */
  async function addPayment(session) {
    if (session.mode !== 'payment' || !settled(session)) return;
    // Stripe marks every payment real or not, whatever key is in here now.
    if (session.livemode === false && !cfg.testing) return console.error('stripe: a test payment, so nothing is added for session', session.id);
    const meta = session.metadata ?? {};
    const sale = saleFor(meta.item, meta.amount);
    const user = await userFor(meta);
    if (!user || !sale) return console.error('stripe: no artist or nothing sold for session', session.id);
    await accounts.grant(user.id, refOf(session), sale.gives, meta.item);
    if (session.customer && !user.billing_ref) await accounts.setBillingRef(user.id, idOf(session.customer));
  }

  return {
    /** Whether anybody can pay for real. */
    open,

    /** A Stripe Checkout page: the exact amount (`add`), or more at once with extra on top. The app opens its URL. */
    async checkout(user, input, appUrl) {
      mustBeOpen();
      const item = String(input?.item ?? '');
      const sale = saleFor(item, input?.amount);
      if (!sale) throw new ProviderError('Pick how much to add.', 400, 'BAD_ITEM');
      const metadata = { user_id: user.id, item, amount: String(sale.pay) };
      const known = typeof user.billing_ref === 'string' && user.billing_ref.startsWith('cus_') ? user.billing_ref : undefined;
      const make = (customer) =>
        stripe('POST', '/checkout/sessions', {
          mode: 'payment',
          submit_type: 'pay',
          client_reference_id: user.id,
          metadata,
          ...(customer ? { customer } : { customer_email: user.email || undefined, customer_creation: 'always' }),
          payment_intent_data: { metadata },
          line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: sale.pay * 100, product_data: { name: sale.title } } }],
          allow_promotion_codes: 'true',
          success_url: `${appUrl}/paid?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${appUrl}/paywall`,
        });
      const made = await make(known).catch(async (err) => {
        // Stripe doesn't know that customer: it's from before the live key, or it was deleted there. They're a new one.
        if (!known || err.code !== 'MISSING') throw err;
        await accounts.setBillingRef(user.id, null);
        return make();
      });
      if (!made?.url) throw new ProviderError('Checkout didn’t open. Try again.', 502);
      return { url: made.url };
    },

    /**
     * Back from Checkout: asks Stripe about that payment instead of trusting the address bar. `paid` is
     * Stripe's word, `ready` is the money being on the balance. It's added here too if the webhook is slow;
     * the ledger's ref is the same either way, so it's only ever added once.
     */
    async returned(user, id) {
      mustBeOpen();
      if (!/^cs_[A-Za-z0-9_]{4,200}$/.test(String(id ?? ''))) throw new ProviderError('That payment link is not right.', 400, 'BAD_SESSION');
      const res = await doFetch(`${API}/checkout/sessions/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${cfg.secretKey}` } });
      if (!res.ok && res.status !== 404) throw new ProviderError('Payments are not answering right now. Try again in a minute.', 502);
      const made = res.ok ? await res.json() : undefined;
      if (!made || made.metadata?.user_id !== user.id) throw new ProviderError('That payment isn’t on this account.', 404, 'NOT_YOURS');
      const paid = settled(made);
      if (paid) await addPayment(made);
      return { paid, ready: paid && (await accounts.granted(refOf(made))), user: await accounts.describe(await accounts.userBy('id', user.id)) };
    },

    /** Stripe's events, signature checked against the raw body. */
    async webhook(rawBody, headers) {
      if (!cfg.webhookSecret) throw new ProviderError('The payment webhook is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      try {
        await verifyStripeSignature(rawBody, headers['stripe-signature'], cfg.webhookSecret);
      } catch {
        throw new ProviderError('Bad signature.', 400, 'BAD_SIGNATURE');
      }
      const event = JSON.parse(rawBody);
      const obj = event?.data?.object ?? {};
      switch (event?.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
          await addPayment(obj);
          break;
        case 'charge.refunded': {
          // Refunded in full, it comes back off the balance, once.
          if (!obj.refunded || !obj.payment_intent) break;
          const pi = idOf(obj.payment_intent);
          const meta = obj.metadata?.user_id ? obj.metadata : (await stripe('GET', `/payment_intents/${encodeURIComponent(pi)}`))?.metadata;
          const user = await userFor(meta);
          if (user) await accounts.reverse(user.id, `stripe:${pi}`, 'refund');
          break;
        }
        default:
          break;
      }
      return { received: true };
    },
  };
}

// Payments on Stripe: Stripe-hosted Checkout for the monthly plans and the credit packs, the Stripe
// customer portal for cancelling and changing the card, and a signed webhook that is the only thing
// that ever adds credits.
//
// Prices live in this file (inline price_data), so nothing has to be set up by hand in Stripe. The
// artist's id and what they bought ride in metadata on the Checkout Session, its PaymentIntent and
// its Subscription, so every event can find them.
//
// Credits:
//   - A pack: `checkout.session.completed` once it's paid (or `checkout.session.async_payment_succeeded`),
//     keyed by the PaymentIntent, so a retried webhook never grants twice.
//   - A plan: `invoice.paid` when it starts (`subscription_create`) and every renewal
//     (`subscription_cycle`), keyed by the invoice; never on a mid-cycle change.
//   - The plan name follows `customer.subscription.updated` / `.deleted`.
//   - A fully refunded pack takes its credits back (`charge.refunded`), once, never below zero.
//
// Uses Stripe's REST API with fetch (no SDK) so it runs on Vercel, Node and Workers alike.
// Signatures are checked the way Stripe documents: HMAC-SHA256 of `${t}.${body}` with the `whsec_`
// secret, compared to each `v1` in the Stripe-Signature header, within a 5-minute window.

import { ProviderError } from './beeble.mjs';

const API = 'https://api.stripe.com/v1';
const TOLERANCE_SEC = 300;

/** What's for sale. Prices in dollars; a plan renews monthly. */
export const ITEMS = {
  standard: { title: 'Showtime Standard', price: 149, renews: true, credits: 2, plan: 'Standard' },
  premium: { title: 'Showtime Premium', price: 299, renews: true, credits: 2, plan: 'Premium' },
  pack1: { title: '1 Showtime credit', price: 79, renews: false, credits: 1 },
  pack3: { title: '3 Showtime credits', price: 199, renews: false, credits: 3 },
};

const GRANTS = ['subscription_create', 'subscription_cycle'];
const LIVE = ['active', 'trialing', 'past_due'];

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
 * @param {{ secretKey?: string, webhookSecret?: string, accounts: ReturnType<typeof import('./accounts.mjs').createAccounts>, fetch?: typeof fetch }} cfg
 */
export function createStripe(cfg) {
  const { accounts } = cfg;
  const doFetch = cfg.fetch ?? fetch;

  async function stripe(method, path, body) {
    const res = await doFetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.secretKey}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body: body ? formEncode(body).toString() : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) {
      console.error('stripe:', method, path, res.status, data?.error?.message);
      throw new ProviderError('Payments are not answering right now. Try again in a minute.', 502);
    }
    return data;
  }

  const userFor = async (meta) => (meta?.user_id ? await accounts.userBy('id', String(meta.user_id)) : undefined);

  /** An invoice's subscription metadata, from either the current or the older invoice shape. */
  async function invoiceMeta(invoice) {
    const details = invoice.parent?.subscription_details ?? invoice.subscription_details;
    if (details?.metadata?.user_id) return { meta: details.metadata, subscription: details.subscription ?? invoice.subscription };
    const subId = details?.subscription ?? invoice.subscription;
    if (!subId) return { meta: undefined, subscription: undefined };
    const sub = await stripe('GET', `/subscriptions/${encodeURIComponent(typeof subId === 'string' ? subId : subId.id)}`);
    return { meta: sub?.metadata, subscription: sub?.id };
  }

  async function grantPack(session) {
    if (session.mode !== 'payment' || session.payment_status !== 'paid') return;
    const meta = session.metadata ?? {};
    const it = ITEMS[meta.item];
    const user = await userFor(meta);
    if (!user || !it || it.renews) return console.error('stripe: no artist or pack for session', session.id);
    await accounts.grant(user.id, `stripe:${session.payment_intent ?? session.id}`, it.credits, 'pack');
    if (session.customer && !user.billing_ref) await accounts.setBillingRef(user.id, String(session.customer));
  }

  /**
   * A plan's first month, once per invoice. The plan's name goes on only with its credits: opening an old
   * receipt after cancelling doesn't bring the plan back.
   */
  async function startPlan(user, item, invoice, customer) {
    const it = ITEMS[item];
    if (!it?.renews) return;
    if ((await accounts.grant(user.id, `stripe:${invoice}`, it.credits, 'plan')) === undefined) return;
    await accounts.setPlan(user.id, it.plan);
    if (customer) await accounts.setBillingRef(user.id, String(typeof customer === 'string' ? customer : customer.id));
  }

  return {
    /** A Stripe Checkout page for a plan or a pack. The app opens its URL. */
    async checkout(user, input, appUrl) {
      const key = input?.item;
      const it = ITEMS[key];
      if (!it) throw new ProviderError('Pick a plan or a credit pack.', 400, 'BAD_ITEM');
      if (it.renews && user.plan && user.plan !== 'none') throw new ProviderError('You already have a plan. Change it from Manage subscription.', 409, 'HAS_PLAN');
      const metadata = { user_id: user.id, item: key };
      const customer = typeof user.billing_ref === 'string' && user.billing_ref.startsWith('cus_') ? user.billing_ref : undefined;
      const made = await stripe('POST', '/checkout/sessions', {
        mode: it.renews ? 'subscription' : 'payment',
        client_reference_id: user.id,
        metadata,
        ...(customer ? { customer } : { customer_email: user.email || undefined }),
        ...(it.renews ? { subscription_data: { metadata } } : { payment_intent_data: { metadata }, customer_creation: customer ? undefined : 'always' }),
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: Math.round(it.price * 100),
              product_data: { name: it.title },
              ...(it.renews ? { recurring: { interval: 'month' } } : {}),
            },
          },
        ],
        allow_promotion_codes: 'true',
        success_url: `${appUrl}/paid?item=${encodeURIComponent(key)}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/paywall`,
      });
      if (!made?.url) throw new ProviderError('Checkout didn’t open. Try again.', 502);
      return { url: made.url };
    },

    /**
     * Back from Checkout: asks Stripe about that payment instead of trusting the address bar. `paid` is
     * Stripe's word, `ready` is the credits being there. What they bought is granted here too if the
     * webhook is slow; the ledger's ref is the same either way, so it's only ever granted once.
     */
    async returned(user, id) {
      if (!/^cs_[A-Za-z0-9_]{4,200}$/.test(String(id ?? ''))) throw new ProviderError('That payment link is not right.', 400, 'BAD_SESSION');
      const res = await doFetch(`${API}/checkout/sessions/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${cfg.secretKey}` } });
      if (!res.ok && res.status !== 404) throw new ProviderError('Payments are not answering right now. Try again in a minute.', 502);
      const made = res.ok ? await res.json() : undefined;
      if (!made || made.metadata?.user_id !== user.id) throw new ProviderError('That payment isn’t on this account.', 404, 'NOT_YOURS');
      const paid = made.payment_status === 'paid' || made.payment_status === 'no_payment_required';
      const invoice = typeof made.invoice === 'string' ? made.invoice : made.invoice?.id;
      if (paid) await grantPack(made);
      if (paid && made.mode === 'subscription' && invoice) await startPlan(user, made.metadata.item, invoice, made.customer);
      const ref = made.mode === 'payment' ? `stripe:${made.payment_intent ?? made.id}` : invoice ? `stripe:${invoice}` : undefined;
      return { paid, ready: paid && !!ref && (await accounts.granted(ref)), user: await accounts.describe(await accounts.userBy('id', user.id)) };
    },

    /** The Stripe customer portal: cancel, change the card, see receipts. */
    async portal(user, appUrl) {
      if (!user.billing_ref?.startsWith?.('cus_')) throw new ProviderError('Nothing to manage yet: you don’t have a plan.', 404, 'NO_CUSTOMER');
      const made = await stripe('POST', '/billing_portal/sessions', { customer: user.billing_ref, return_url: `${appUrl}/account` });
      if (!made?.url) throw new ProviderError('That page didn’t open. Try again.', 502);
      return { url: made.url };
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
        case 'checkout.session.async_payment_succeeded': {
          if (obj.mode === 'payment') await grantPack(obj);
          else if (obj.mode === 'subscription' && obj.customer) {
            const user = await userFor(obj.metadata);
            if (user) await accounts.setBillingRef(user.id, String(obj.customer));
          }
          break;
        }
        case 'invoice.paid': {
          if (!GRANTS.includes(obj.billing_reason)) break;
          const { meta } = await invoiceMeta(obj);
          const it = ITEMS[meta?.item];
          const user = await userFor(meta);
          if (!user || !it?.renews) {
            console.error('stripe: no artist or plan for invoice', obj.id);
            break;
          }
          await accounts.grant(user.id, `stripe:${obj.id}`, it.credits, 'plan');
          await accounts.setPlan(user.id, it.plan);
          if (obj.customer) await accounts.setBillingRef(user.id, String(obj.customer));
          break;
        }
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const it = ITEMS[obj.metadata?.item];
          const user = await userFor(obj.metadata);
          if (!user || !it?.renews) break;
          const live = event.type === 'customer.subscription.updated' && LIVE.includes(obj.status);
          await accounts.setPlan(user.id, live ? it.plan : 'none');
          break;
        }
        case 'charge.refunded': {
          // A pack refunded in full takes its credits back, once. Plans are refunded by hand.
          if (!obj.refunded || !obj.payment_intent) break;
          const pi = typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent.id;
          const meta = obj.metadata?.user_id ? obj.metadata : (await stripe('GET', `/payment_intents/${encodeURIComponent(pi)}`))?.metadata;
          const user = await userFor(meta);
          if (user) await accounts.reverse(user.id, `stripe:${pi}`, 'refund');
          break;
        }
        case 'invoice.payment_failed':
          // Stripe retries the card and emails the artist; the plan follows the subscription's status.
          console.warn('stripe: invoice payment failed', obj.id);
          break;
        default:
          break;
      }
      return { received: true };
    },
  };
}

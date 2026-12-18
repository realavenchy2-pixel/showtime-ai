// Payments on Whop: Whop-hosted checkout for the monthly plans and the credit packs, the buyer's
// Whop page for cancelling and changing the card, and a signed webhook that is the only thing that
// ever adds credits.
//
// Each purchase is a checkout configuration made here with an inline variant, so the prices live in
// this file and nothing has to be set up by hand in Whop. The artist's id and what they bought go in
// the checkout's metadata, which Whop copies onto the payment and the membership.
//
// Credits: `payment.succeeded` grants for a pack (`one_time`) and for every charge that starts or
// renews a plan (`subscription_create`, `subscription_cycle`), never for a mid-cycle change. A
// renewal's metadata is read from its membership when the payment doesn't carry it. The plan name
// follows `membership.activated` and `membership.updated`. Grants are keyed by the payment id, so a
// retried webhook never grants twice.
//
// Checked against Whop's docs and @whop/sdk 2.8.1 on 2026-12-02: API https://api.whop.com/api/v1
// (sandbox https://sandbox-api.whop.com/api/v1), POST /checkout_configurations, GET /memberships/{id},
// Standard Webhooks signatures with the `ws_` secret.

import { unwrapWebhook } from '@whop/sdk/helpers';

import { ProviderError } from './beeble.mjs';

const API = { production: 'https://api.whop.com/api/v1', sandbox: 'https://sandbox-api.whop.com/api/v1' };
const API_VERSION = '2026-11-13-1';

/** What's for sale. Prices in dollars; a plan renews every 30 days. */
export const ITEMS = {
  standard: { title: 'Showtime Standard', price: 149, renews: true, credits: 2, plan: 'Standard' },
  premium: { title: 'Showtime Premium', price: 299, renews: true, credits: 2, plan: 'Premium' },
  pack1: { title: 'Showtime credit (1 switched minute)', price: 79, renews: false, credits: 1 },
  pack3: { title: 'Showtime credits (3 switched minutes)', price: 199, renews: false, credits: 3 },
};

const GRANTS = ['subscription_create', 'subscription_cycle', 'one_time'];
const LIVE = ['active', 'trialing', 'past_due', 'canceling'];

/**
 * @param {{ apiKey?: string, webhookSecret?: string, environment?: string, accounts: ReturnType<typeof import('./accounts.mjs').createAccounts>, fetch?: typeof fetch }} cfg
 */
export function createWhop(cfg) {
  const { accounts } = cfg;
  const doFetch = cfg.fetch ?? fetch;
  const base = cfg.environment === 'sandbox' ? API.sandbox : API.production;

  async function whop(method, path, body) {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json', 'api-version-date': API_VERSION },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) {
      console.error('whop:', method, path, res.status, data?.error?.message);
      throw new ProviderError('Payments are not answering right now. Try again in a minute.', 502);
    }
    return data;
  }

  /** The artist and what they bought, from the payment or else from its membership. */
  async function whoAndWhat(payment) {
    let meta = payment.metadata ?? {};
    if ((!meta.user_id || !meta.item) && payment.membership_id) meta = (await whop('GET', `/memberships/${encodeURIComponent(payment.membership_id)}`)).metadata ?? {};
    const user = meta.user_id ? await accounts.userBy('id', String(meta.user_id)) : undefined;
    return { user, item: ITEMS[meta.item] ? String(meta.item) : undefined };
  }

  return {
    /** A Whop checkout page for a plan or a pack. The app opens its URL. */
    async checkout(user, input, appUrl) {
      const key = input?.item;
      const it = ITEMS[key];
      if (!it) throw new ProviderError('Pick a plan or a credit pack.', 400, 'BAD_ITEM');
      if (it.renews && user.plan && user.plan !== 'none') throw new ProviderError('You already have a plan. Change it from Manage subscription.', 409, 'HAS_PLAN');
      const made = await whop('POST', '/checkout_configurations', {
        mode: 'payment',
        metadata: { user_id: user.id, item: key },
        redirect_url: `${appUrl}/paid?item=${encodeURIComponent(key)}`,
        variant: {
          title: it.title,
          currency: 'usd',
          visibility: 'hidden',
          ...(it.renews ? { billing_type: 'renewal', renewal_price: it.price, initial_price: 0, billing_period: 30 } : { billing_type: 'one_time', initial_price: it.price }),
        },
      });
      if (!made?.purchase_url) throw new ProviderError('Checkout didn’t open. Try again.', 502);
      return { url: made.purchase_url };
    },

    /** The artist's Whop page for their plan: cancel, change the card, see receipts. */
    async portal(user) {
      if (!user.billing_ref) throw new ProviderError('Nothing to manage yet: you don’t have a plan.', 404, 'NO_CUSTOMER');
      const membership = await whop('GET', `/memberships/${encodeURIComponent(user.billing_ref)}`);
      return { url: membership?.manage_url || 'https://whop.com/@me/settings/orders/' };
    },

    /** Whop's events, signature checked against the raw body. */
    async webhook(rawBody, headers) {
      if (!cfg.webhookSecret) throw new ProviderError('The payment webhook is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      let event;
      try {
        event = unwrapWebhook(rawBody, { headers, key: cfg.webhookSecret });
      } catch {
        throw new ProviderError('Bad signature.', 400, 'BAD_SIGNATURE');
      }
      const data = event?.data ?? {};
      switch (event?.type) {
        case 'payment.succeeded': {
          if (data.status && data.status !== 'paid') break;
          if (!GRANTS.includes(data.billing_reason ?? 'one_time')) break;
          const { user, item } = await whoAndWhat(data);
          if (!user || !item) {
            console.error('whop: no artist or item for payment', data.id);
            break;
          }
          const it = ITEMS[item];
          await accounts.grant(user.id, `whop:${data.id}`, it.credits, it.renews ? 'plan' : 'pack');
          if (it.renews) {
            await accounts.setPlan(user.id, it.plan);
            if (data.membership_id) await accounts.setBillingRef(user.id, data.membership_id);
          }
          break;
        }
        case 'membership.activated':
        case 'membership.updated': {
          const item = ITEMS[data.metadata?.item];
          if (!item?.renews || !data.metadata?.user_id) break;
          const user = await accounts.userBy('id', String(data.metadata.user_id));
          if (!user) break;
          await accounts.setPlan(user.id, LIVE.includes(data.status) ? item.plan : 'none');
          if (data.id) await accounts.setBillingRef(user.id, data.id);
          break;
        }
        case 'payment.failed':
          // Whop retries the card and emails the artist; the plan follows the membership's status.
          console.warn('whop: payment failed', data.id);
          break;
        default:
          break;
      }
      return { received: true };
    },
  };
}

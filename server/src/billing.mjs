// Payments on Stripe, as Stripe's plan for Showtime laid it out: Stripe-hosted Checkout for the
// monthly plans and the credit packs, the customer portal for cancelling and changing the card, and
// a signed webhook that is the only thing that ever adds credits.
//
// Prices are found by lookup key, so test and live accounts only need the same four keys:
//   showtime_standard_monthly  showtime_premium_monthly  showtime_pack_1  showtime_pack_3
// Each price's metadata says how many credits it gives (`credits`) and, for a plan, its name (`plan`).
//
// Credits: a pack grants on checkout.session.completed once it's paid; a plan grants on every
// invoice.paid that starts or renews it (not on mid-cycle plan changes). The plan name follows
// customer.subscription.* events. Grants are keyed by the Stripe object id, so a retried webhook
// never grants twice.

import { ProviderError } from './beeble.mjs';

export const ITEMS = {
  standard: { lookup: 'showtime_standard_monthly', mode: 'subscription' },
  premium: { lookup: 'showtime_premium_monthly', mode: 'subscription' },
  pack1: { lookup: 'showtime_pack_1', mode: 'payment' },
  pack3: { lookup: 'showtime_pack_3', mode: 'payment' },
};

const LIVE_STATUSES = ['active', 'trialing', 'past_due'];

const credits = (price) => Math.max(0, Number(price?.metadata?.credits) || 0);

/**
 * @param {{ stripe: import('stripe').Stripe, accounts: ReturnType<typeof import('./accounts.mjs').createAccounts>, webhookSecret?: string }} cfg
 */
export function createBilling(cfg) {
  const { stripe, accounts } = cfg;
  const prices = new Map();

  async function priceFor(item) {
    const it = ITEMS[item];
    if (!it) throw new ProviderError('Pick a plan or a credit pack.', 400, 'BAD_ITEM');
    if (!prices.has(it.lookup)) {
      const found = await stripe.prices.list({ lookup_keys: [it.lookup], active: true, limit: 1 });
      if (!found.data[0]) throw new ProviderError('That plan is not for sale right now.', 503, 'NO_PRICE');
      prices.set(it.lookup, found.data[0]);
    }
    return { ...it, price: prices.get(it.lookup) };
  }

  /** The artist's Stripe customer, made the first time they buy. */
  async function customerFor(user) {
    if (user.stripe_customer) return user.stripe_customer;
    const customer = await stripe.customers.create({ email: user.email ?? undefined, metadata: { user_id: user.id } }, { idempotencyKey: `customer-${user.id}` });
    await accounts.setStripeCustomer(user.id, customer.id);
    return customer.id;
  }

  /** The artist behind a Stripe customer: by our record, or the id we put on the customer. */
  async function userForCustomer(customerId) {
    if (!customerId) return undefined;
    const id = typeof customerId === 'string' ? customerId : customerId.id;
    const user = await accounts.userBy('stripe_customer', id);
    if (user) return user;
    const customer = await stripe.customers.retrieve(id);
    const userId = customer && !customer.deleted ? customer.metadata?.user_id : undefined;
    return userId ? accounts.userBy('id', userId) : undefined;
  }

  /** The portal's settings: cancel at the end of the period, update the card, see invoices, switch plans. */
  let portalConfig;
  async function portalConfiguration() {
    if (portalConfig) return portalConfig;
    const existing = await stripe.billingPortal.configurations.list({ active: true, limit: 10 });
    const ours = existing.data.find((c) => c.metadata?.showtime === '1');
    if (ours) return (portalConfig = ours.id);
    const [standard, premium] = await Promise.all([priceFor('standard'), priceFor('premium')]);
    const made = await stripe.billingPortal.configurations.create({
      metadata: { showtime: '1' },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        subscription_cancel: { enabled: true, mode: 'at_period_end' },
        subscription_update: {
          enabled: true,
          default_allowed_updates: ['price'],
          proration_behavior: 'create_prorations',
          products: [
            { product: String(standard.price.product), prices: [standard.price.id] },
            { product: String(premium.price.product), prices: [premium.price.id] },
          ],
        },
      },
    });
    return (portalConfig = made.id);
  }

  async function grantForSubscription(subscriptionId, ref, reason) {
    const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['items.data.price'] });
    const user = await userForCustomer(sub.customer);
    if (!user) return console.error('billing: no artist for subscription', subscriptionId);
    const price = sub.items?.data?.[0]?.price;
    await accounts.grant(user.id, ref, credits(price), reason);
    if (LIVE_STATUSES.includes(sub.status)) await accounts.setPlan(user.id, price?.metadata?.plan);
  }

  async function syncPlan(sub) {
    const user = await userForCustomer(sub.customer);
    if (!user) return;
    const price = sub.items?.data?.[0]?.price;
    await accounts.setPlan(user.id, LIVE_STATUSES.includes(sub.status) ? price?.metadata?.plan : 'none');
  }

  return {
    /** A Checkout page for a plan or a pack. The app opens its URL. */
    async checkout(user, input, appUrl) {
      const { price, mode } = await priceFor(input?.item);
      if (mode === 'subscription' && user.plan && user.plan !== 'none')
        throw new ProviderError('You already have a plan. Change it from Manage subscription.', 409, 'HAS_PLAN');
      const session = await stripe.checkout.sessions.create({
        mode,
        customer: await customerFor(user),
        client_reference_id: user.id,
        line_items: [{ price: price.id, quantity: 1 }],
        success_url: `${appUrl}/paid?item=${encodeURIComponent(input.item)}`,
        cancel_url: `${appUrl}/paywall`,
        metadata: { user_id: user.id, item: input.item },
        ...(mode === 'subscription' ? { subscription_data: { metadata: { user_id: user.id } } } : {}),
        allow_promotion_codes: true,
      });
      return { url: session.url };
    },

    /** The Stripe customer portal: cancel, change the card, switch plans, see invoices. */
    async portal(user, appUrl) {
      if (!user.stripe_customer) throw new ProviderError('Nothing to manage yet: you haven’t bought anything.', 404, 'NO_CUSTOMER');
      const session = await stripe.billingPortal.sessions.create({ customer: user.stripe_customer, return_url: `${appUrl}/account`, configuration: await portalConfiguration() });
      return { url: session.url };
    },

    /** Stripe's events, signature checked against the raw body. */
    async webhook(rawBody, signature) {
      if (!cfg.webhookSecret) throw new ProviderError('The payment webhook is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      let event;
      try {
        event = await stripe.webhooks.constructEventAsync(rawBody, signature ?? '', cfg.webhookSecret);
      } catch {
        throw new ProviderError('Bad signature.', 400, 'BAD_SIGNATURE');
      }
      const obj = event.data.object;
      switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded': {
          // Packs only: a plan's credits come with its invoice.
          if (obj.mode !== 'payment' || obj.payment_status !== 'paid') break;
          const user = (obj.client_reference_id && (await accounts.userBy('id', obj.client_reference_id))) || (await userForCustomer(obj.customer));
          if (!user) {
            console.error('billing: no artist for checkout', obj.id);
            break;
          }
          const items = await stripe.checkout.sessions.listLineItems(obj.id, { limit: 5, expand: ['data.price'] });
          const total = items.data.reduce((n, li) => n + credits(li.price) * (li.quantity ?? 1), 0);
          await accounts.grant(user.id, `checkout:${obj.id}`, total, 'pack');
          break;
        }
        case 'invoice.paid': {
          if (!['subscription_create', 'subscription_cycle'].includes(obj.billing_reason)) break;
          const sub = obj.parent?.subscription_details?.subscription ?? obj.subscription;
          if (sub) await grantForSubscription(typeof sub === 'string' ? sub : sub.id, `invoice:${obj.id}`, 'plan');
          break;
        }
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const sub = event.type === 'customer.subscription.deleted' ? { ...obj, status: 'canceled' } : await stripe.subscriptions.retrieve(obj.id, { expand: ['items.data.price'] });
          await syncPlan(sub);
          break;
        }
        case 'invoice.payment_failed':
          // Stripe retries the card and emails the artist; the plan stays until the subscription ends.
          console.warn('billing: payment failed', obj.id);
          break;
        default:
          break;
      }
      return { received: true };
    },
  };
}

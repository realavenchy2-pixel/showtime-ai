// The owner's checkup: does every service this server uses really work, and is it paid for?
//
// A key can look fine and still have no billing behind it, so where a free call can't tell, this makes
// the smallest real one (all together about 20 cents). Only the owner can run it, and only the owner
// ever sees these names: artists never learn which companies are behind the app.

const TIMEOUT_MS = 45_000;

/** Provider words that mean "add a card or top up", whatever status they came with. */
const MONEY = /credit balance|billing|insufficient|quota|exhausted|balance|payment|top up|locked|limit: 0|free tier|spend(ing)? (limit|cap)|upgrade|plan/i;
/** What Stripe has to tell the studio about, for a payment to land and a refund to come back off. */
const PAID_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'charge.refunded'];
const KEY = /api key|unauthori[sz]ed|invalid.*(key|token)|authentication|permission|forbidden/i;

function verdict(status, message) {
  if (status === 402 || (MONEY.test(message) && status !== 401)) return 'billing';
  if (status === 401 || status === 403 || KEY.test(message)) return 'key';
  return 'error';
}

/**
 * @param {{ env: Record<string, string | undefined>, fetch: typeof fetch, face?: () => Promise<{ directors: number, faces: number, lines?: number, refused: string[] }>, testing?: boolean, appUrl: string, sql?: (text: string, params?: unknown[]) => Promise<any[]>, switchOn: boolean, switchWhen: string, models: { claude: string, openaiImage?: string, googleImage?: string }, apiVersion: string }} cfg
 */
export async function checkup(cfg) {
  const { env } = cfg;

  async function call(url, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await cfg.fetch(url, { ...init, signal: controller.signal });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
      const raw = data?.error?.message ?? data?.detail ?? data?.message ?? data?.error ?? text;
      return { ok: res.ok, status: res.status, data, message: typeof raw === 'string' ? raw.slice(0, 220) : JSON.stringify(raw ?? '').slice(0, 220) };
    } catch (err) {
      return { ok: false, status: 0, message: controller.signal.aborted ? 'It took too long to answer.' : err instanceof Error ? err.message : 'No answer.' };
    } finally {
      clearTimeout(timer);
    }
  }
  const json = (key, body, header = 'authorization', value = `Bearer ${key}`) => ({ method: 'POST', headers: { [header]: value, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const from = (r, ok) => (r.ok ? { state: 'ok', detail: ok } : { state: verdict(r.status, r.message), detail: r.message });

  const checks = [
    {
      id: 'director',
      name: 'Claude',
      does: "The director's brain: talk, the plan, take checks",
      fix: 'https://platform.claude.com/settings/billing',
      key: env.ANTHROPIC_API_KEY,
      run: async () =>
        from(
          await call('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': cfg.apiVersion, 'content-type': 'application/json' },
            body: JSON.stringify({ model: cfg.models.claude, max_tokens: 256, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Say ok.' }] }),
          }),
          `Answering on ${cfg.models.claude}.`,
        ),
    },
    {
      id: 'face',
      name: 'Anam',
      does: "The director's face and voice",
      fix: 'https://lab.anam.ai/billing',
      key: env.ANAM_API_KEY,
      run: async () => {
        // Opens a line to the first director, so a face, a voice or a setting that would be refused on a
        // call is refused here. Nobody picks up, so it costs no minutes.
        try {
          const t = await cfg.face();
          const ready = `${t.directors} directors ready and ${t.faces} faces to build one from.${t.refused.length ? ` A plainer setup had to be used: ${t.refused[0]}` : ''}`;
          // Fine for him alone. With strangers on it, the second one gets nobody.
          if (t.lines === 1) return { state: 'small', detail: `${ready} This plan holds one call at a time: with strangers on it, go up a plan.` };
          return { state: 'ok', detail: `${ready}${t.lines ? ` ${t.lines} calls at a time.` : ''} The plan sets the minutes: check them on Anam's billing page.` };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return { state: verdict(err?.status ?? 0, message), detail: message };
        }
      },
    },
    {
      id: 'broll',
      name: 'fal',
      does: 'B-roll, sound effects, change any part, song uploads, 1440p and 4K, and the words when Google is busy',
      fix: 'https://fal.ai/dashboard/billing',
      key: env.FAL_KEY,
      // An account with no balance is locked, and only a real call says so. This one is under a cent.
      run: async () => from(await call('https://fal.run/fal-ai/flux/schnell', json(env.FAL_KEY, { prompt: 'a plain grey wall', image_size: { width: 256, height: 256 }, num_images: 1 }, 'authorization', `Key ${env.FAL_KEY}`)), 'Paid up and rendering.'),
    },
    {
      id: 'google',
      name: 'Google Gemini',
      does: 'The song read, half the backgrounds, switch previews',
      fix: 'https://aistudio.google.com/billing',
      key: env.GEMINI_API_KEY,
      // The free tier answers text but not images, so only an image shows the billing is on.
      run: async () =>
        from(
          await call(
            `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
            json('', { model: cfg.models.googleImage, input: 'A plain grey wall.', response_format: { type: 'image', aspect_ratio: '16:9', image_size: '1K' } }, 'x-checkup', '1'),
          ),
          'Paid up and painting.',
        ),
    },
    {
      id: 'openai',
      name: 'OpenAI',
      does: 'The other half of the backgrounds, and the backup for the first',
      fix: 'https://platform.openai.com/settings/organization/billing/overview',
      key: env.OPENAI_API_KEY,
      run: async () => from(await call('https://api.openai.com/v1/images/generations', json(env.OPENAI_API_KEY, { model: cfg.models.openaiImage, prompt: 'A plain grey wall.', size: '1024x1024', quality: 'low', n: 1 })), 'Paid up and painting.'),
    },
    {
      id: 'voice',
      name: 'OpenAI (voice)',
      does: "Nova's voice that listens and talks at once",
      fix: 'https://platform.openai.com/settings/organization/billing/overview',
      key: env.OPENAI_LIVE_KEY || env.OPENAI_API_KEY,
      // Free to ask, so it says the key can use it and not if there's money on it.
      run: async () => from(await call(`https://api.openai.com/v1/models/${env.OPENAI_LIVE_MODEL || 'gpt-live-1.2'}`, { headers: { authorization: `Bearer ${env.OPENAI_LIVE_KEY || env.OPENAI_API_KEY}` } }), 'The key can use it. A call says if the account has a balance.'),
    },
    {
      id: 'stripe',
      name: 'Stripe',
      does: 'Payments',
      fix: 'https://dashboard.stripe.com/account/onboarding',
      key: env.STRIPE_SECRET_KEY,
      run: async () => {
        const as = { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } };
        const r = await call('https://api.stripe.com/v1/balance', as);
        if (!r.ok) return from(r, '');
        if (!env.STRIPE_WEBHOOK_SECRET) return { state: 'error', detail: 'The key works, but STRIPE_WEBHOOK_SECRET is missing, so a refund would never come off the balance.' };
        if (!r.data?.livemode) return { state: 'test', detail: cfg.testing ? 'Test mode, and open: made-up cards add real balance here. Never on the site artists use.' : 'Test mode: nobody can pay yet, and made-up cards add nothing. Put the live key in to open it.' };
        // Test mode's webhook doesn't come along to live. A key that isn't allowed to look at them can't say.
        const at = `${cfg.appUrl}/api/v1/stripe/webhook`;
        const hooks = await call('https://api.stripe.com/v1/webhook_endpoints?limit=100', as);
        const ours = hooks.data?.data?.find?.((w) => w.url === at && w.status === 'enabled');
        const missed = ours?.enabled_events?.includes('*') ? [] : PAID_EVENTS.filter((e) => !ours?.enabled_events?.includes(e));
        if (hooks.ok && missed.length) return { state: 'error', detail: `Live, but Stripe isn't set to tell the studio about ${ours ? missed.join(', ') : 'payments and refunds'}. In live mode, ${ours ? 'add that to' : 'add'} the webhook at ${at}.` };
        return { state: 'ok', detail: 'Live: real cards get charged.' };
      },
    },
    {
      id: 'database',
      name: 'Neon',
      does: 'Accounts and credits',
      fix: 'https://console.neon.tech',
      key: cfg.sql ? 'set' : undefined,
      run: async () => {
        try {
          await cfg.sql('SELECT 1 AS ok');
          return { state: 'ok', detail: 'Reading and writing.' };
        } catch (err) {
          return { state: 'error', detail: err instanceof Error ? err.message.slice(0, 200) : 'No answer.' };
        }
      },
    },
    {
      id: 'signin',
      name: 'Google sign-in',
      does: 'How artists get in',
      fix: 'https://console.cloud.google.com/auth/audience',
      key: env.GOOGLE_CLIENT_ID,
      run: async () => ({ state: 'ok', detail: 'On, for anybody with a Google account. Testing or not makes no difference: it only asks for a name and an email.' }),
    },
    {
      id: 'youtube',
      name: 'YouTube',
      does: 'Finds real videos for songs like theirs',
      fix: 'https://console.cloud.google.com/apis/credentials',
      key: env.YOUTUBE_API_KEY,
      optional: true,
      run: async () => from(await call(`https://www.googleapis.com/youtube/v3/videoCategories?part=snippet&regionCode=US&key=${encodeURIComponent(env.YOUTUBE_API_KEY)}`), 'On.'),
    },
    {
      id: 'email',
      name: 'Resend',
      does: 'Sign-in by email link',
      fix: 'https://resend.com/overview',
      key: env.RESEND_API_KEY && env.EMAIL_FROM ? 'set' : undefined,
      optional: true,
      run: async () => ({ state: 'ok', detail: 'Set.' }),
    },
    {
      id: 'switch',
      name: 'Beeble',
      does: 'Put me somewhere new',
      fix: 'https://beeble.ai',
      key: cfg.switchOn ? env.BEEBLE_API_KEY : undefined,
      soon: !cfg.switchOn,
      run: async () => from(await call('https://api.beeble.ai/v1/account/info', { headers: { 'x-api-key': env.BEEBLE_API_KEY } }), 'Connected.'),
    },
  ];

  return Promise.all(
    checks.map(async ({ key, run, soon, optional, ...c }) => {
      if (soon) return { ...c, state: 'soon', detail: `Opens in ${cfg.switchWhen}. Set SWITCH to "on" when their API is ready.` };
      if (!key) return { ...c, state: optional ? 'off' : 'missing', detail: optional ? 'Not set up. The app works without it.' : 'No key on the server.' };
      return { ...c, ...(await run()) };
    }),
  );
}

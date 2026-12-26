// The Showtime studio server: holds the provider keys and runs the AI steps for the app.
// One fetch-style handler, no dependencies, so it runs on Vercel, Cloudflare Workers, Deno or plain Node.
//
//   GET  /v1/health                 is the server up
//   GET  /v1/capabilities           what this server can run (switch, b-roll, backgrounds, director, upscale)
//   POST /v1/uploads                a slot to upload a shot or reference image to Beeble
//   PUT  /v1/uploads/proxy?url=     the same upload sent through this server (when the browser can't PUT directly)
//   POST /v1/switch                 start one SwitchX generation        GET /v1/switch/:id   where it stands
//   POST /v1/broll                  start one b-roll clip               GET /v1/broll/:id    where it stands
//   POST /v1/sfx                    sound effects for a b-roll clip     GET /v1/sfx/:id      where it stands
//   POST /v1/fill                   change one part of a stretch        GET /v1/fill/:id     where it stands
//   POST /v1/preview                the artist's frame put into a scene's background (a preview of the switch)
//   POST /v1/references             paint a background for a scene (default image model; a redo goes to the backup)
//   POST /v1/director               the director's answer plus commands (Claude); `voice: true` when it's spoken
//   POST /v1/director/scout         the walkaround: Claude looks at frames of the artist's spots and pitches how to use them
//   POST /v1/director/review        a take just landed: Claude looks at frames of it, keep it or run it back
//   POST /v1/director/live          one turn of a call, streamed line by line so the director talks right away
//   GET  /v1/director/cast          the directors an artist can pick (name, face, what they're like)   (public)
//   GET  /v1/director/options       the faces, voices and attitudes to build their own from             (public)
//   POST /v1/director/call          a one-time token to talk to one of them face to face (live avatar)
//   POST /v1/director/call/end      the call is over: how long it really ran
//   GET  /v1/checkup                the owner only: does every service work, and is it paid for
//   POST /v1/upscale/upload         a signed slot in fal storage for a rendered video (1440p and 4K)
//   POST /v1/upscale                start a Topaz upscale               GET /v1/upscale/:id  where it stands
//   GET  /v1/fetch?url=             a finished render, passed through so the browser can read it
//   POST /v1/song/upload            a signed slot in fal storage for the artist's song
//   POST /v1/song/read              the director's read of the song: genre, mood, energy, and songs it sounds like with their videos
//
// Accounts and payments (when DATABASE_URL is set; see accounts.mjs and stripe.mjs):
//   GET  /v1/account/options        how artists can sign in, and whether payments are on        (public)
//   POST /v1/auth/email             email a one-time sign-in link                                (public)
//   POST /v1/auth/verify            trade the link's token for a session                         (public)
//   POST /v1/auth/google            trade a Google ID token for a session                        (public)
//   POST /v1/stripe/webhook         Stripe's events: the only way credits are added                (public, signed)
//   GET  /v1/me                     the signed-in artist: email, plan, credits
//   POST /v1/auth/signout           end this session
//   POST /v1/billing/checkout       a Stripe Checkout page for a plan or a credit pack
//   POST /v1/billing/portal         the artist's Stripe billing page for their plan
//
// The switch opens when SWITCH is "on" (and its key is set). Until then nothing can be charged for it and
// the app says when it opens (SWITCH_WHEN, "early January"). Everything else runs live without it.
//
// Who may call the rest (all of it signed in with `authorization: Bearer <session>` unless said):
//   - testers and the owner with the access code (header `x-showtime-key`, SHOWTIME_APP_KEY)
//   - the owner signed in with an email in OWNER_EMAILS: full access, never charged
//   - an artist. The heavy steps (uploads, switch, b-roll, backgrounds, upscale) charge the video named
//     in `x-showtime-project` the first time: 1 credit, or half for a video shot where they are
//     (`x-showtime-real: 1`, which then can't use the switch). The light steps (song read, director,
//     downloads) need an account that has paid for something or still has the free video to make.
// With no access code and no database the server is open, for local development.

import { neon } from '@neondatabase/serverless';

import { createAccounts, publicUser } from './accounts.mjs';
import { createAvatar } from './avatar.mjs';
import { createBeeble, ProviderError } from './beeble.mjs';
import { createStripe } from './stripe.mjs';
import { createBroll } from './broll.mjs';
import { checkup } from './checkup.mjs';
import { API_VERSION, DEFAULT_MODEL, DEFAULT_SMART_MODEL, direct, review, scout, talk } from './claude.mjs';
import { createSongRead } from './songread.mjs';
import { createUpscale } from './upscale.mjs';

const RESULT_HOSTS = /(^|\.)(beeble\.ai|higgsfield\.ai|amazonaws\.com|googleapis\.com|googleusercontent\.com|cloudfront\.net|fal\.media|fal\.run|r2\.cloudflarestorage\.com|blob\.core\.windows\.net)$/i;

// White label: the app never names the companies or models behind it, errors included.
const NAMES = [
  [/\bbeeble(?:\.ai)?(?:'s)?\b/gi, 'the switch'],
  [/\bswitch\s?x(?:[\s-]*\d+(?:\.\d+)?)?\b/gi, 'the switch'],
  [/\btopaz(?:\s+(?:proteus|starlight))?\b/gi, 'the upscaler'],
  [/\b(?:proteus|starlight)\b/gi, 'the upscaler'],
  [/\b(?:openai|chatgpt|gpt[\s-]?image[\w.-]*|sunburst)\b/gi, 'the image service'],
  [/\b(?:gemini(?:[\s-]+(?:omni|\d[\w.-]*))*|nano\s+banana(?:\s+(?:pro|\d+(?:\.\d+)?))?|google)\b/gi, 'the render service'],
  [/\bomni\b/gi, 'the render service'],
  [/\b(?:minimax(?:\s+h3)?|h3|hailuo|seedance|kling|veo|sora|magi-?2?|sand\.ai|higgsfield)\b/gi, 'the render service'],
  [/\bfal(?:\.ai|\.run|\.media)?\b/gi, 'the render service'],
  [/\byoutube\b/gi, 'the video search'],
  [/\b(?:muse(?:[\s-]+video)?(?:[\s-]*\d+(?:\.\d+)?)?)\b/gi, 'the render service'],
  [/\bwan[\s-]*vace(?:[\s-]*14b)?\b/gi, 'the editor'],
  [/\bvace\b/gi, 'the editor'],
  [/\bmirelo(?:[\s-]*ai)?(?:[\s-]*sfx[\s-]*\d+(?:\.\d+)?)?\b/gi, 'the sound service'],
  [/\b(?:anthropic|claude(?:-[\w.-]+)?)\b/gi, 'the director'],
  [/\banam(?:\.ai)?\b/gi, 'the director'],
  [/\bcara[\s-]?\d(?:\.\d+)?(?:-\w+)?\b/gi, 'the director'],
  [/\beleven\s?labs(?:\s+voice)?\b/gi, 'the voice'],
];

export function plainWords(text) {
  let out = String(text);
  for (const [re, word] of NAMES) out = out.replace(re, word);
  // "OpenAI gpt-image-2.6" becomes one "the image service", not two.
  for (const word of new Set(NAMES.map(([, w]) => w))) out = out.replace(new RegExp(`${word}(?:[\\s,/-]+${word})+`, 'gi'), word);
  return out.replace(/\b(the)\s+the\b/gi, '$1');
}

function allowedHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && RESULT_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

/** Routes anyone may call: health, sign-in and Stripe's webhook. */
const PUBLIC = new Set(['/', '/v1/health', '/v1/account/options', '/v1/auth/email', '/v1/auth/verify', '/v1/auth/google', '/v1/stripe/webhook', '/v1/director/cast', '/v1/director/options']);
/** Routes that only make sense for a signed-in artist. */
const ACCOUNT = new Set(['/v1/me', '/v1/auth/signout', '/v1/billing/checkout', '/v1/billing/portal', '/v1/billing/session']);
/** Steps that spend real money on a video: the first one charges it. */
const HEAVY = [/^\/v1\/uploads(\/proxy)?$/, /^\/v1\/switch(\/[^/]+)?$/, /^\/v1\/broll(\/[^/]+)?$/, /^\/v1\/sfx(\/[^/]+)?$/, /^\/v1\/fill(\/[^/]+)?$/, /^\/v1\/references$/, /^\/v1\/preview$/, /^\/v1\/upscale(\/upload|\/[^/]+)?$/];
/** Prices and the charge for a video made on the device: signed in, but no studio access needed to ask. */
const QUOTE = new Set(['/v1/quote', '/v1/videos/charge']);

/** Of the paid steps, the ones a video shot where the artist is never uses. */
const SWITCH_ONLY = [/^\/v1\/uploads(\/proxy)?$/, /^\/v1\/switch(\/[^/]+)?$/, /^\/v1\/references$/];
/** The longest one call runs. The face service's own plan can make it shorter. */
const MAX_CALL_MINUTES = 10;
/** Roughly what the light AI steps cost each time, so a day of them has a limit too. */
const LIGHT_USD = { live: 0.012, chat: 0.02, plan: 0.12, scout: 0.06, review: 0.05, read: 0.03 };
/** What a minute face to face costs us, their voice and face together. */
const FACE_USD = 0.14;
/** Errors that really are about who's asking, so they keep their 401. */
const AUTH_CODES = new Set(['BAD_ACCESS_CODE', 'SIGN_IN', 'LINK_EXPIRED', 'GOOGLE_FAILED']);

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch?: typeof fetch, sql?: (text: string, params?: unknown[]) => Promise<any[]> }} [deps]
 * @returns {(request: Request) => Promise<Response>}
 */
export function createApp(env, deps = {}) {
  const doFetch = deps.fetch ?? globalThis.fetch;
  // Off until the provider's API is ready, so nobody is ever charged for a switch that can't run.
  const switchAsked = (env.SWITCH ?? '').trim().toLowerCase() === 'on';
  const switchOn = switchAsked && !!env.BEEBLE_API_KEY;
  const switchWhen = env.SWITCH_WHEN?.trim() || 'early January';
  const beeble = switchOn ? createBeeble({ apiKey: env.BEEBLE_API_KEY, fetch: doFetch, prefer: env.SWITCHX_VERSION || undefined }) : undefined;
  const higgsfieldKey = env.HIGGSFIELD_API_KEY || (env.HF_API_KEY_ID && env.HF_API_KEY_SECRET ? `${env.HF_API_KEY_ID}:${env.HF_API_KEY_SECRET}` : undefined);
  const broll = createBroll({ falKey: env.FAL_KEY, geminiKey: env.GEMINI_API_KEY, higgsfieldKey, magiModel: env.HIGGSFIELD_MAGI_MODEL, falH3Model: env.FAL_H3_MODEL, falOmniModel: env.FAL_OMNI_MODEL, falMuseModel: env.FAL_MUSE_MODEL, falSfxModel: env.FAL_SFX_MODEL, falFillModel: env.FAL_FILL_MODEL, fetch: doFetch });
  const upscale = createUpscale({ falKey: env.FAL_KEY, fetch: doFetch, restUrl: env.FAL_REST_URL, cleanModel: env.FAL_UPSCALE_MODEL, detailModel: env.FAL_UPSCALE_DETAIL_MODEL });
  const songRead = createSongRead({ geminiKey: env.GEMINI_API_KEY, youtubeKey: env.YOUTUBE_API_KEY, model: env.GEMINI_READ_MODEL, backupModel: env.GEMINI_READ_BACKUP_MODEL, fetch: doFetch });
  const claude = env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL, smartModel: env.CLAUDE_SMART_MODEL, voiceModel: env.CLAUDE_VOICE_MODEL, fetch: doFetch } : undefined;
  // The director's face and voice, live. Optional: without it the director talks in the chat.
  const avatar = env.ANAM_API_KEY ? createAvatar({ apiKey: env.ANAM_API_KEY, cast: env.DIRECTOR_CAST, avatarModel: env.ANAM_AVATAR_MODEL, callMinutes: env.ANAM_CALL_MINUTES, base: env.ANAM_API_URL, fetch: doFetch }) : undefined;
  const origins = (env.ALLOWED_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean);

  const db = deps.sql ?? (env.DATABASE_URL ? ((client) => (text, params) => client.query(text, params))(neon(env.DATABASE_URL)) : undefined);
  const accounts = db ? createAccounts({ sql: db, env, fetch: doFetch }) : undefined;
  const billing = accounts && env.STRIPE_SECRET_KEY ? createStripe({ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET, accounts, fetch: doFetch }) : undefined;
  const appUrlDefault = (env.APP_URL || 'https://www.showtimeai.app').replace(/\/+$/, '');

  /** Where sign-in links and checkout send the artist back: the app that asked, if it's this server's own site. */
  function appUrl(request, url) {
    const origin = request.headers.get('origin') ?? '';
    try {
      const o = new URL(origin);
      if (o.host === url.host || origins.includes(origin) || origin === appUrlDefault) return o.origin;
    } catch {
      // no origin header: the default
    }
    return appUrlDefault;
  }

  function bearer(request) {
    const h = request.headers.get('authorization') ?? '';
    return /^Bearer\s+(\S+)$/i.exec(h)?.[1];
  }

  function cors(request) {
    const origin = request.headers.get('origin') ?? '';
    const allow = origins.includes('*') ? '*' : origins.includes(origin) ? origin : origins[0];
    return {
      'access-control-allow-origin': allow,
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, x-showtime-key, x-showtime-project, x-showtime-real',
      'access-control-max-age': '86400',
      vary: 'origin',
    };
  }

  function json(request, body, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(request) } });
  }

  function fail(request, err) {
    const status = err instanceof ProviderError ? (err.status >= 400 && err.status < 600 ? err.status : 502) : 500;
    console.error('studio:', err instanceof Error ? err.message : err);
    const message = plainWords(err instanceof Error ? err.message : 'Something went wrong on the studio server.');
    const code = err instanceof ProviderError ? err.code : undefined;
    return json(request, { error: { message, code } }, status === 401 && !AUTH_CODES.has(code) ? 502 : status);
  }

  async function body(request) {
    try {
      return (await request.json()) ?? {};
    } catch {
      throw new ProviderError('The request body was not JSON.', 400);
    }
  }

  /** The switch, or when it opens. */
  function needSwitch() {
    if (!switchAsked) throw new ProviderError(`Putting you somewhere new opens in ${switchWhen}. Nothing was charged.`, 501, 'SWITCH_SOON');
    return need(beeble, 'The switch');
  }

  function need(thing, name) {
    if (!thing) throw new ProviderError(`${name} is not set up on this server yet.`, 501, 'NOT_CONFIGURED');
    return thing;
  }

  // Backgrounds: a default image model and a backup. A redo (the artist asked for something
  // different) goes to the backup first, for a real second opinion; either one covers for the other
  // when it fails or isn't set up. The app never learns which one made the picture.
  const painters = {
    openai: env.OPENAI_API_KEY ? { model: env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-sunburst', quality: env.OPENAI_IMAGE_QUALITY || 'high' } : undefined,
    google: env.GEMINI_API_KEY ? { model: env.GEMINI_IMAGE_MODEL || 'gemini-3-pro-image', size: env.GEMINI_IMAGE_SIZE || '2K' } : undefined,
  };

  async function paintOpenAI(prompt, aspect, signal) {
    const cfg = painters.openai;
    const res = await doFetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, prompt, size: aspect === '9:16' ? '1024x1536' : '1536x1024', quality: cfg.quality, n: 1 }),
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `OpenAI answered ${res.status}`, res.status);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError('The image model finished without an image.', 502);
    return { b64, mime: 'image/png' };
  }

  async function paintGoogle(prompt, aspect, signal) {
    const cfg = painters.google;
    // Same Interactions API the b-roll uses, asking for an image instead of a video.
    const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, input: prompt, response_format: { type: 'image', aspect_ratio: aspect === '9:16' ? '9:16' : '16:9', image_size: cfg.size } }),
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `Gemini answered ${res.status}`, res.status);
    const image = (data?.steps ?? []).flatMap((st) => st.content ?? []).find((c) => c.type === 'image' && c.data);
    if (!image) throw new ProviderError('The image model finished without an image.', 502);
    return { b64: image.data, mime: image.mime_type ?? 'image/png' };
  }

  /**
   * Paints one background within the request's time. Scenes get one option from each model, labeled
   * only "Option 1" and "Option 2": odd options start on Google's, even ones on OpenAI's. Without an
   * option number, the default model goes first (the backup first on a redo). Either covers for the other.
   */
  async function paint(prompt, aspect, retry, option) {
    const googleFirst = Number.isInteger(option) && option > 0 ? option % 2 === 1 : retry;
    const order = (googleFirst ? ['google', 'openai'] : ['openai', 'google']).filter((name) => painters[name]);
    if (order.length === 0) throw new ProviderError('Backgrounds are not set up on this server yet.', 501, 'NOT_CONFIGURED');
    let last;
    for (let i = 0; i < order.length; i++) {
      // The first try leaves room in the request for the backup.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), i === 0 && order.length > 1 ? 150_000 : 120_000);
      try {
        return await (order[i] === 'openai' ? paintOpenAI : paintGoogle)(prompt, aspect, controller.signal);
      } catch (err) {
        last = err;
        console.error(`references: ${order[i]} failed`, err instanceof Error ? err.message : err);
      } finally {
        clearTimeout(timer);
      }
    }
    throw last instanceof ProviderError ? last : new ProviderError('The background could not be made.', 502);
  }

  // Switch previews: the artist's frame from their best take, put into the scene's planned
  // background, so they see themselves switched before anything renders. Google's image model
  // first (it keeps a face and pose best), OpenAI's edit as the backup.
  const PREVIEW_PROMPT =
    'Photo edit for a music video. Image 1 is the artist. Image 2 is the location. Put the artist from image 1 into the location from image 2: ' +
    'same person, face, hair, clothes, pose, framing and camera angle as image 1, standing naturally in the location. Match the location\'s light direction, ' +
    'color, shadows and grain so it looks shot there. Keep the location the way it is. One photoreal frame, no text.';

  function dataPart(dataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
    if (!m || m[2].length > 4_000_000) return undefined;
    return { mime: m[1], b64: m[2] };
  }

  async function previewGoogle(person, place, aspect, signal) {
    const cfg = painters.google;
    const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        input: [
          { type: 'text', text: PREVIEW_PROMPT },
          { type: 'image', data: person.b64, mime_type: person.mime },
          { type: 'image', data: place.b64, mime_type: place.mime },
        ],
        response_format: { type: 'image', aspect_ratio: aspect === '9:16' ? '9:16' : '16:9', image_size: '1K' },
      }),
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `Gemini answered ${res.status}`, res.status);
    const image = (data?.steps ?? []).flatMap((st) => st.content ?? []).find((c) => c.type === 'image' && c.data);
    if (!image) throw new ProviderError('The image model finished without an image.', 502);
    return { b64: image.data, mime: image.mime_type ?? 'image/png' };
  }

  async function previewOpenAI(person, place, aspect, signal) {
    const cfg = painters.openai;
    const form = new FormData();
    form.append('model', cfg.model);
    form.append('prompt', PREVIEW_PROMPT);
    form.append('size', aspect === '9:16' ? '1024x1536' : '1536x1024');
    form.append('image[]', new Blob([Uint8Array.from(atob(person.b64), (c) => c.charCodeAt(0))], { type: person.mime }), 'artist.jpg');
    form.append('image[]', new Blob([Uint8Array.from(atob(place.b64), (c) => c.charCodeAt(0))], { type: place.mime }), 'location.png');
    const res = await doFetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form, signal });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `OpenAI answered ${res.status}`, res.status);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError('The image model finished without an image.', 502);
    return { b64, mime: 'image/png' };
  }

  async function switchPreview(input) {
    const person = dataPart(input.person);
    const place = dataPart(input.place);
    if (!person || !place) throw new ProviderError('A preview needs a frame of you and the background.', 400);
    const order = ['google', 'openai'].filter((name) => painters[name]);
    if (order.length === 0) throw new ProviderError('Previews are not set up on this server yet.', 501, 'NOT_CONFIGURED');
    let last;
    for (const name of order) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120_000);
      try {
        const { b64, mime } = await (name === 'google' ? previewGoogle : previewOpenAI)(person, place, input.aspect, controller.signal);
        return { dataUrl: `data:${mime};base64,${b64}` };
      } catch (err) {
        last = err;
        console.error(`preview: ${name} failed`, err instanceof Error ? err.message : err);
      } finally {
        clearTimeout(timer);
      }
    }
    throw last instanceof ProviderError ? last : new ProviderError('The preview could not be made.', 502);
  }

  /** The director's name and way of talking, for a brain that has to sound like the face on screen. */
  const personaFor = (input) => (avatar && typeof input.castId === 'string' ? avatar.persona(input.castId, input.own).catch(() => undefined) : Promise.resolve(undefined));

  async function capabilities() {
    let sw;
    if (beeble) {
      try {
        const c = await beeble.capabilities();
        sw = { provider: 'beeble', mode: c.mode, model: c.model, maxFrames: c.maxFrames, maxRefs: c.maxRefs, resolutions: c.resolutions, note: c.why };
      } catch (err) {
        sw = { provider: 'beeble', error: err instanceof Error ? err.message : String(err) };
      }
    }
    return {
      ok: true,
      switch: sw ?? null,
      // When the switch opens, for an app that has to say so.
      ...(switchOn ? {} : { switchSoon: switchWhen }),
      broll: broll.models(),
      sfx: broll.canSfx(),
      fill: broll.canFill(),
      preview: !!(painters.google || painters.openai),
      // eyes: it can look at the walkaround and the takes; face: it can talk face to face.
      director: claude ? { model: claude.model || DEFAULT_MODEL, smartModel: claude.smartModel || DEFAULT_SMART_MODEL, eyes: true, face: !!avatar } : null,
      references: !!((painters.openai || painters.google) && beeble),
      upscale: upscale.looks(),
      songRead: songRead.caps(),
      locked: !!env.SHOWTIME_APP_KEY,
    };
  }

  async function makeReference(input) {
    const b = needSwitch();
    const prompt = String(input.prompt ?? '').trim().slice(0, 4000);
    if (!prompt) throw new ProviderError('A reference needs a prompt.', 400);
    const { b64, mime } = await paint(`A cinematic still for a music video, no people in frame. ${prompt}`, input.aspect, input.retry === true, Number(input.option) || undefined);
    const ext = /jpe?g/.test(mime) ? 'jpg' : /webp/.test(mime) ? 'webp' : 'png';
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const slot = await b.createUpload(`reference.${ext}`);
    const put = await doFetch(slot.uploadUrl, { method: 'PUT', headers: { 'content-type': mime }, body: bytes });
    if (!put.ok) throw new ProviderError(`The reference could not be stored (${put.status}).`, 502);
    return { uri: slot.uri, dataUrl: `data:${mime};base64,${b64}` };
  }

  return async function handle(request) {
    const url = new URL(request.url);
    const raw = url.searchParams.get('__path') ?? url.pathname;
    const path = ('/' + raw).replace(/\/+/g, '/').replace(/^\/api(?=\/|$)/, '').replace(/\/$/, '') || '/';
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
    if (path === '/v1/health' || path === '/') return json(request, { ok: true, service: 'showtime-studio' });

    try {
      // ---------- Public: sign-in and Stripe's webhook ----------
      if (PUBLIC.has(path)) {
        if (method === 'GET' && path === '/v1/account/options')
          return json(request, { accounts: !!accounts, signIn: accounts?.signInOptions() ?? { email: false }, payments: !!billing, switch: switchOn ? { on: true } : { on: false, when: switchWhen } });
        // The lineup is the front door: anyone can see who they'd be working with. Talking needs an account.
        if (method === 'GET' && path === '/v1/director/cast') {
          const cast = avatar ? await avatar.cast().catch((err) => (console.error('studio: cast', err instanceof Error ? err.message : err), [])) : [];
          return json(request, { cast });
        }
        // So can building one of your own.
        if (method === 'GET' && path === '/v1/director/options') return json(request, avatar ? await avatar.options() : { faces: [], voices: [], styles: [] });
        const acc = need(accounts, 'Accounts');
        if (method === 'POST' && path === '/v1/auth/email') return json(request, await acc.startEmail(await body(request), appUrl(request, url)));
        if (method === 'POST' && path === '/v1/auth/verify') return json(request, await acc.verifyEmail(await body(request)));
        if (method === 'POST' && path === '/v1/auth/google') return json(request, await acc.google(await body(request)));
        if (method === 'POST' && path === '/v1/stripe/webhook') return json(request, await need(billing, 'Payments').webhook(await request.text(), Object.fromEntries(request.headers)));
        return json(request, { error: { message: 'No such route.', code: 'NOT_FOUND' } }, 404);
      }

      // ---------- Who's asking: the owner's access code, or a signed-in artist ----------
      const given = request.headers.get('x-showtime-key') ?? url.searchParams.get('key');
      const coded = !!env.SHOWTIME_APP_KEY && given === env.SHOWTIME_APP_KEY;
      const session = bearer(request);
      const account = !coded && accounts && session ? await accounts.sessionUser(session) : undefined;
      // The owner signs in like anyone else; their email makes them the owner.
      const owner = !!account && accounts.isOwner(account);
      const admin = coded || owner;
      // Who pays. The owner never does, signed in or with the code.
      const user = owner ? undefined : account;
      if (given && env.SHOWTIME_APP_KEY && !admin && !user) return json(request, { error: { message: 'That access code is not right.', code: 'BAD_ACCESS_CODE' } }, 401);
      const open = !env.SHOWTIME_APP_KEY && !accounts;
      if (!admin && !user && !open) {
        // Without accounts the access code is the only way in, as before.
        if (!accounts) return json(request, { error: { message: 'That access code is not right.', code: 'BAD_ACCESS_CODE' } }, 401);
        return json(request, { error: { message: session ? 'You’ve been signed out. Sign in again.' : 'Sign in to make videos.', code: 'SIGN_IN' } }, 401);
      }

      if (ACCOUNT.has(path)) {
        if (!account) throw new ProviderError('Sign in first.', 401, 'SIGN_IN');
        if (method === 'GET' && path === '/v1/me') return json(request, { user: await accounts.describe(account), payments: !!billing });
        if (method === 'GET' && path === '/v1/billing/session') return json(request, await need(billing, 'Payments').returned(account, url.searchParams.get('id')));
        if (method === 'POST' && path === '/v1/auth/signout') return json(request, await accounts.signOut(session));
        if (method === 'POST' && path === '/v1/billing/checkout') return json(request, await need(billing, 'Payments').checkout(account, await body(request), appUrl(request, url)));
        if (method === 'POST' && path === '/v1/billing/portal') return json(request, await need(billing, 'Payments').portal(account, appUrl(request, url)));
      }

      // An artist pays for a video the first time it spends real money, and only once the request
      // has been checked: each paid route calls pay() after validating its input, right before the
      // provider. Checking on a job that already started costs nothing. The light steps need a paid
      // account. The owner's access code is never charged.
      const projectId = request.headers.get('x-showtime-project');
      const realVideo = request.headers.get('x-showtime-real') === '1';
      let charge;
      const pay = async () => {
        if (!user) return undefined;
        charge ??= await accounts.chargeVideo(user.id, projectId, realVideo);
        if (charge.kind === 'real' && SWITCH_ONLY.some((re) => re.test(path)))
          throw new ProviderError('This video is shot where you are, so it has no switch.', 409, 'REAL_VIDEO');
        return charge;
      };
      /**
       * A paid job: money set aside first, then the video charged, then the work, once per `jobId`. The
       * app names its jobs, so a retry or a lost answer gets the job that's already running. `hold` says what
       * to set aside when it isn't the usual (the video's share, the artist's day and the studio's).
       */
      const work = (kind, input, usd, start, hold = () => accounts.hold(user, projectId, usd)) => {
        const run = async () => (await pay(), start());
        if (!accounts) return run();
        const id = String(input.jobId ?? '').replace(/[^\w:.-]/g, '').slice(0, 120) || crypto.randomUUID();
        return accounts.once(`${kind}:${user?.id ?? 'owner'}:${projectId ?? ''}:${id}`, user, async () => (user ? hold() : []), run);
      };
      /** The light steps count toward the artist's day and the studio's, not toward a video. */
      const light = (step) => (user ? accounts.hold(user, undefined, LIGHT_USD[step]) : undefined);
      /** It came back with nothing: what was set aside for it is free again. */
      const settled = async (status, id) => {
        if (status?.status === 'failed' && user && accounts) await accounts.jobFailed(id, user.id).catch(() => undefined);
        return status;
      };
      /** Cost log: what each paid call used, once per ref. Never blocks the work if the log fails. */
      const meter = (entry) => (accounts ? accounts.meter({ userId: user?.id, project: projectId ?? undefined, ...entry }).catch(() => false) : Promise.resolve(false));
      if (method === 'GET' && path === '/v1/checkup') {
        // Real company names and what's unpaid: the owner's eyes only.
        if (!admin && !open) throw new ProviderError('That page is for the owner.', 403, 'OWNER_ONLY');
        return json(request, {
          services: await checkup({ env, fetch: doFetch, face: avatar ? () => avatar.tryout() : undefined, sql: db, switchOn: switchAsked, switchWhen, apiVersion: API_VERSION, models: { claude: claude?.voiceModel || claude?.model || DEFAULT_MODEL, openaiImage: painters.openai?.model, googleImage: painters.google?.model } }),
        });
      }
      if (user && path !== '/v1/capabilities' && !HEAVY.some((re) => re.test(path)) && !QUOTE.has(path) && !(await accounts.canUseStudio(user, projectId))) {
        throw new ProviderError('Get credits to use the live studio.', 402, 'NO_CREDITS');
      }

      // ---------- Prices: one quote, from the ledger, and the charge for a video made on the device ----------
      if (method === 'POST' && path === '/v1/quote') {
        if (!user) return json(request, { owner: true, due: 0 });
        const input = await body(request);
        return json(request, await accounts.quote(user, projectId, { real: input.real === true, seconds: input.seconds, adding: input.adding, factor: input.factor, look: input.look }));
      }
      if (method === 'POST' && path === '/v1/videos/charge') {
        // A video with no paid step yet (shot where you are, all on the device) is charged as it
        // exports: the free first one is used up here, once, or half a credit.
        if (!user) return json(request, { owner: true });
        const out = await pay();
        return json(request, { ...out, credits: (await accounts.userBy('id', user.id))?.credits ?? undefined });
      }

      if (method === 'GET' && path === '/v1/capabilities') return json(request, { ...(await capabilities()), account: account ? await accounts.describe(account) : undefined, admin });

      if (method === 'POST' && path === '/v1/uploads') {
        const { filename } = await body(request);
        if (typeof filename !== 'string' || !/\.(mp4|mov|png|jpe?g|webp)$/i.test(filename)) throw new ProviderError('Send a filename ending in .mp4, .mov, .png, .jpg or .webp.', 400);
        const b = needSwitch();
        await pay();
        return json(request, await b.createUpload(filename.slice(-120)));
      }

      if (method === 'PUT' && path === '/v1/uploads/proxy') {
        const target = url.searchParams.get('url') ?? '';
        if (!allowedHost(target)) throw new ProviderError('That upload address is not one this server sends files to.', 400);
        await pay();
        const put = await doFetch(target, { method: 'PUT', headers: { 'content-type': request.headers.get('content-type') ?? 'application/octet-stream' }, body: await request.arrayBuffer() });
        if (!put.ok) throw new ProviderError(`The upload was refused (${put.status}).`, 502);
        return json(request, { ok: true });
      }

      if (method === 'POST' && path === '/v1/switch') {
        const input = await body(request);
        if (typeof input.sourceUri !== 'string') throw new ProviderError('A switch needs sourceUri.', 400);
        const b = needSwitch();
        // Native 1080p switching is Premium's: it costs three times 720p at the provider.
        const asked = [720, 1080, 2160].includes(input.resolution) ? input.resolution : 720;
        const resolution = user && user.plan !== 'Premium' ? Math.min(asked, 720) : asked;
        const idempotencyKey = String(input.idempotencyKey ?? crypto.randomUUID()).slice(0, 200);
        // Seconds of the video this shot covers: they count toward the video's switched minutes,
        // once per shot (a redo of the same shot counts nothing more).
        const seconds = Math.max(0, Math.min(60, Number(input.seconds) || 0));
        const frames = Math.round(Math.max(seconds, 1) * 30);
        const usd = Math.ceil(frames / 30) * (resolution >= 1080 ? 0.3 : 0.1);
        await pay();
        const took = user ? await accounts.chargeSwitch(user.id, projectId, seconds, input.meterKey ?? idempotencyKey, usd) : undefined;
        if (!user) await meter({ ref: `switchsec:owner:${projectId}:${input.meterKey ?? idempotencyKey}`, provider: 'switch', units: seconds, usd });
        // New footage is paid for with credits. A redo is free to the artist and not to us, so it counts toward the day.
        const set = user && !took?.counted ? await accounts.hold(user, undefined, usd) : [];
        try {
          const started = await b.startSwitch({
            sourceUri: input.sourceUri,
            prompt: typeof input.prompt === 'string' ? input.prompt : undefined,
            referenceUris: Array.isArray(input.referenceUris) ? input.referenceUris.filter((x) => typeof x === 'string') : [],
            alphaMode: ['auto', 'fill', 'select', 'custom'].includes(input.alphaMode) ? input.alphaMode : 'auto',
            alphaUri: typeof input.alphaUri === 'string' ? input.alphaUri : undefined,
            resolution,
            seed: Number.isInteger(input.seed) ? input.seed : undefined,
            idempotencyKey,
          });
          return json(request, started);
        } catch (err) {
          if (set.length) await accounts.giveBack(set);
          throw err;
        }
      }

      const sw = path.match(/^\/v1\/switch\/([^/]+)$/);
      if (method === 'GET' && sw) return json(request, await needSwitch().switchStatus(decodeURIComponent(sw[1])));

      if (method === 'POST' && path === '/v1/broll') {
        const input = await body(request);
        if (!String(input.prompt ?? '').trim()) throw new ProviderError('B-roll needs a description of the shot.', 400);
        const durationSec = Math.max(1, Math.min(30, Number(input.durationSec) || 5));
        if (broll.models().length === 0) throw new ProviderError('No b-roll provider is set up on this server.', 501, 'NO_BROLL');
        const started = await work('broll', input, durationSec * 0.08, () => broll.start({ model: ['muse', 'magi', 'omni', 'h3'].includes(input.model) ? input.model : 'muse', prompt: input.prompt, durationSec, aspect: input.aspect }));
        await meter({ ref: `broll:${started.id}`, provider: started.model ?? 'broll', units: durationSec, usd: durationSec * 0.08 });
        return json(request, started);
      }

      if (method === 'POST' && path === '/v1/fill') {
        const input = await body(request);
        if (typeof input.videoUrl !== 'string' || typeof input.mask !== 'string' || !String(input.prompt ?? '').trim()) throw new ProviderError('Mark the part to change and say what goes there.', 400);
        if (!broll.canFill()) throw new ProviderError('Changing part of the video is not set up on this server.', 501, 'NO_FILL');
        const seconds = Math.max(1, Math.min(30, Number(input.seconds) || 5));
        const started = await work('fill', input, seconds * 0.08, () => broll.fill({ videoUrl: input.videoUrl, mask: input.mask, prompt: input.prompt }));
        await meter({ ref: `fill:${started.id}`, provider: 'fill', units: seconds, usd: seconds * 0.08 });
        return json(request, started);
      }
      const fl = path.match(/^\/v1\/fill\/([^/]+)$/);
      if (method === 'GET' && fl) return json(request, await settled(await broll.fillStatus(decodeURIComponent(fl[1])), decodeURIComponent(fl[1])));

      if (method === 'POST' && path === '/v1/sfx') {
        const input = await body(request);
        if (typeof input.videoUrl !== 'string') throw new ProviderError('Sound effects need the clip.', 400);
        const durationSec = Math.max(1, Math.min(30, Number(input.durationSec) || 5));
        if (!broll.canSfx()) throw new ProviderError('Sound effects are not set up on this server.', 501, 'NO_SFX');
        const started = await work('sfx', input, durationSec * 0.015, () => broll.sfx({ videoUrl: input.videoUrl, prompt: input.prompt, durationSec }));
        await meter({ ref: `sfx:${started.id}`, provider: 'sfx', units: durationSec, usd: durationSec * 0.015 });
        return json(request, started);
      }
      const sx = path.match(/^\/v1\/sfx\/([^/]+)$/);
      if (method === 'GET' && sx) return json(request, await settled(await broll.sfxStatus(decodeURIComponent(sx[1])), decodeURIComponent(sx[1])));

      const br = path.match(/^\/v1\/broll\/([^/]+)$/);
      if (method === 'GET' && br) return json(request, await settled(await broll.status(decodeURIComponent(br[1])), decodeURIComponent(br[1])));

      if (method === 'POST' && path === '/v1/references') {
        const input = await body(request);
        if (!String(input.prompt ?? '').trim()) throw new ProviderError('A reference needs a prompt.', 400);
        needSwitch();
        if (!painters.openai && !painters.google) throw new ProviderError('Backgrounds are not set up on this server yet.', 501, 'NOT_CONFIGURED');
        const made = await work('image', input, 0.06, () => makeReference(input));
        await meter({ ref: `image:${crypto.randomUUID()}`, provider: 'image', units: 1, usd: 0.06 });
        return json(request, made);
      }
      if (method === 'POST' && path === '/v1/preview') {
        const input = await body(request);
        if (typeof input.person !== 'string' || typeof input.place !== 'string') throw new ProviderError('A preview needs a frame of you and the background.', 400);
        if (!painters.openai && !painters.google) throw new ProviderError('Previews are not set up on this server yet.', 501, 'NOT_CONFIGURED');
        const made = await work('preview', input, 0.06, () => switchPreview(input));
        await meter({ ref: `preview:${crypto.randomUUID()}`, provider: 'image', units: 1, usd: 0.06 });
        return json(request, made);
      }

      if (method === 'POST' && path === '/v1/upscale/upload') {
        const input = await body(request);
        if (!upscale.looks().length) throw new ProviderError('1440p and 4K are not set up on this server.', 501, 'NOT_CONFIGURED');
        await pay();
        return json(request, await upscale.upload(input));
      }
      if (method === 'POST' && path === '/v1/song/upload') return json(request, await upscale.uploadAudio(await body(request)));
      if (method === 'POST' && path === '/v1/song/read') {
        await light('read');
        return json(request, await songRead.read(await body(request)));
      }
      if (method === 'POST' && path === '/v1/upscale') {
        const input = await body(request);
        if (!(Number(input.factor) >= 1 && Number(input.factor) <= 4)) throw new ProviderError('The upscale factor must be between 1 and 4.', 400);
        if (!upscale.looks().length) throw new ProviderError('1440p and 4K are not set up on this server.', 501, 'NOT_CONFIGURED');
        const usd = Math.max(10, Math.min(600, Number(input.seconds) || 60)) * (input.look === 'detail' ? 0.26 : 0.08);
        const run = async () => {
          // The size and detail credits are taken together, and handed back if the upscale fails.
          const held = user ? await accounts.chargeUpscale(user, projectId, input) : { refs: [] };
          try {
            const job = await upscale.start(input);
            if (user && held.refs.length) await meter({ ref: `hold:${job.id}`, provider: 'upscale-hold', meta: JSON.stringify(held.refs) });
            return job;
          } catch (err) {
            if (user && held.refs.length) await accounts.release(user.id, held.refs, 'upscale failed');
            throw err;
          }
        };
        // Paid for with credits, it goes. A size that comes with the plan, or one it's been to before, is free to
        // them and not to us, so it counts toward the day (never toward the video's own share).
        const started = await work('upscale', input, usd, run, async () => ((await accounts.takesCredits(user, projectId, input)) ? [] : accounts.hold(user, undefined, usd)));
        return json(request, started);
      }
      const up = path.match(/^\/v1\/upscale\/([^/]+)$/);
      if (method === 'GET' && up) {
        const status = await upscale.status(decodeURIComponent(up[1]));
        // Failed for good: whatever it took comes back, once.
        if (status?.status === 'failed' && user && accounts) {
          const rows = await accounts.holdFor(`hold:${status.id ?? decodeURIComponent(up[1])}`, user.id);
          if (rows?.length) await accounts.release(user.id, rows, 'upscale failed');
        }
        return json(request, await settled(status, decodeURIComponent(up[1])));
      }

      if (method === 'POST' && path === '/v1/director') {
        const input = await body(request);
        await light(input.task === 'plan' || input.task === 'edit' ? 'plan' : 'chat');
        const answer = await direct(need(claude, 'The director'), {
          project: input.project ?? {},
          history: Array.isArray(input.history) ? input.history : [],
          text: input.text,
          task: ['edit', 'plan'].includes(input.task) ? input.task : 'chat',
          voice: input.voice === true,
          tone: input.tone === 'unfiltered' ? 'unfiltered' : undefined,
          persona: await personaFor(input),
        });
        // Cost goes in the server's own log, never to the app.
        return json(request, { reply: plainWords(answer.reply), commands: answer.commands, model: answer.model, ...(answer.degraded ? { degraded: true } : {}) });
      }

      if (method === 'POST' && path === '/v1/director/scout') {
        const input = await body(request);
        await light('scout');
        const out = await scout(need(claude, 'The director'), { project: input.project ?? {}, images: input.images, said: input.said });
        return json(request, { spots: out.spots, pitch: plainWords(out.pitch) });
      }

      if (method === 'POST' && path === '/v1/director/review') {
        const input = await body(request);
        await light('review');
        const out = await review(need(claude, 'The director'), { project: input.project ?? {}, take: input.take, images: input.images, persona: await personaFor(input) });
        // No clear verdict comes back as null: the take stays unreviewed rather than a silent keep.
        return json(request, { verdict: out.verdict, note: plainWords(out.note), ...(out.frame ? { frame: out.frame } : {}) });
      }

      if (method === 'POST' && path === '/v1/director/live') {
        const input = await body(request);
        // Checked while the line is being thought up, so it never slows the talk down.
        const counted = Promise.resolve(light('live'));
        counted.catch(() => undefined);
        const turn = talk(
          need(claude, 'The director'),
          {
            // A call can come before the first video: then there's nothing to change yet.
            project: input.project && typeof input.project === 'object' ? input.project : undefined,
            history: Array.isArray(input.history) ? input.history : [],
            text: input.text,
            kind: ['open', 'again', 'resume', 'look', 'nudge', 'event', 'board', 'bye'].includes(input.kind) ? input.kind : 'chat',
            tone: input.tone === 'unfiltered' ? 'unfiltered' : undefined,
            persona: await personaFor(input),
            cues: input.cues === true,
            image: input.image,
          },
          // Hang up or cut the director off and the thinking stops too.
          { signal: request.signal, clean: plainWords },
        );
        // The first line decides if this is an answer or an error; after that it streams.
        const [first] = await Promise.all([turn.next(), counted]).catch((err) => {
          void turn.return?.(undefined);
          throw err;
        });
        const encoder = new TextEncoder();
        const line = (x) => encoder.encode(`${JSON.stringify(x)}\n`);
        const stream = new ReadableStream({
          async start(controller) {
            try {
              if (!first.done) controller.enqueue(line(first.value));
              for await (const piece of turn) controller.enqueue(line(piece));
              controller.enqueue(line({ end: true }));
            } catch (err) {
              console.error('studio: live', err instanceof Error ? err.message : err);
              controller.enqueue(line({ error: true }));
            }
            controller.close();
          },
          cancel: () => void turn.return?.(undefined),
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no', ...cors(request) } });
      }

      if (method === 'POST' && path === '/v1/director/call') {
        const input = await body(request);
        const face = need(avatar, "The director's face");
        // Face time is billed by the minute, so each artist gets a share a day. The owner has no limit.
        // By the service's clock, not the browser's: what the last calls really ran.
        if (user) await accounts.settleFaces(user, (id) => face.ran(id));
        const [left, longest = MAX_CALL_MINUTES] = await Promise.all([user ? accounts.faceMinutesLeft(user) : MAX_CALL_MINUTES, face.callMinutes()]);
        if (left < 1) throw new ProviderError("That's all your face time for today. Your director's still in the chat, and back on camera tomorrow.", 429, 'FACE_LIMIT');
        const minutes = Math.min(MAX_CALL_MINUTES, longest, left);
        const callId = crypto.randomUUID();
        const usd = minutes * FACE_USD;
        const set = user ? await accounts.hold(user, undefined, usd) : [];
        let call;
        try {
          call = await face.session({ castId: typeof input.castId === 'string' ? input.castId : undefined, own: input.own, tall: input.tall === true, minutes, callId });
        } catch (err) {
          if (set.length) await accounts.giveBack(set);
          throw err;
        }
        // Counted in full now, and brought down to what it really was when the app says the call ended.
        if (accounts) await meter({ ref: `face:${callId}`, provider: 'face', units: minutes, usd });
        // `more`: this call has an end, but the day's share doesn't run out with it, so they can call right back.
        return json(request, { ...call, callId, more: !user || left - minutes >= 1 });
      }
      if (method === 'POST' && path === '/v1/director/call/end') {
        const input = await body(request);
        if (accounts) await accounts.endFace(`face:${String(input.callId ?? '').slice(0, 60)}`, user?.id, Number(input.seconds) || 0);
        return json(request, { ok: true });
      }

      if (method === 'GET' && path === '/v1/fetch') {
        const target = url.searchParams.get('url') ?? '';
        if (!allowedHost(target)) throw new ProviderError('That address is not a render this server hands out.', 400);
        const upstream = await doFetch(target);
        if (!upstream.ok) throw new ProviderError(`The render could not be fetched (${upstream.status}).`, 502);
        return new Response(upstream.body, {
          status: 200,
          headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream', 'cache-control': 'private, max-age=3600', ...cors(request) },
        });
      }

      return json(request, { error: { message: 'No such route.', code: 'NOT_FOUND' } }, 404);
    } catch (err) {
      return fail(request, err);
    }
  };
}

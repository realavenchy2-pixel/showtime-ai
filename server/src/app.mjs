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
//   POST /v1/anime/board            anime snippets: the storyboard for one part of a song, or one shot of it again
//   POST /v1/anime/draw             draw the hero, or one shot's first frame with that hero in it
//   POST /v1/anime/move             bring one frame to life; GET /v1/broll/:id says where it stands
//   POST /v1/references             paint a background for a scene (default image model; a redo goes to the backup)
//   POST /v1/director               the director's answer plus commands (Claude); `voice: true` when it's spoken
//   POST /v1/director/scout         the walkaround: Claude looks at frames of the artist's spots and pitches how to use them
//   POST /v1/director/review        a take just landed: Claude looks at frames of it, keep it or run it back
//   POST /v1/director/watch         a video the artist shows them (a YouTube link, a clip, or stills of one): what works in it, and what to take
//   POST /v1/director/watch/upload  a signed slot in fal storage for that clip, which is gone within the hour
//   POST /v1/director/live          one turn of a call, streamed line by line so the director talks right away
//   GET  /v1/director/cast          the directors an artist can pick (name, face, what they're like)   (public)
//   GET  /v1/director/options       the faces, voices and attitudes to build their own from             (public)
//   POST /v1/director/call          a one-time token to talk to one of them face to face (live avatar)
//   POST /v1/director/voice         the voice that listens and talks at once, on a call that's open: an offer in, an answer out
//   POST /v1/director/face          the face again, in the middle of one of those
//   POST /v1/director/call/end      the call is over: how long it really ran
//   POST /v1/look                   the owner only: the room with the band in it, or one frame of a take finished in it, for switching it by hand
//   GET  /v1/checkup                the owner only: does every service work, and is it paid for
//   POST /v1/upscale/upload         a signed slot in fal storage for a rendered video (1440p and 4K)
//   POST /v1/upscale                start a Topaz upscale               GET /v1/upscale/:id  where it stands
//   DELETE /v1/upscale/:id          stop it (one that hadn't started gives its price back)
//   GET  /v1/fetch?url=             a finished render, passed through so the browser can read it
//   POST /v1/song/upload            a signed slot in fal storage for the artist's song
//   POST /v1/song/read              the director's read of the song: genre, mood, energy, and songs it sounds like with their videos
//   POST /v1/song/split            a stretch of the song taken apart: drums, bass, voice, the rest; GET /v1/song/split/:id says where it stands
//   POST /v1/song/words             the words of one part of it, fifteen or thirty seconds of WAV: for the screen     (public, so many a day)
//                                   ?again=1 when they didn't come out last time: the other listeners go first
//
// Accounts and payments (when DATABASE_URL is set; see accounts.mjs and stripe.mjs):
//   GET  /v1/account/options        how artists can sign in, and whether they can pay for real   (public)
//   POST /v1/auth/email             email a one-time sign-in link                                (public)
//   POST /v1/auth/verify            trade the link's token for a session                         (public)
//   POST /v1/auth/google            trade a Google ID token for a session                        (public)
//   POST /v1/auth/google/return     Google brings a phone back here in the same tab, on to the app  (public)
//   POST /v1/stripe/webhook         Stripe's events: the only way a balance goes up               (public, signed)
//   GET  /v1/me                     the signed-in artist: email, balance, whether the free video is still there, what the director remembers
//   PUT  /v1/me/memory              what the director remembers about them, all of it at once: an empty one forgets everything
//   POST /v1/auth/signout           end this session
//   POST /v1/billing/checkout       a Stripe Checkout page to add to their balance
//   GET  /v1/billing/session        back from it: did that payment go through
//   POST /v1/quote                  what a video costs right now, from the ledger
//   POST /v1/videos/charge          charge a video made all on the device, as it exports
//
// The switch opens when SWITCH is "on" (and its key is set). Until then nothing can be charged for it and
// the app says when it opens (SWITCH_WHEN, "early January"). Everything else runs live without it.
//
// Who may call the rest (all of it signed in with `authorization: Bearer <session>` unless said):
//   - testers and the owner with the access code (header `x-showtime-key`, SHOWTIME_APP_KEY)
//   - the owner signed in with an email in OWNER_EMAILS: full access, never charged
//   - an artist. The heavy steps (uploads, switch, b-roll, backgrounds, upscale) charge the video named in
//     `x-showtime-project` the first time, for what `x-showtime-kind` says it is: a `hook`, a whole `video` shot
//     where they are, an `anime` snippet, or `switched` into new places (prices.mjs). Only the last one can use
//     the switch. The light steps (song read, director, takes, calls) come out of the time their account has.
// With no access code and no database the server is open, for local development.

import { createHash } from 'node:crypto';

import { neon } from '@neondatabase/serverless';

import { createAccounts, GOOGLE_RETURN, MAX_FINISHED_SECONDS, publicUser } from './accounts.mjs';
import { FAL_PAINTERS, falPicture } from './falpaint.mjs';
import { animeBoard, DRAW_USD, drawUsd, framePrompt, heroPrompt, MOVE_USD, moverFor, movePrompt, moveUsd, picture } from './anime.mjs';
import { createAvatar } from './avatar.mjs';
import { createBeeble, ProviderError } from './beeble.mjs';
import { createStripe } from './stripe.mjs';
import { createBroll } from './broll.mjs';
import { checkup } from './checkup.mjs';
import { API_VERSION, DEFAULT_MODEL, DEFAULT_SMART_MODEL, direct, review, scout, talk, usageUsd, watchClip, liveAsks, liveBrief } from './claude.mjs';
import { createLiveVoice, LIVE_MINUTES, LIVE_USD, liveVoiceFor } from './liveVoice.mjs';
import { handsPrompt, lookPrompt, roomPrompt } from './look.mjs';
import { createPurse } from './purse.mjs';
import { createSongRead, MAX_PART, MAX_PART_SEC, MAX_SONG, UPLOAD_HOSTS, wavSeconds } from './songread.mjs';
import { createUpscale } from './upscale.mjs';
import { aboutLink, CANT_OPEN, cleanWatch, watchBrief, watchLink } from './watch.mjs';

/** Something the app put in storage itself, and nothing else on the internet. */
const inStorage = (url) => {
  try {
    return UPLOAD_HOSTS.test(new URL(String(url)).hostname);
  } catch {
    return false;
  }
};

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

/** Routes anyone may call: health, sign-in, Stripe's webhook, and the words of a hook, which come before signing in does. */
const PUBLIC = new Set(['/', '/v1/health', '/v1/account/options', '/v1/auth/email', '/v1/auth/verify', '/v1/auth/google', GOOGLE_RETURN, '/v1/stripe/webhook', '/v1/director/cast', '/v1/director/options', '/v1/song/words']);
/** Routes that only make sense for a signed-in artist. */
const ACCOUNT = new Set(['/v1/me', '/v1/me/memory', '/v1/auth/signout', '/v1/billing/checkout', '/v1/billing/session']);
/** Steps that spend real money on a video: the first one charges it. */
const HEAVY = [/^\/v1\/uploads(\/proxy)?$/, /^\/v1\/switch(\/[^/]+)?$/, /^\/v1\/broll(\/[^/]+)?$/, /^\/v1\/sfx(\/[^/]+)?$/, /^\/v1\/fill(\/[^/]+)?$/, /^\/v1\/references$/, /^\/v1\/preview$/, /^\/v1\/upscale(\/upload|\/[^/]+)?$/, /^\/v1\/anime\/(draw|move)$/];
/** What a video can be charged as (prices.mjs). */
const KINDS = ['hook', 'video', 'anime', 'anime30', 'switched'];

/** Of the paid steps, the ones a video shot where the artist is never uses. */
const SWITCH_ONLY = [/^\/v1\/uploads(\/proxy)?$/, /^\/v1\/switch(\/[^/]+)?$/, /^\/v1\/references$/, /^\/v1\/preview$/];
/** The longest one call runs. The face service's own plan can make it shorter. */
const MAX_CALL_MINUTES = 10;
/** What the light AI steps are set aside for before they run. What they really took replaces it right after. */
const LIGHT_USD = { live: 0.012, chat: 0.02, plan: 0.12, scout: 0.06, review: 0.05, read: 0.1, board: 0.12, watch: 0.08, words: 0.07 };
/** What a minute face to face costs us, their voice and face together. */
const FACE_USD = 0.14;
/** What a second of 1440p or 4K costs us, and with max detail (fal's price above 1080p, 2026-12-25). */
const UPSCALE_USD = { clean: 0.08, detail: 0.26 };
/** A second of a close-up that plays along with the song, at 720p. */
const PLAYED_USD = 0.1;
/** A second of a song, taken apart. */
const SPLIT_USD = 0.0007;
/** The longest stretch of one that gets taken apart at once: a whole song, and then some. */
const MAX_SPLIT_SEC = 600;
/** What passing a finished file through this server costs us, a byte. */
const PASS_USD = 0.15 / 1e9;
/** Errors that really are about who's asking, so they keep their 401. */
const AUTH_CODES = new Set(['BAD_ACCESS_CODE', 'SIGN_IN', 'LINK_EXPIRED', 'GOOGLE_FAILED']);

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ fetch?: typeof fetch, sql?: (text: string, params?: unknown[]) => Promise<any[]>, askMs?: number }} [deps]
 *   `askMs`: how long to wait between asking how a picture is coming along.
 * @returns {(request: Request) => Promise<Response>}
 */
export function createApp(env, deps = {}) {
  // Everything goes out through here, so it's noticed when the account the video work runs on is empty.
  const purse = createPurse({ fetch: (url, init) => (deps.fetch ?? globalThis.fetch)(url, init), brain: env.ANTHROPIC_API_KEY ? createHash('sha256').update(env.ANTHROPIC_API_KEY).digest('hex').slice(0, 8) : '', flags: { get: (name) => accounts?.flags.get(name) ?? Promise.resolve(name === 'fal-dry' ? purse.dry() : purse.blank()), set: async (name, on) => accounts?.flags.set(name, on) } });
  const doFetch = purse.fetch;
  // Off until the provider's API is ready, so nobody is ever charged for a switch that can't run.
  const switchAsked = (env.SWITCH ?? '').trim().toLowerCase() === 'on';
  const switchOn = switchAsked && !!env.BEEBLE_API_KEY;
  const switchWhen = env.SWITCH_WHEN?.trim() || 'early January';
  const beeble = switchOn ? createBeeble({ apiKey: env.BEEBLE_API_KEY, fetch: doFetch, prefer: env.SWITCHX_VERSION || undefined }) : undefined;
  const higgsfieldKey = env.HIGGSFIELD_API_KEY || (env.HF_API_KEY_ID && env.HF_API_KEY_SECRET ? `${env.HF_API_KEY_ID}:${env.HF_API_KEY_SECRET}` : undefined);
  const broll = createBroll({ falKey: env.FAL_KEY, geminiKey: env.GEMINI_API_KEY, higgsfieldKey, magiModel: env.HIGGSFIELD_MAGI_MODEL, falH3Model: env.FAL_H3_MODEL, falOmniModel: env.FAL_OMNI_MODEL, falMuseModel: env.FAL_MUSE_MODEL, falWanModel: env.FAL_WAN_MODEL, falSfxModel: env.FAL_SFX_MODEL, falFillModel: env.FAL_FILL_MODEL, falSplitModel: env.FAL_SPLIT_MODEL, falAnimeModel: env.FAL_ANIME_MODEL, falAnimeBackupModel: env.FAL_ANIME_BACKUP_MODEL, dry: purse.dry, fetch: doFetch });
  const upscale = createUpscale({ falKey: env.FAL_KEY, fetch: doFetch, restUrl: env.FAL_REST_URL, cleanModel: env.FAL_UPSCALE_MODEL, detailModel: env.FAL_UPSCALE_DETAIL_MODEL, dry: purse.dry });
  const songRead = createSongRead({ geminiKey: env.GEMINI_API_KEY, youtubeKey: env.YOUTUBE_API_KEY, falKey: env.FAL_KEY, dry: () => purse.dry(), openaiKey: env.OPENAI_API_KEY, wordsModel: env.FAL_WORDS_MODEL, claude: env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY, wordsModel: env.CLAUDE_WORDS_MODEL, fetch: doFetch } : undefined, model: env.GEMINI_READ_MODEL, backupModel: env.GEMINI_READ_BACKUP_MODEL, pollMs: Number(env.WATCH_POLL_MS) || undefined, watchHedgeMs: Number(env.WATCH_HEDGE_MS) || undefined, sounds: deps.sounds, fetch: doFetch });
  const claude = env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL, smartModel: env.CLAUDE_SMART_MODEL, voiceModel: env.CLAUDE_VOICE_MODEL, fetch: doFetch } : undefined;
  // The director's face and voice, live. Optional: without it the director talks in the chat.
  // The voice that listens and talks at once. Its key can be one of its own, so what it spends is easy to see.
  const liveKey = env.OPENAI_LIVE_KEY || env.OPENAI_API_KEY;
  /** Who has it: one director at a time, and the rest stay the way they are. */
  const liveCast = (env.LIVE_CAST || 'nova').split(',').map((x) => x.trim());
  const liveVoice = liveKey ? createLiveVoice({ apiKey: liveKey, base: env.OPENAI_API_URL, model: env.OPENAI_LIVE_MODEL, fetch: doFetch }) : undefined;
  const avatar = env.ANAM_API_KEY ? createAvatar({ apiKey: env.ANAM_API_KEY, cast: env.DIRECTOR_CAST, avatarModel: env.ANAM_AVATAR_MODEL, callMinutes: env.ANAM_CALL_MINUTES, base: env.ANAM_API_URL, fetch: doFetch }) : undefined;
  const origins = (env.ALLOWED_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean);

  const db = deps.sql ?? (env.DATABASE_URL ? ((client) => (text, params) => client.query(text, params))(neon(env.DATABASE_URL)) : undefined);
  const accounts = db ? createAccounts({ sql: db, env, fetch: doFetch }) : undefined;
  const billing = accounts && env.STRIPE_SECRET_KEY ? createStripe({ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET, testing: env.STRIPE_TEST === 'open', accounts, fetch: doFetch }) : undefined;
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
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, x-showtime-key, x-showtime-project, x-showtime-kind, x-showtime-song',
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

  /**
   * Google brought them back in the same tab, with their ID token in a form. A phone's pop-up is another tab, and the
   * app is asleep behind it, so there's nobody to hand it to there. On to the app with a token that works once. The
   * form carries a word Google's button also left in a cookie here: where the browser sends it, the two have to match,
   * and the app checks that it's the one that sent them (`cameFromGoogle`).
   */
  async function googleReturn(request, acc) {
    const go = (location) => new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
    try {
      const form = new URLSearchParams(await request.text());
      const left = /(?:^|;\s*)g_csrf_token=([^;]*)/.exec(request.headers.get('cookie') ?? '')?.[1];
      if (left !== undefined && left !== form.get('g_csrf_token')) throw new ProviderError('That sign-in didn’t start here.', 401, 'GOOGLE_FAILED');
      return go(`/signin?by=google&token=${encodeURIComponent(await acc.googleLink({ credential: form.get('credential') }))}`);
    } catch (err) {
      console.error('studio: back from Google', err instanceof Error ? err.message : err);
      return go('/signin?by=google&problem=1');
    }
  }

  /** A header only holds plain letters, so a title comes in one encoded. */
  function spoken(header) {
    try {
      return header ? decodeURIComponent(header).slice(0, 200) : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * What's said in one part of a song, for the screen. It's the only thing here that costs anything before somebody
   * signs in, because their first video has their words on it before it asks who they are. So it only takes a short
   * piece of sound, and there are only so many a day.
   */
  async function partWords(request) {
    const refuse = (status, message = 'Send one part of a song, up to half a minute, as WAV.') => new ProviderError(message, status, 'BAD_PART');
    if (!songRead.hears()) throw new ProviderError('Hearing the words is not set up on this server yet.', 501, 'NOT_CONFIGURED');
    if (Number(request.headers.get('content-length')) > MAX_PART) throw refuse(413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_PART) throw refuse(413);
    const seconds = wavSeconds(bytes);
    if (!(seconds >= 1)) throw refuse(400);
    if (seconds > MAX_PART_SEC) throw refuse(413);
    const asked = new URL(request.url).searchParams;
    // The piece that goes on the screen, when there's some of the song around it. Left out, or wrong, it's all of it.
    const [from, to] = ['from', 'to'].map((k) => Number.parseFloat(asked.get(k) ?? ''));
    const over = from >= 0 && to > from + 0.5 && from < seconds ? { from, to: Math.min(to, seconds) } : undefined;
    const given = request.headers.get('x-showtime-key');
    const session = bearer(request);
    const account = accounts && session ? await accounts.sessionUser(session) : undefined;
    const free = !accounts || (!!env.SHOWTIME_APP_KEY && given === env.SHOWTIME_APP_KEY) || (!!account && accounts.isOwner(account));
    const address = request.headers.get('x-real-ip') ?? (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    const holds = free ? [] : account ? await accounts.hold(account, undefined, LIGHT_USD.words) : await accounts.holdGuest(address, LIGHT_USD.words);
    try {
      return await songRead.part(bytes, seconds, { again: asked.has('again'), why: asked.has('why'), over, title: spoken(request.headers.get('x-showtime-song')) });
    } catch (err) {
      if (holds.length) await accounts.giveBack(holds).catch(() => undefined);
      throw err;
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

  /**
   * Drawings made from other pictures (the hero in every shot, the artist in a finished frame) have settings of their
   * own. The first one is Avery's pick: checked on 2026-12-30, it's what kept one person the same from shot to shot and
   * followed the camera best, side by side with the one before it (dev.to/flixly, frameloop.ai), and it's 1st on
   * Artificial Analysis and 2nd on arena.ai, where only its medium setting is ranked. `usd` is what one costs us, about.
   */
  const drawers = {
    openai: env.OPENAI_API_KEY ? { model: env.OPENAI_DRAW_MODEL || 'gpt-image-2.6-sunburst', quality: env.OPENAI_DRAW_QUALITY || 'xhigh', tall: '1008x1792', wide: '1792x1008', usd: 0.12 } : undefined,
    google: env.GEMINI_API_KEY ? { model: env.GEMINI_DRAW_MODEL || 'gemini-nano-banana-3', size: '1K', usd: 0.04 } : undefined,
  };

  /** As JPEG: a big PNG in base64 can run past the 4.5 MB one answer may carry here. */
  const OPENAI_FILE = { output_format: 'jpeg', output_compression: 92 };

  async function paintOpenAI(prompt, aspect, signal, cfg = painters.openai) {
    const res = await doFetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, prompt, size: aspect === '9:16' ? (cfg.tall ?? '1024x1536') : (cfg.wide ?? '1536x1024'), quality: cfg.quality, n: 1, ...OPENAI_FILE }),
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `OpenAI answered ${res.status}`, res.status);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError('The image model finished without an image.', 502);
    return { b64, mime: 'image/jpeg' };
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

  /** A drawing made from other pictures: Google's model, told what each one is by its place in line. */
  async function drawGoogle(prompt, pictures, aspect, signal) {
    const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: drawers.google.model,
        input: [{ type: 'text', text: prompt }, ...pictures.map((x) => ({ type: 'image', data: x.b64, mime_type: x.mime }))],
        response_format: { type: 'image', aspect_ratio: aspect, image_size: drawers.google.size },
      }),
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `Gemini answered ${res.status}`, res.status);
    const image = (data?.steps ?? []).flatMap((st) => st.content ?? []).find((c) => c.type === 'image' && c.data);
    if (!image) throw new ProviderError('The image model finished without an image.', 502);
    return { b64: image.data, mime: image.mime_type ?? 'image/png' };
  }

  async function drawOpenAI(prompt, pictures, aspect, signal, fine = true) {
    const cfg = { ...drawers.openai, ...(fine ? {} : { quality: 'high' }) };
    if (!pictures.length) return paintOpenAI(prompt, aspect, signal, cfg);
    const form = new FormData();
    form.append('model', cfg.model);
    form.append('prompt', prompt);
    form.append('size', aspect === '9:16' ? cfg.tall : cfg.wide);
    form.append('quality', cfg.quality);
    for (const [k, v] of Object.entries(OPENAI_FILE)) form.append(k, String(v));
    pictures.forEach((x, i) => form.append('image[]', new Blob([Uint8Array.from(atob(x.b64), (c) => c.charCodeAt(0))], { type: x.mime }), `picture-${i + 1}.${/jpeg/.test(x.mime) ? 'jpg' : 'png'}`));
    const res = await doFetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form, signal });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `OpenAI answered ${res.status}`, res.status);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError('The image model finished without an image.', 502);
    return { b64, mime: 'image/jpeg' };
  }

  /** Painters whose own account said there's nothing to pay with, and when. They're asked on fal instead for a while. */
  const outOfMoney = new Map();
  const NO_MONEY = /quota|billing|insufficient|payment/i;
  const BROKE_MS = 10 * 60 * 1000;

  /** The ways to one painter, best first: their own account, then the same one on fal. */
  function waysTo(name) {
    const ways = [];
    if (drawers[name] && !(Date.now() - (outOfMoney.get(name) ?? -BROKE_MS) < BROKE_MS)) ways.push({ name, usd: drawers[name].usd, run: name === 'google' ? drawGoogle : drawOpenAI });
    if (broll.canAnimate()) ways.push({ name: `${name} on fal`, usd: FAL_PAINTERS[name].usd, run: (prompt, pictures, aspect, signal, fine) => falPicture({ key: env.FAL_KEY, fetch: doFetch, askMs: deps.askMs }, { painter: name, prompt, pictures, aspect, signal, fine }) });
    return ways;
  }

  /**
   * One drawing, and what it cost. The same painter goes first at all of them; the other covers, for one it turns down
   * too, and goes first on a redo. Meta's is behind them both. The whole of it has to fit in one request, so whoever
   * goes later has what's left. `fine`: the one the rest are drawn from.
   */
  async function draw(prompt, pictures, aspect, { redo = false, fine = true } = {}) {
    const order = [...(redo ? ['google', 'openai'] : ['openai', 'google']), 'muse'].flatMap(waysTo);
    const end = Date.now() + 280_000;
    let last;
    for (const way of order) {
      const most = Math.min(150_000, end - Date.now());
      if (most < 15_000) break;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), most);
      try {
        return { ...(await way.run(prompt, pictures, aspect, controller.signal, fine)), usd: way.usd * (fine || !way.name.startsWith('openai') ? 1 : 0.55) };
      } catch (err) {
        last = err;
        if (drawers[way.name] && err instanceof ProviderError && [400, 402, 403, 429].includes(err.status) && NO_MONEY.test(err.message)) outOfMoney.set(way.name, Date.now());
        console.error(`anime: ${way.name} would not draw it`, err instanceof Error ? err.message : err);
      } finally {
        clearTimeout(timer);
      }
    }
    throw last instanceof ProviderError ? last : new ProviderError('The drawing could not be made.', 502);
  }

  // Everybody it takes to draw and move one is on fal, so the director and fal are all it needs.
  const canDraw = () => !!claude && !purse.blank() && broll.canAnimate();
  // The director only brings it up where it's there to make.
  if (claude) Object.defineProperty(claude, 'noCamera', { get: canDraw, enumerable: true });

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
    for (const [k, v] of Object.entries(OPENAI_FILE)) form.append(k, String(v));
    form.append('image[]', new Blob([Uint8Array.from(atob(person.b64), (c) => c.charCodeAt(0))], { type: person.mime }), 'artist.jpg');
    form.append('image[]', new Blob([Uint8Array.from(atob(place.b64), (c) => c.charCodeAt(0))], { type: place.mime }), 'location.png');
    const res = await doFetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form, signal });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `OpenAI answered ${res.status}`, res.status);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError('The image model finished without an image.', 502);
    return { b64, mime: 'image/jpeg' };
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
    await purse.look();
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
      split: broll.canSplit(),
      // A look at them somewhere else before it's switched, so only once there's a switch.
      preview: switchOn && !!(painters.google || painters.openai),
      // eyes: it can look at the walkaround and the takes; face: it can talk face to face; watches: a clip they show it; links: a link too;
      // moving: a clip is watched as the video it is, not as stills of it.
      director: claude && !purse.blank() ? { model: claude.model || DEFAULT_MODEL, smartModel: claude.smartModel || DEFAULT_SMART_MODEL, eyes: true, face: !!avatar, watches: true, links: !!songRead.caps(), moving: !!songRead.caps() && !!upscale.looks().length } : null,
      references: !!((painters.openai || painters.google) && beeble),
      upscale: upscale.looks(),
      // Original anime drawn to a part of the song: it needs the director, a painter and the motion.
      anime: canDraw(),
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
        if (method === 'GET' && path === '/v1/account/options') {
          await purse.look();
          return json(request, { accounts: !!accounts, signIn: (await accounts?.signInOptions(appUrl(request, url))) ?? { email: false }, payments: !!billing?.open, switch: switchOn ? { on: true } : { on: false, when: switchWhen }, anime: canDraw(), bigger: upscale.looks().length > 0, talk: !!claude && !!avatar && !purse.blank() });
        }
        // The lineup is the front door: anyone can see who they'd be working with. Talking needs an account.
        if (method === 'GET' && path === '/v1/director/cast') {
          const cast = avatar ? await avatar.cast().catch((err) => (console.error('studio: cast', err instanceof Error ? err.message : err), [])) : [];
          return json(request, { cast });
        }
        // So can building one of your own.
        if (method === 'GET' && path === '/v1/director/options') return json(request, avatar ? await avatar.options() : { faces: [], voices: [], styles: [] });
        if (method === 'POST' && path === '/v1/song/words') return json(request, await partWords(request));
        const acc = need(accounts, 'Accounts');
        if (method === 'POST' && path === '/v1/auth/email') return json(request, await acc.startEmail(await body(request), appUrl(request, url)));
        if (method === 'POST' && path === '/v1/auth/verify') return json(request, await acc.verifyEmail(await body(request)));
        if (method === 'POST' && path === '/v1/auth/google') return json(request, await acc.google(await body(request)));
        if (method === 'POST' && path === GOOGLE_RETURN) return googleReturn(request, acc);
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
        if (method === 'GET' && path === '/v1/me') return json(request, { user: await accounts.describe(account), payments: !!billing?.open });
        if (method === 'PUT' && path === '/v1/me/memory') return json(request, await accounts.remember(account, (await body(request)).memory));
        if (method === 'GET' && path === '/v1/billing/session') return json(request, await need(billing, 'Payments').returned(account, url.searchParams.get('id')));
        if (method === 'POST' && path === '/v1/auth/signout') return json(request, await accounts.signOut(session));
        if (method === 'POST' && path === '/v1/billing/checkout') return json(request, await need(billing, 'Payments').checkout(account, await body(request), appUrl(request, url)));
      }

      // An artist pays for a video the first time it spends real money, and only once the request
      // has been checked: each paid route calls pay() after validating its input, right before the
      // provider. Checking on a job that already started costs nothing. The owner is never charged.
      const projectId = request.headers.get('x-showtime-project');
      /**
       * What this video is. With the switch closed none of them is a switched one, whatever the app says:
       * nobody can be charged that price for something that can't be switched.
       */
      const kindFrom = (said) => (path.startsWith('/v1/anime/') ? (said === 'anime30' ? said : 'anime') : !KINDS.includes(said) || (said === 'switched' && !switchOn) ? 'video' : said);
      const kind = kindFrom(request.headers.get('x-showtime-kind'));
      let charge;
      const pay = async () => {
        if (!user) return undefined;
        charge ??= await accounts.chargeVideo(user.id, projectId, kind);
        if (charge.kind !== 'video' && SWITCH_ONLY.some((re) => re.test(path)))
          throw new ProviderError(kind.startsWith('anime') ? 'An anime snippet has no switch.' : 'This video is shot where you are, so it has no switch.', 409, 'REAL_VIDEO');
        return charge;
      };
      /**
       * A paid job: money set aside first, then the video charged, then the work, once per `jobId`. The
       * app names its jobs, so a retry or a lost answer gets the job that's already running. `hold` says what
       * to set aside when it isn't the usual (the video's share, the artist's day and the studio's).
       */
      const work = (step, input, usd, start, hold = () => accounts.hold(user, projectId, usd, kind)) => {
        const run = async () => (await pay(), start());
        if (!accounts) return run();
        const id = String(input.jobId ?? '').replace(/[^\w:.-]/g, '').slice(0, 120) || crypto.randomUUID();
        return accounts.once(`${step}:${user?.id ?? 'owner'}:${projectId ?? ''}:${id}`, user, async () => (user ? hold() : []), run);
      };
      /**
       * The light steps come out of the artist's time with their director, not out of a video. A guess is set
       * aside first; `took` puts what it really cost in its place, and nothing if it never came back.
       */
      const light = async (step) => ({ step, holds: user ? await accounts.hold(user, undefined, LIGHT_USD[step]) : [] });
      const took = async (set, model, usage) => {
        const usd = usage ? usageUsd(model, usage) : 0;
        if (set.holds.length) await accounts.giveBack(set.holds.map(([key, held]) => [key, held - usd])).catch(() => undefined);
        if (usd) await meter({ ref: `think:${crypto.randomUUID()}`, provider: 'director', units: (Number(usage.input_tokens) || 0) + (Number(usage.output_tokens) || 0), usd, meta: set.step });
      };
      /** One light step, paid for at what it took. */
      const thinking = async (step, run) => {
        const set = await light(step);
        try {
          const out = await run();
          await took(set, out.model, out.usage);
          return out;
        } catch (err) {
          await took(set);
          throw err;
        }
      };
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
          services: await checkup({ env, fetch: doFetch, face: avatar ? () => avatar.tryout() : undefined, testing: env.STRIPE_TEST === 'open', appUrl: appUrlDefault, sql: db, switchOn: switchAsked, switchWhen, apiVersion: API_VERSION, models: { claude: claude?.voiceModel || claude?.model || DEFAULT_MODEL, openaiImage: painters.openai?.model, googleImage: painters.google?.model } }),
        });
      }
      // ---------- Prices: one quote, from the ledger, and the charge for a video made on the device ----------
      if (method === 'POST' && path === '/v1/quote') {
        if (!user) return json(request, { owner: true, due: 0 });
        const input = await body(request);
        return json(request, await accounts.quote(user, projectId, { kind: kindFrom(input.kind), seconds: input.seconds, adding: input.adding, factor: input.factor, look: input.look, finished: input.finished }));
      }
      if (method === 'POST' && path === '/v1/videos/charge') {
        // A video with no paid step yet (shot where you are, all on the device) is charged as it
        // exports. The free first one is used up here, once.
        if (!user) return json(request, { owner: true });
        const out = await pay();
        return json(request, { charged: out.charged, kind: out.kind, ...(out.free ? { free: true } : {}), balance: publicUser(await accounts.userBy('id', user.id)).balance });
      }

      if (method === 'GET' && path === '/v1/capabilities') return json(request, { ...(await capabilities()), account: account ? await accounts.describe(account) : undefined, admin, ...(admin && liveVoice ? { liveVoice: true } : {}) });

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
        // 720p for artists, which is what the price of a minute covers: 1080p costs three times as much to make.
        const asked = [720, 1080, 2160].includes(input.resolution) ? input.resolution : 720;
        const resolution = user ? Math.min(asked, 720) : asked;
        const idempotencyKey = String(input.idempotencyKey ?? crypto.randomUUID()).slice(0, 200);
        // Seconds of the video this shot covers: they count toward the video's switched minutes,
        // once per shot (a redo of the same shot counts nothing more).
        const seconds = Math.max(0, Math.min(60, Number(input.seconds) || 0));
        const frames = Math.round(Math.max(seconds, 1) * 30);
        const usd = Math.ceil(frames / 30) * (resolution >= 1080 ? 0.3 : 0.1);
        await pay();
        const took = user ? await accounts.chargeSwitch(user.id, projectId, seconds, input.meterKey ?? idempotencyKey, usd) : undefined;
        if (!user) await meter({ ref: `switchsec:owner:${projectId}:${input.meterKey ?? idempotencyKey}`, provider: 'switch', units: seconds, usd });
        // New footage is paid for by the minute. A redo is free to the artist and not to us, so it comes out of what the video has.
        const set = user && !took?.counted ? await accounts.hold(user, projectId, usd, kind) : [];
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
        // One of the band, playing the artist's own song: their room and that part of the song go along with the words.
        const room = input.played && picture(input.played.room);
        if (room && broll.canPlayAlong()) {
          const audioUrl = String(input.played.audioUrl ?? '');
          if (!inStorage(audioUrl)) throw new ProviderError('Send the song as an uploaded file.', 400);
          const seconds = Math.round(durationSec);
          const started = await work('broll', input, seconds * PLAYED_USD, async () =>
            broll.playAlong({ prompt: handsPrompt({ prompt: input.prompt, seconds, bpm: input.played.bpm, beats: input.played.beats }), imageUrl: await upscale.putPicture(room), audioUrl, seconds, aspect: input.aspect }),
          );
          await meter({ ref: `broll:${started.id}`, provider: 'wan', units: seconds, usd: seconds * PLAYED_USD });
          return json(request, started);
        }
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
        needSwitch();
        if (!painters.openai && !painters.google) throw new ProviderError('Previews are not set up on this server yet.', 501, 'NOT_CONFIGURED');
        const made = await work('preview', input, 0.06, () => switchPreview(input));
        await meter({ ref: `preview:${crypto.randomUUID()}`, provider: 'image', units: 1, usd: 0.06 });
        return json(request, made);
      }

      // ---------- Switching by hand: the owner only ----------
      if (method === 'POST' && path === '/v1/look') {
        if (!admin && !open) throw new ProviderError('That page is for the owner.', 403, 'OWNER_ONLY');
        const input = await body(request);
        const photo = picture(input.photo);
        const room = picture(input.room);
        const empty = input.what === 'room';
        if ((!photo && !empty) || !String(input.words ?? '').trim()) throw new ProviderError('It needs a frame of the take and the new place.', 400);
        if (!painters.openai && !painters.google && !broll.canAnimate()) throw new ProviderError('Pictures are not set up on this server yet.', 501, 'NOT_CONFIGURED');
        const made = await work('look', input, DRAW_USD, () =>
          draw(empty ? roomPrompt(input) : lookPrompt(input, !!room), empty ? [] : [photo, room].filter(Boolean), input.aspect === '16:9' ? '16:9' : '9:16', { redo: input.redo === true }),
        );
        await meter({ ref: `look:${crypto.randomUUID()}`, provider: 'image', units: 1, usd: made.usd ?? DRAW_USD });
        return json(request, { dataUrl: `data:${made.mime};base64,${made.b64}` });
      }

      // ---------- Anime snippets ----------
      if (method === 'POST' && path.startsWith('/v1/anime/')) {
        if (!canDraw()) throw new ProviderError('Anime is not set up on this server yet.', 501, 'NOT_CONFIGURED');
        const input = await body(request);
        const aspect = input.aspect === '16:9' ? '16:9' : '9:16';

        if (path === '/v1/anime/board') {
          const write = async () => {
            const { model: _model, usage: _usage, ...board } = await thinking('board', () => animeBoard(claude, input));
            return { ...board, ...(board.note ? { note: plainWords(board.note) } : {}) };
          };
          // It takes a minute, and a phone can sleep on it: asked for again by name, it's the one that was written.
          const name = String(input.jobId ?? '').replace(/[^\w:.-]/g, '').slice(0, 120);
          return json(request, accounts && name ? await accounts.once(`board:${user?.id ?? 'owner'}:${projectId ?? ''}:${name}`, user, async () => [], write) : await write());
        }

        if (path === '/v1/anime/draw') {
          const hero = input.what === 'hero';
          if (!String(input.hero ?? '').trim() || (!hero && !String(input.frame ?? '').trim())) throw new ProviderError('A drawing needs the storyboard first.', 400);
          const given = [input.photo, input.heroArt, input.seen].map(picture);
          const [photo, heroArt, seen] = given;
          if (!hero && !heroArt) throw new ProviderError('Draw the hero first, so every shot has the same one.', 400, 'NO_HERO');
          // Every shot's drawn from the hero, so that one gets the most care. It all moves at 720p after.
          const how = { redo: input.redo === true, fine: hero };
          const made = await work('anime-art', input, drawUsd(hero), () =>
            hero ? draw(heroPrompt(input, !!photo), photo ? [photo] : [], '16:9', how) : draw(framePrompt(input, !!seen), [heroArt, seen].filter(Boolean), aspect, how),
          );
          await meter({ ref: `anime-art:${crypto.randomUUID()}`, provider: 'image', units: 1, usd: made.usd ?? DRAW_USD });
          return json(request, { dataUrl: `data:${made.mime};base64,${made.b64}` });
        }

        if (path === '/v1/anime/move') {
          const still = picture(input.still);
          if (!still || !String(input.motion ?? '').trim()) throw new ProviderError('A shot needs its drawing and what happens in it.', 400);
          const seconds = Math.max(2, Math.min(10, Number(input.seconds) || 3));
          const started = await work('anime', input, moveUsd({ style: input.style, backup: input.backup === true }, seconds), async () => broll.animate({ stillUrl: await upscale.putPicture(still), prompt: movePrompt(input), seconds, aspect, first: moverFor(input.style), backup: input.backup === true }));
          await meter({ ref: `anime:${started.id}`, provider: started.model, units: started.seconds, usd: started.seconds * (MOVE_USD[started.model] ?? MOVE_USD.kling) });
          return json(request, { id: started.id, status: started.status, seconds: started.seconds });
        }
      }

      if (method === 'POST' && path === '/v1/upscale/upload') {
        const input = await body(request);
        if (!upscale.looks().length) throw new ProviderError('1440p and 4K are not set up on this server.', 501, 'NOT_CONFIGURED');
        await pay();
        return json(request, await upscale.upload(input));
      }
      if (method === 'POST' && path === '/v1/song/upload') return json(request, await upscale.uploadAudio(await body(request)));
      // A stretch of the song taken apart: every player's own part, and the beat with nobody on it.
      if (method === 'POST' && path === '/v1/song/split') {
        const input = await body(request);
        if (!inStorage(input.audioUrl)) throw new ProviderError('Send the song as an uploaded file.', 400);
        if (!broll.canSplit()) throw new ProviderError('Taking a song apart is not set up on this server.', 501, 'NO_SPLIT');
        const seconds = Math.max(1, Math.min(MAX_SPLIT_SEC, Number(input.seconds) || 60));
        const started = await work('split', input, seconds * SPLIT_USD, () => broll.split({ audioUrl: input.audioUrl }));
        await meter({ ref: `split:${started.id}`, provider: 'split', units: seconds, usd: seconds * SPLIT_USD });
        return json(request, started);
      }
      const sp = path.match(/^\/v1\/song\/split\/([^/]+)$/);
      if (method === 'GET' && sp) return json(request, await settled(await broll.splitStatus(decodeURIComponent(sp[1])), decodeURIComponent(sp[1])));

      if (method === 'POST' && path === '/v1/song/read') {
        // The song itself, when it's small enough to come along: then it's never stored anywhere. Otherwise, where it was put.
        const sent = /^audio\//.test(request.headers.get('content-type') ?? '');
        const tooBig = () => new ProviderError('That song file is too big to read. Try an MP3.', 413);
        if (sent && Number(request.headers.get('content-length')) > MAX_SONG) throw tooBig();
        const bytes = sent ? new Uint8Array(await request.arrayBuffer()) : undefined;
        if (bytes?.length > MAX_SONG) throw tooBig();
        const input = sent
          ? { bytes, mime: request.headers.get('content-type'), title: spoken(request.headers.get('x-showtime-song')), videos: url.searchParams.get('videos') !== '0' }
          : await body(request);
        const set = await light('read');
        try {
          return json(request, await songRead.read(input));
        } catch (err) {
          await took(set);
          throw err;
        }
      }
      if (method === 'POST' && path === '/v1/upscale') {
        const input = await body(request);
        if (!(Number(input.factor) >= 1 && Number(input.factor) <= 4)) throw new ProviderError('The upscale factor must be between 1 and 4.', 400);
        if (!upscale.looks().length) throw new ProviderError('1440p and 4K are not set up on this server.', 501, 'NOT_CONFIGURED');
        const detail = input.look === 'detail';
        // How long it runs decides the price, so the file says, not the app. One that won't say goes by the
        // app's word for now, and is counted for real when the finished one comes back.
        const seconds = Math.max(5, (await upscale.seconds(input.videoUrl)) ?? (Number(input.seconds) || 60));
        if (seconds > MAX_FINISHED_SECONDS + 1) throw new ProviderError('1440p and 4K go up to ten minutes a file.', 413, 'TOO_LONG');
        const usd = seconds * UPSCALE_USD[detail ? 'detail' : 'clean'];
        const key = (input.jobId = String(input.jobId ?? '').replace(/[^\w:.-]/g, '').slice(0, 120) || crypto.randomUUID());
        // Every second of it is paid for, so no limit holds it up.
        const count = async () => {
          await pay();
          await accounts.countUpscale(user, projectId, { key, seconds, detail, usd });
          return [];
        };
        const started = await work(
          'upscale',
          input,
          usd,
          async () => {
            try {
              const job = await upscale.start(input);
              await meter(user ? { ref: `hold:${job.id}`, provider: 'upscale-hold', meta: key } : { ref: `upscale:owner:${job.id}`, provider: 'upscale', units: seconds, usd });
              return job;
            } catch (err) {
              if (user) await accounts.uncountUpscale(user.id, projectId, key);
              throw err;
            }
          },
          count,
        );
        return json(request, started);
      }
      const up = path.match(/^\/v1\/upscale\/([^/]+)$/);
      if ((method === 'GET' || method === 'DELETE') && up) {
        const id = decodeURIComponent(up[1]);
        const was = user && accounts ? await accounts.upscaleJob(id, user.id) : undefined;
        if (method === 'DELETE') {
          if (user && !was) throw new ProviderError('Unknown upscale job.', 404);
          const { started } = await upscale.cancel(id);
          // Still in line: it was never made, so it never counted.
          if (was && !started) await accounts.uncountUpscale(user.id, was.project, was.key);
          return json(request, { stopped: true });
        }
        const status = await upscale.status(id);
        // Failed for good: whatever it took comes back, once.
        if (status.status === 'failed' && was) await accounts.uncountUpscale(user.id, was.project, was.key);
        if (status.status === 'ready' && was) {
          const seconds = await upscale.seconds(status.url).catch(() => undefined);
          if (seconds) await accounts.stretchUpscale(user.id, was.project, was.key, seconds);
        }
        return json(request, status);
      }

      if (method === 'POST' && path === '/v1/director') {
        const input = await body(request);
        const brain = need(claude, 'The director');
        const answer = await thinking(input.task === 'plan' || input.task === 'edit' ? 'plan' : 'chat', async () =>
          direct(brain, {
            project: input.project ?? {},
            history: Array.isArray(input.history) ? input.history : [],
            text: input.text,
            task: ['edit', 'plan'].includes(input.task) ? input.task : 'chat',
            voice: input.voice === true,
            tone: input.tone === 'unfiltered' ? 'unfiltered' : undefined,
            persona: await personaFor(input),
          }),
        );
        // Cost goes in the server's own log, never to the app.
        return json(request, { reply: plainWords(answer.reply), commands: answer.commands, model: answer.model, ...(answer.degraded ? { degraded: true } : {}) });
      }

      if (method === 'POST' && path === '/v1/director/scout') {
        const input = await body(request);
        const brain = need(claude, 'The director');
        const out = await thinking('scout', () => scout(brain, { project: input.project ?? {}, images: input.images, said: input.said }));
        return json(request, { spots: out.spots, pitch: plainWords(out.pitch) });
      }

      if (method === 'POST' && path === '/v1/director/review') {
        const input = await body(request);
        const brain = need(claude, 'The director');
        const out = await thinking('review', async () => review(brain, { project: input.project ?? {}, take: input.take, images: input.images, persona: await personaFor(input) }));
        // No clear verdict comes back as null: the take stays unreviewed rather than a silent keep.
        return json(request, { verdict: out.verdict, note: plainWords(out.note), ...(out.fix ? { fix: plainWords(out.fix) } : {}), ...(out.frame ? { frame: out.frame } : {}), ...(out.face ? { face: out.face } : {}) });
      }

      if (method === 'POST' && path === '/v1/director/watch/upload') return json(request, await upscale.uploadClip(await body(request)));

      if (method === 'POST' && path === '/v1/director/watch') {
        const input = await body(request);
        const project = input.project && typeof input.project === 'object' ? input.project : undefined;
        const measured = { cuts: input.cuts, seconds: input.seconds };
        const answer = (raw, about = {}) => {
          const seen = cleanWatch(raw, measured);
          if (!seen) throw new ProviderError("I couldn't make out enough of that one. Try another, or show me a different part of it.", 502, 'NO_ANSWER');
          return json(request, { ...about, saw: seen.saw.map(plainWords), hits: plainWords(seen.hits), picks: seen.picks.map((x) => ({ label: plainWords(x.label), why: plainWords(x.why) })), ...(seen.takes ? { takes: seen.takes.map((x) => ({ ...x, say: plainWords(x.say) })) } : {}) });
        };
        if (input.clipUrl !== undefined) {
          const set = await light('watch');
          try {
            const seen = await songRead.seeClip({ url: input.clipUrl, mime: input.mime, seconds: input.seconds }, watchBrief(project, { said: input.said, filmed: input.filmed === true, ...measured }));
            return answer(seen);
          } catch (err) {
            await took(set);
            throw err;
          }
        }
        if (input.url === undefined) {
          const brain = need(claude, 'The director');
          const { out } = await thinking('watch', () => watchClip(brain, { project, images: input.images, byShot: input.byShot === true, said: input.said, ...measured }));
          return answer(out);
        }
        const link = watchLink(input.url);
        if (!link) throw new ProviderError(CANT_OPEN, 415, 'CANT_WATCH');
        const about = await aboutLink(doFetch, link);
        const set = await light('watch');
        try {
          return answer(await songRead.see(link.url, watchBrief(project, { said: input.said })), about);
        } catch (err) {
          await took(set);
          throw err;
        }
      }

      if (method === 'POST' && path === '/v1/director/live') {
        const input = await body(request);
        // Checked while the line is being thought up, so it never slows the talk down.
        const brain = need(claude, 'The director');
        const counted = light('live');
        counted.catch(() => undefined);
        /** What the turn used, once it's over: said its piece, cut off, or never got a word out. */
        let used = [];
        const settle = () => counted.then((set) => took(set, ...used), () => undefined);
        const turn = talk(
          brain,
          {
            // A call can come before the first video: then there's nothing to change yet.
            project: input.project && typeof input.project === 'object' ? input.project : undefined,
            history: Array.isArray(input.history) ? input.history : [],
            text: input.text,
            kind: ['open', 'again', 'resume', 'look', 'nudge', 'event', 'heard', 'showing', 'shown', 'board', 'bye'].includes(input.kind) ? input.kind : 'chat',
            tone: input.tone === 'unfiltered' ? 'unfiltered' : undefined,
            persona: await personaFor(input),
            cues: input.cues === true,
            image: input.image,
            known: input.known,
            left: Number(input.left) || undefined,
            behind: input.behind === true,
          },
          // Hang up or cut the director off and the thinking stops too.
          { signal: request.signal, clean: plainWords, onUsage: (...x) => (used = x) },
        );
        // The first line decides if this is an answer or an error; after that it streams.
        const [first] = await Promise.all([turn.next(), counted]).catch(async (err) => {
          await turn.return?.(undefined).catch(() => undefined);
          await settle();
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
              try {
                controller.enqueue(line({ error: true }));
              } catch {
                // They hung up: there's nobody to tell.
              }
            }
            await settle();
            try {
              controller.close();
            } catch {
              // Already closed from the other end.
            }
          },
          // Cut off: the thinking stops, and `start` above settles up for what it used.
          cancel: () => void turn.return?.(undefined),
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no', ...cors(request) } });
      }

      if (method === 'POST' && path === '/v1/director/call') {
        const input = await body(request);
        // The voice that listens and talks at once. Only for whoever runs the studio, while it's being tried out. No face
        // for it right now, and they still get on: the page has their picture.
        const castId = typeof input.castId === 'string' ? input.castId : undefined;
        if (input.live === true && admin && liveVoice && liveCast.includes(castId ?? 'nova')) {
          const callId = crypto.randomUUID();
          const project = input.project && typeof input.project === 'object' ? input.project : undefined;
          const minutes = Math.min(LIVE_MINUTES, (await avatar?.callMinutes().catch(() => undefined)) ?? LIVE_MINUTES);
          const face = await avatar?.session({ castId, own: input.own, tall: input.tall === true, minutes, callId, lips: true }).catch((err) => (console.error('studio: live face', err?.message), undefined));
          const who = face ?? { castId: castId ?? 'nova', name: (await personaFor(input))?.name ?? 'Nova' };
          if (accounts) await meter({ ref: `face:${callId}`, provider: 'face', units: LIVE_MINUTES, usd: LIVE_MINUTES * (LIVE_USD + (face ? FACE_USD : 0)) });
          return json(request, { live: true, sessionToken: face?.sessionToken ?? '', callId, castId: who.castId, name: who.name, expressive: false, seconds: LIVE_MINUTES * 60, more: true, asks: liveAsks(project, input.known) });
        }
        const face = need(avatar, "The director's face");
        // Face time is billed by the minute, so each artist gets a share a day, out of what they have in all. The
        // owner has no limit. By the service's clock, not the browser's: what the last calls really ran.
        if (user) await accounts.settleFaces(user, (id) => face.ran(id));
        const [{ minutes: left, spent }, longest = MAX_CALL_MINUTES] = await Promise.all([user ? accounts.faceMinutesLeft(user) : { minutes: MAX_CALL_MINUTES }, face.callMinutes()]);
        if (left < 1 && spent) throw new ProviderError("That's all the camera time you have with your director for now. Your next video brings more.", 402, 'FACE_SPENT');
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
      // The same call, with the voice on it: the page's offer in, theirs back. And their face again, when a short plan
      // lets go of it in the middle of the talk.
      if (method === 'POST' && (path === '/v1/director/voice' || path === '/v1/director/face')) {
        if (!admin || !liveVoice) throw new ProviderError("That isn't open yet.", 403, 'OWNER_ONLY');
        const input = await body(request);
        const callId = String(input.callId ?? '').slice(0, 60);
        if (path === '/v1/director/face') {
          const minutes = Math.min(LIVE_MINUTES, (await need(avatar, "The director's face").callMinutes().catch(() => undefined)) ?? LIVE_MINUTES);
          const { sessionToken } = await avatar.session({ castId: input.castId, own: input.own, tall: input.tall === true, minutes, callId, lips: true });
          return json(request, { sessionToken });
        }
        if (typeof input.sdp !== 'string' || !input.sdp.startsWith('v=0') || input.sdp.length > 60_000) throw new ProviderError('That call came in without a line to answer.', 400, 'NO_LINE');
        const [persona, sound] = await Promise.all([personaFor(input), avatar?.sound(input.castId, input.own)]);
        const instructions = liveBrief({ project: input.project && typeof input.project === 'object' ? input.project : undefined, persona, known: input.known, tone: input.tone, history: Array.isArray(input.history) ? input.history : [] });
        try {
          return json(request, await liveVoice.session({ sdp: input.sdp, instructions, voice: liveVoiceFor(sound), userId: account?.id }));
        } catch (err) {
          // It's their own studio: they get told why.
          if (err?.why) throw new ProviderError(err.why, err.status, 'NO_VOICE');
          throw err;
        }
      }
      if (method === 'POST' && path === '/v1/director/call/end') {
        const input = await body(request);
        if (accounts) await accounts.endFace(`face:${String(input.callId ?? '').slice(0, 60)}`, user?.id, Number(input.seconds) || 0);
        // How long they waited for an answer, for the log: nothing anybody said is in it.
        if (typeof input.pace === 'string') console.log('studio: director answered in', input.pace.replace(/[^\w .:,]/g, '').slice(0, 90));
        if (typeof input.why === 'string' && input.why) console.warn('studio: director call ended,', input.why.replace(/[^\w .:,/'-]/g, '').slice(0, 300));
        return json(request, { ok: true });
      }

      if (method === 'GET' && path === '/v1/fetch') {
        const target = url.searchParams.get('url') ?? '';
        if (!allowedHost(target)) throw new ProviderError('That address is not a render this server hands out.', 400);
        const upstream = await doFetch(target);
        // It can send us on to another address: that one has to be a render's too.
        const kind = upstream.headers.get('content-type') ?? 'application/octet-stream';
        const refuse = (message, status, code) => {
          void upstream.body?.cancel().catch(() => undefined);
          throw new ProviderError(message, status, code);
        };
        if (!upstream.ok) refuse(`The render could not be fetched (${upstream.status}).`, 502);
        if (upstream.url && !allowedHost(upstream.url)) refuse('That address is not a render this server hands out.', 400);
        // Never a page or a script: this answers from our own address, and a browser would run it as ours.
        if (/html|svg|xml|script/i.test(kind)) refuse('That is not a video, a sound or a picture.', 415, 'NOT_MEDIA');
        // The app fetches files itself and only asks here when it can't, so this adds up to little. It has a limit all the same.
        if (user) await accounts.hold(user, undefined, (Number(upstream.headers.get('content-length')) || 50_000_000) * PASS_USD).catch((err) => refuse(err.message, err.status, err.code));
        return new Response(upstream.body, {
          status: 200,
          headers: { 'content-type': kind, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600', ...cors(request) },
        });
      }

      return json(request, { error: { message: 'No such route.', code: 'NOT_FOUND' } }, 404);
    } catch (err) {
      return fail(request, err);
    }
  };
}

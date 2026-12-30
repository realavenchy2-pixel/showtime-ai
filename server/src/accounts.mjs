// Artists' accounts and balances, on Postgres (Neon through Vercel Storage, DATABASE_URL).
//
// Sign-in has no passwords: a link by email (sent with Resend, RESEND_API_KEY and EMAIL_FROM) or
// Google (a Google ID token checked against GOOGLE_CLIENT_ID). Either one gives a session token the
// app keeps; only its hash is stored here.
//
// The balance lives on this server, never in the app, and it's in dollars (`users.credits`: 1 is $1). Every
// change goes through the ledger, whose `ref` is unique: a Stripe payment can only grant once, and a video is
// only charged once, however many times the same request arrives.

import { ProviderError } from './beeble.mjs';
import { cleanMemory } from './memory.mjs';
import { FACE_MINUTES, FREE_MAKING, FREE_TALKING, LOADS, MAKING, minutesOf, PRICES, SIZE_SEC, TALKING_SHARE } from './prices.mjs';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 60;
const MINUTE = 60 * 1000;
const LINK_MINUTES = 20;
const LINKS_PER_HOUR = 5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

/** The longest one file can be, for the bigger sizes. */
export const MAX_FINISHED_SECONDS = 600;

/** A minute on a call, their face, their voice and the thinking behind it. */
const TALK_MINUTE_USD = 0.21;

const usd = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const SHORT = 'That’s more than your balance. Add to it and pick up right here.';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id text PRIMARY KEY,
     email text UNIQUE,
     google_sub text UNIQUE,
     plan text NOT NULL DEFAULT 'none',
     credits numeric(10,1) NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash text PRIMARY KEY,
     user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at timestamptz NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sign_in_links (
     token_hash text PRIMARY KEY,
     email text NOT NULL,
     expires_at timestamptz NOT NULL,
     used_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS ledger (
     ref text PRIMARY KEY,
     user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     delta numeric(10,1) NOT NULL,
     reason text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id)`,
  // The artist's Stripe customer, for the Manage subscription link.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS billing_ref text`,
  // What the director calls them, off their Google sign-in, and what it remembers about them (memory.mjs). Theirs to see and clear.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS memory jsonb`,
  // What each video actually used and what it cost us, by provider: the switched seconds that set
  // the price, and the cost log for margins. A ref counts once, so retries never count twice.
  `CREATE TABLE IF NOT EXISTS usage (
     ref text PRIMARY KEY,
     user_id text,
     project text,
     provider text NOT NULL,
     units numeric(12,2) NOT NULL DEFAULT 0,
     usd numeric(10,4) NOT NULL DEFAULT 0,
     meta text,
     created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS usage_project ON usage (user_id, project, provider)`,
  // What's been set aside to spend, per video, per artist a day and for the whole studio a day. One
  // row each, so two requests at once can't both take the last of it.
  `CREATE TABLE IF NOT EXISTS budgets (
     key text PRIMARY KEY,
     usd numeric(12,4) NOT NULL DEFAULT 0)`,
  // Paid jobs by the app's own name for them: asked for again, the answer is the job that's already running.
  `CREATE TABLE IF NOT EXISTS jobs (
     ref text PRIMARY KEY,
     user_id text,
     job_id text,
     result text,
     holds text,
     created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS jobs_job ON jobs (job_id)`,
  // What every copy of the server has to know at once: up while it's true, gone when it isn't (`purse.mjs`).
  `CREATE TABLE IF NOT EXISTS flags (
     name text PRIMARY KEY,
     created_at timestamptz NOT NULL DEFAULT now())`,
  // Balances used to be credits, one for a minute in a new place or two videos at home. They're dollars now,
  // and what somebody had, or paid for a video, still buys what it did. Once each: new rows are in dollars.
  ...['users', 'ledger'].flatMap((table) => [
    `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS in_dollars boolean NOT NULL DEFAULT false`,
    `ALTER TABLE ${table} ALTER COLUMN in_dollars SET DEFAULT true`,
    `UPDATE ${table} SET ${table === 'users' ? 'credits = credits' : 'delta = delta'} * ${PRICES.minute}, in_dollars = true WHERE NOT in_dollars`,
  ]),
  `CREATE INDEX IF NOT EXISTS ledger_day ON ledger (created_at)`,
];

/** A job that was asked for and never answered (the server stopped in the middle) can be asked for again after this. */
const JOB_STALE_MS = 5 * 60 * 1000;
/** Snippets with no camera: 15 seconds, and 30. */
const DRAWN = ['anime', 'anime30'];
/** Until then the free one was any video shot where they are. One that was given free stays free, whatever it grows into. */
const FREE_WAS_ANY = Date.parse('2026-12-30T23:00:00Z');
/** How much more there's room for in a day with every dollar sold in it: more than any video can use, so nobody who paid is ever turned away. */
const ROOM_SHARE = 0.6;
/** And how much of it can go to everybody who hasn't paid yet, all together. */
const FREE_SHARE = 0.2;
/** How many times a day somebody who isn't signed in can have the words of their hook heard. */
const GUEST_GOES = 12;

function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newToken() {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)));
  return b64url(new Uint8Array(digest));
}

export function cleanEmail(input) {
  const email = String(input ?? '').trim().toLowerCase();
  return EMAIL.test(email) ? email : undefined;
}

const num = (v) => Math.round(Number(v ?? 0) * 10) / 10;

function cleanProject(projectId) {
  const project = String(projectId ?? '');
  if (!/^[\w-]{4,80}$/.test(project)) throw new ProviderError('Which video is this for?', 400, 'NO_PROJECT');
  return project;
}

/** Where Google brings a phone back to, in the same tab. The whole address has to be on the sign-in client's list. */
export const GOOGLE_RETURN = '/v1/auth/google/return';

/** What the app is told about an artist: never ids or payment details. */
export function publicUser(u) {
  return { email: u.email ?? undefined, ...(u.first_name ? { name: u.first_name } : {}), balance: num(u.credits) };
}

/**
 * @param {{ sql: (text: string, params?: unknown[]) => Promise<any[]>, env: Record<string, string | undefined>, fetch?: typeof fetch, now?: () => number }} cfg
 */
export function createAccounts(cfg) {
  const { sql, env } = cfg;
  const doFetch = cfg.fetch ?? fetch;
  const now = cfg.now ?? (() => Date.now());
  const ownerEmails = new Set((env.OWNER_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  /** The free first hook is on unless FREE_FIRST_VIDEO is "off". */
  const freeOffer = () => (env.FREE_FIRST_VIDEO ?? '').toLowerCase() !== 'off';
  let ready;

  /** The tables, made once per server start. */
  function migrate() {
    ready ??= (async () => {
      for (const statement of SCHEMA) await sql(statement);
    })().catch((err) => {
      ready = undefined;
      throw err;
    });
    return ready;
  }

  async function q(text, params = []) {
    await migrate();
    return sql(text, params);
  }

  async function userBy(column, value) {
    if (!['id', 'email', 'google_sub', 'billing_ref'].includes(column)) throw new Error('bad column');
    const rows = await q(`SELECT * FROM users WHERE ${column} = $1`, [value]);
    return rows[0];
  }

  async function userForEmail(email, googleSub) {
    const found = (googleSub && (await userBy('google_sub', googleSub))) || (await userBy('email', email));
    if (found) {
      if (googleSub && !found.google_sub) await q('UPDATE users SET google_sub = $1 WHERE id = $2', [googleSub, found.id]);
      return found;
    }
    const rows = await q(
      `INSERT INTO users (id, email, google_sub) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET google_sub = COALESCE(users.google_sub, EXCLUDED.google_sub)
       RETURNING *`,
      [crypto.randomUUID(), email, googleSub ?? null],
    );
    return rows[0];
  }

  async function newSession(user) {
    const token = newToken();
    await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [await hashToken(token), user.id, new Date(now() + SESSION_DAYS * DAY).toISOString()]);
    return { session: token, user: await describe(user) };
  }

  /** Who an ID token says they are: Google checks it, this server checks it's for this app. */
  async function googleUser(input) {
    if (!env.GOOGLE_CLIENT_ID) throw new ProviderError('Google sign-in is not set up on this server yet.', 501, 'NOT_CONFIGURED');
    const res = await doFetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(input?.credential ?? ''))}`);
    const info = await res.json().catch(() => undefined);
    const fresh = Number(info?.exp) * 1000 > now();
    const issuer = ['accounts.google.com', 'https://accounts.google.com'].includes(info?.iss);
    const email = cleanEmail(info?.email);
    if (!res.ok || info?.aud !== env.GOOGLE_CLIENT_ID || !issuer || !fresh || String(info?.email_verified) !== 'true' || !email || !info?.sub)
      throw new ProviderError('Google sign-in didn’t go through. Try again.', 401, 'GOOGLE_FAILED');
    const user = await userForEmail(email, String(info.sub));
    const name = String(info.given_name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name || name === user.first_name) return user;
    await q('UPDATE users SET first_name = $1 WHERE id = $2', [name, user.id]);
    return { ...user, first_name: name };
  }

  /** What Google said about each address, and when. */
  const asked = new Map();

  /**
   * Whether Google will bring somebody back to this app in the same tab. It only does that for an address on the
   * sign-in client's list (Google Cloud, Clients, Authorized redirect URIs), and it says so before anyone signs in: an
   * address that isn't there goes to its error page. So the day it's added, phones start using it, with no deploy.
   */
  async function bringsBack(app) {
    const known = asked.get(app);
    if (known && now() - known.at < (known.ok ? DAY : MINUTE)) return known.ok;
    const ask = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    const about = { client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${app}/api${GOOGLE_RETURN}`, response_type: 'id_token', response_mode: 'form_post', scope: 'openid email profile', nonce: 'only-asking' };
    for (const [key, value] of Object.entries(about)) ask.searchParams.set(key, value);
    const ok = await doFetch(ask.toString(), { redirect: 'manual', signal: AbortSignal.timeout(1500) }).then(
      (res) => {
        const to = res.headers.get('location') ?? '';
        return res.status >= 300 && res.status < 400 && to.startsWith('https://accounts.google.com/') && !to.includes('/error');
      },
      // Google didn't say: whatever it said last.
      () => !!known?.ok,
    );
    asked.set(app, { at: now(), ok });
    return ok;
  }

  const isOwner = (user) => !!user?.email && ownerEmails.has(user.email.toLowerCase());

  async function freeHookLeft(user) {
    if (!freeOffer()) return false;
    const rows = await q(`SELECT 1 FROM ledger WHERE ref = $1 LIMIT 1`, [`free:${user.id}`]);
    return !rows[0];
  }

  /**
   * An artist as the app sees them, the same from every door: signing in, coming back, asking what the
   * studio can do. The app prices a video from this, so it has to be whole the first time.
   */
  async function describe(user) {
    return { ...publicUser(user), freeVideo: await freeHookLeft(user), ...(isOwner(user) ? { owner: true } : {}), ...(user.memory ? { memory: cleanMemory(user.memory) } : {}) };
  }

  const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
  const today = () => dayOf(now());
  const dollars = (name, fallback) => (Number(env[name]) > 0 ? Number(env[name]) : fallback);

  async function paidBefore(user) {
    return num(user.credits) > 0 || !!(await q(`SELECT 1 FROM ledger WHERE user_id = $1 AND delta <> 0 LIMIT 1`, [user.id]))[0];
  }

  /** Refs in the ledger that start this way, and the ones that were given back since. */
  async function blocks(userId, prefix) {
    const rows = await q(`SELECT ref FROM ledger WHERE user_id = $1 AND (starts_with(ref, $2) OR starts_with(ref, $3))`, [userId, prefix, `refund:${prefix}`]);
    const back = new Set(rows.filter((r) => r.ref.startsWith('refund:')).map((r) => r.ref.slice(7)));
    const all = rows.map((r) => r.ref).filter((ref) => !ref.startsWith('refund:'));
    return { all, held: all.filter((ref) => !back.has(ref)) };
  }

  /**
   * How a video stands on its bigger sizes: for each part, the seconds made so far, the half minutes paid
   * for and how many more this would take. The price, the charge and the money back all go by this one count.
   */
  async function sizeCount(userId, project) {
    const rows = await q(`SELECT provider, coalesce(sum(units), 0) AS s FROM usage WHERE user_id = $1 AND project = $2 AND provider IN ('upscale', 'detail') GROUP BY provider`, [userId, project]);
    const part = async (provider, price) => {
      const prefix = `${provider}:${userId}:${project}:`;
      const seconds = Number(rows.find((r) => r.provider === provider)?.s ?? 0);
      const { all, held } = await blocks(userId, prefix);
      return { prefix, price, seconds, all, held, due: (more = 0) => Math.max(0, Math.ceil((seconds + more) / SIZE_SEC - 1e-6) - held.length) };
    };
    return { size: await part('upscale', PRICES.size), detail: await part('detail', PRICES.detail) };
  }

  /** Gives back every half minute paid for on this video's bigger sizes that nothing it has made is using. */
  async function giveBackSpare(userId, project, reason) {
    let total = 0;
    const count = await sizeCount(userId, project);
    for (const part of [count.size, count.detail]) total += await release(userId, part.held.slice(Math.ceil(part.seconds / SIZE_SEC - 1e-6)), reason);
    return total;
  }

  /**
   * What this video has paid for itself so far: `real` is one shot where they are (a hook, or all of it),
   * `switched` one in new places, `anime` a drawn one. `free` is the first hook, on the house, and `whole` is
   * one from when that covered a whole video too.
   */
  async function standing(userId, project) {
    const refs = ['real', 'whole', 'video', 'upgrade', 'anime', 'longer'].map((kind) => `${kind}:${userId}:${project}`);
    const minutes = `switchmin:${userId}:${project}:`;
    const rows = await q(`SELECT ref, delta, created_at FROM ledger WHERE user_id = $1 AND (ref = ANY($2::text[]) OR starts_with(ref, $3))`, [userId, refs, minutes]);
    const has = (kind) => rows.some((r) => r.ref === `${kind}:${userId}:${project}`);
    const paid = Math.max(0, -rows.reduce((sum, r) => sum + num(r.delta), 0));
    const kind = has('anime') ? 'anime' : has('video') || has('upgrade') ? 'video' : has('real') ? 'real' : null;
    const free = kind === 'real' && paid === 0;
    return { kind, paid, free, whole: free && rows.every((r) => new Date(r.created_at).getTime() < FREE_WAS_ANY), minutes: rows.filter((r) => r.ref.startsWith(minutes)).length };
  }

  /**
   * What can go into making this video, redos and all: by what it's been paid for as, or by what it would be.
   * SPEND_PROJECT_FREE_USD ($1.50) for the free hook.
   */
  async function makingRoom(user, project, kind) {
    const now = await standing(user.id, project);
    if (now.free || (!now.kind && kind === 'hook' && (await freeHookLeft(user)))) return dollars('SPEND_PROJECT_FREE_USD', FREE_MAKING);
    if (now.kind === 'video' || (!now.kind && kind === 'switched')) return MAKING.minute * Math.max(1, now.paid / PRICES.minute);
    // However long the app says it is, it can only use what was paid for.
    if (now.kind === 'anime' || (!now.kind && DRAWN.includes(kind))) return (now.kind ? now.paid : PRICES[kind]) >= PRICES.anime30 ? MAKING.anime30 : MAKING.anime;
    // A hook that grew into the whole song can use what a whole song can.
    return (now.kind ? now.paid : (PRICES[kind] ?? 0)) >= PRICES.video ? MAKING.video : MAKING.hook;
  }

  /** Dollars spent on videos today, less what was given back: one artist's, or everybody's. */
  async function soldToday(userId) {
    const rows = await q(`SELECT coalesce(-sum(delta), 0) AS s FROM ledger WHERE created_at >= $1 AND NOT starts_with(ref, 'stripe:') AND NOT starts_with(ref, 'reversal:') ${userId ? 'AND user_id = $2' : ''}`, [`${today()}T00:00:00.000Z`, ...(userId ? [userId] : [])]);
    return Math.max(0, Number(rows[0]?.s ?? 0));
  }

  /** Every dollar they ever paid, less refunds. What came on top of a bigger load isn't money they paid. */
  async function paidIn(userId) {
    const paid = `CASE reason ${Object.entries(LOADS).map(([item, x]) => `WHEN '${item}' THEN ${x.pay}`).join(' ')} ELSE delta END`;
    const rows = await q(`SELECT coalesce(sum(${paid}), 0) AS s FROM ledger WHERE user_id = $1 AND (starts_with(ref, 'stripe:') OR starts_with(ref, 'reversal:stripe:'))`, [userId]);
    return Math.max(0, Number(rows[0]?.s ?? 0));
  }

  /**
   * What their director's time can cost us in all: calls, chat, looks at takes and storyboards. SPEND_TALK_USD
   * ($1.50) comes with the account, and a share of everything they pay in is on top.
   */
  const talkingRoom = async (userId) => dollars('SPEND_TALK_USD', FREE_TALKING) + (await paidIn(userId)) * TALKING_SHARE;

  /**
   * What everybody who hasn't paid yet can cost us in a day, all of them together: SPEND_FREE_DAY_USD ($15), and
   * a share of what sold that day. It's counted apart from the rest, so a busy day of sales never shuts out
   * somebody new, and a crowd of them on a day with no sales can only cost so much.
   */
  const freeDay = async () => dollars('SPEND_FREE_DAY_USD', 15) + (await soldToday()) * FREE_SHARE;

  async function giveBack(holds) {
    for (const [key, usd] of holds) if (usd) await q(`UPDATE budgets SET usd = GREATEST(0, usd - $2) WHERE key = $1`, [key, usd]);
  }

  /**
   * Sets money aside under each of these, or none of it. A limit is `[key, most, what to say when it's full, status,
   * code, cost]`. The check and the count are one statement, so two at once can't both take the last of it.
   */
  async function setAside(limits, cost) {
    const holds = [];
    for (const [key, limit, message, status = 429, code = 'SPEND_LIMIT', each = cost] of limits) {
      const rows = await q(
        `INSERT INTO budgets (key, usd) SELECT $1, $2 WHERE $2::numeric <= $3::numeric
         ON CONFLICT (key) DO UPDATE SET usd = budgets.usd + EXCLUDED.usd WHERE budgets.usd + EXCLUDED.usd <= $3::numeric RETURNING usd`,
        [key, each, Math.round(limit * 100) / 100],
      );
      if (!rows[0]) {
        await giveBack(holds);
        throw new ProviderError(message, status, code);
      }
      holds.push([key, each]);
    }
    return holds;
  }

  /** A call turned out shorter (or longer) than what was set aside for it. */
  async function squareUp(userId, row) {
    const back = Number(row?.back ?? 0);
    if (!userId || !back) return;
    const day = dayOf(row.created_at);
    const who = await userBy('id', userId);
    const keys = [`talk:${userId}`, `day:${userId}:${day}`, ...(who && !(await paidBefore(who)) ? [`free:${day}`] : []), `studio:${day}`];
    await giveBack(keys.map((key) => [key, back]));
  }

  async function sendEmail(to, link) {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new ProviderError('Email sign-in is not set up on this server yet.', 501, 'NOT_CONFIGURED');
    const text = `Tap to sign in to Showtime AI:\n\n${link}\n\nThis link works once and expires in ${LINK_MINUTES} minutes. If you didn't ask for it, ignore this email.`;
    const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:16px;line-height:1.5;color:#111">
      <p>Tap to sign in to Showtime AI.</p>
      <p><a href="${link}" style="display:inline-block;background:#FF1F5A;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Sign in</a></p>
      <p style="color:#666;font-size:14px">This link works once and expires in ${LINK_MINUTES} minutes. If you didn't ask for it, ignore this email.</p></div>`;
    const res = await doFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject: 'Your Showtime AI sign-in link', text, html }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => undefined);
      console.error('accounts: email failed', res.status, data?.message);
      throw new ProviderError('The sign-in email could not be sent. Try again in a minute.', 502);
    }
  }

  /**
   * Spends from the balance once per `ref`. The check and the ledger row are one statement, so two
   * requests at once can't both spend the same dollar, and the same ref twice costs nothing.
   */
  async function spend(userId, ref, cost, reason) {
    try {
      const rows = await q(
        `WITH upd AS (
           UPDATE users SET credits = credits - $3
           WHERE id = $2 AND credits >= $3 AND NOT EXISTS (SELECT 1 FROM ledger WHERE ref = $1) RETURNING credits),
         ins AS (
           INSERT INTO ledger (ref, user_id, delta, reason) SELECT $1, $2, -$3, $4 FROM upd RETURNING ref)
         SELECT (SELECT credits FROM upd) AS credits, EXISTS (SELECT 1 FROM ledger WHERE ref = $1) AS had`,
        [ref, userId, cost, reason],
      );
      if (rows[0]?.had) return { charged: false };
      if (rows[0]?.credits == null) throw new ProviderError(SHORT, 402, 'NO_BALANCE');
      return { charged: true, credits: num(rows[0].credits) };
    } catch (err) {
      // The same ref spent by a request that landed a moment earlier: already paid for.
      if (err?.code === '23505') return { charged: false };
      throw err;
    }
  }

  /** Adds to the balance once per `ref`. Returns the new balance, or undefined if that ref was already granted. */
  async function grant(userId, ref, credits, reason) {
    const rows = await q(
      `WITH ins AS (
         INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, $3, $4) ON CONFLICT (ref) DO NOTHING RETURNING delta)
       UPDATE users SET credits = credits + (SELECT delta FROM ins) WHERE id = $2 AND EXISTS (SELECT 1 FROM ins) RETURNING credits`,
      [ref, userId, credits, reason],
    );
    return rows[0] ? num(rows[0].credits) : undefined;
  }

  /** Gives back what a step took, once each. */
  async function release(userId, refs, reason = 'refund') {
    let total = 0;
    for (const r of refs ?? []) {
      const rows = await q(`SELECT delta FROM ledger WHERE ref = $1 AND user_id = $2`, [r, userId]);
      const took = -num(rows[0]?.delta);
      if (took > 0 && (await grant(userId, `refund:${r}`, took, reason)) !== undefined) total += took;
    }
    return total;
  }

  return {
    migrate,
    describe,
    isOwner,
    freeHookLeft,

    /**
     * Sets money aside before work starts, and stops it there, with nothing spent, when there's no room left.
     * Work on a video comes out of that video (`makingRoom`). Without a video it's the director's time, which
     * comes out of the artist's own (`talkingRoom`). On top of that there's what one artist, everybody who hasn't
     * paid (`freeDay`) and the whole studio can use in a day. Returns what was set aside, to give back if the work
     * never happens.
     *
     * Every limit grows with what's been paid, so nobody who paid is turned away on a busy day, and what isn't
     * paid for has a ceiling. What an artist pays for by the second (a bigger size, new footage in a new place)
     * is never held up by any of it. `kind` is what the video would be charged as, if it hasn't been yet.
     */
    async hold(user, projectId, usd, kind) {
      const cost = Math.max(0, Number(usd) || 0);
      const [paid, mine, all] = await Promise.all([paidBefore(user), soldToday(user.id), soldToday()]);
      const day = (paid ? dollars('SPEND_DAY_USD', 15) : dollars('SPEND_DAY_FREE_USD', FREE_MAKING + FREE_TALKING)) + mine * ROOM_SHARE;
      const studio = dollars('SPEND_STUDIO_DAY_USD', 60) + all * ROOM_SHARE;
      let first;
      if (projectId) {
        const project = cleanProject(projectId);
        first = [`video:${user.id}:${project}`, await makingRoom(user, project, kind), "That's all the AI work this video comes with. Everything you have is saved, and you can still cut it, edit it and export it."];
      } else first = [`talk:${user.id}`, await talkingRoom(user.id), 'That’s all the studio time you have for now. Everything you have is saved, and your next video brings more.', 402, 'NO_BALANCE'];
      const full = "The studio's full for today. Everything you have is saved. Try again tomorrow.";
      const limits = [
        first,
        [`day:${user.id}:${today()}`, day, "That's all the studio work for today. Everything you have is saved. Pick it back up tomorrow."],
        ...(paid ? [] : [[`free:${today()}`, await freeDay(), full]]),
        [`studio:${today()}`, studio, full],
      ];
      return setAside(limits, cost);
    },

    /**
     * The same for somebody who isn't signed in yet: so many goes a day from one address, SPEND_GUEST_DAY_USD for
     * all of them together, and never past what a day has for people who haven't paid (`freeDay`). The address is
     * only kept scrambled, and only good for that day.
     */
    async holdGuest(address, usd) {
      const who = (await hashToken(`${today()}:${address || 'somewhere'}`)).slice(0, 24);
      const cost = Math.max(0, Number(usd) || 0);
      const full = 'Sign in to keep going.';
      return setAside(
        [
          [`guest:${today()}:${who}`, GUEST_GOES, full, 429, 'SPEND_LIMIT', 1],
          [`guests:${today()}`, dollars('SPEND_GUEST_DAY_USD', 4), full],
          [`free:${today()}`, await freeDay(), full],
          [`studio:${today()}`, dollars('SPEND_STUDIO_DAY_USD', 60) + (await soldToday()) * ROOM_SHARE, full],
        ],
        cost,
      );
    },

    giveBack,

    /** Something every copy of the server goes by, up or not. */
    flags: {
      async get(name) {
        return (await q(`SELECT 1 AS up FROM flags WHERE name = $1`, [name])).length > 0;
      },
      async set(name, on) {
        await (on ? q(`INSERT INTO flags (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, [name]) : q(`DELETE FROM flags WHERE name = $1`, [name]));
      },
    },

    /**
     * Runs a paid job once per `ref`. Asked for again (a retry, a lost answer, two taps), it hands back
     * the job that's already running. If starting it fails, nothing is kept and it can be tried again.
     */
    async once(ref, user, hold, start) {
      const key = String(ref).slice(0, 300);
      const cutoff = new Date(now() - JOB_STALE_MS).toISOString();
      const won = await q(
        `INSERT INTO jobs (ref, user_id, created_at) VALUES ($1, $2, $3)
         ON CONFLICT (ref) DO UPDATE SET created_at = EXCLUDED.created_at WHERE jobs.result IS NULL AND jobs.created_at < $4 RETURNING ref`,
        [key, user?.id ?? null, new Date(now()).toISOString(), cutoff],
      );
      if (!won[0]) {
        const rows = await q(`SELECT result FROM jobs WHERE ref = $1`, [key]);
        if (rows[0]?.result) return JSON.parse(rows[0].result);
        throw new ProviderError("That one's already being made. Give it a minute.", 409, 'JOB_STARTING');
      }
      let holds = [];
      try {
        holds = await hold();
        const result = await start();
        const kept = JSON.stringify(result);
        // A clip that came back whole is on its way to the app: there's no running job to hand out again.
        if (kept.length > 20_000) await q(`DELETE FROM jobs WHERE ref = $1`, [key]);
        else await q(`UPDATE jobs SET result = $2, holds = $3, job_id = $4 WHERE ref = $1`, [key, kept, JSON.stringify(holds), result?.id ?? null]);
        return result;
      } catch (err) {
        await giveBack(holds);
        await q(`DELETE FROM jobs WHERE ref = $1 AND result IS NULL`, [key]);
        throw err;
      }
    },

    /** A job came back with nothing: what was set aside for it is free again, once. */
    async jobFailed(jobId, userId) {
      const rows = await q(
        `UPDATE jobs j SET holds = NULL FROM (SELECT ref, holds FROM jobs WHERE job_id = $1 AND user_id = $2 AND holds IS NOT NULL FOR UPDATE) was
         WHERE j.ref = was.ref RETURNING was.holds`,
        [String(jobId), userId],
      );
      for (const r of rows) await giveBack(JSON.parse(r.holds ?? '[]'));
    },

    /** How sign-in works on this server, for the app's sign-in screen. Nothing secret. */
    async signInOptions(app) {
      const google = env.GOOGLE_CLIENT_ID || undefined;
      return { email: !!(env.RESEND_API_KEY && env.EMAIL_FROM), google, ...(google && (await bringsBack(app)) ? { sameTab: true } : {}) };
    },

    /** Emails a one-time sign-in link to the app at `appUrl`. */
    async startEmail(input, appUrl) {
      const email = cleanEmail(input?.email);
      if (!email) throw new ProviderError('That email address doesn’t look right.', 400, 'BAD_EMAIL');
      const recent = await q(`SELECT count(*)::int AS n FROM sign_in_links WHERE email = $1 AND created_at > $2`, [email, new Date(now() - 60 * 60 * 1000).toISOString()]);
      if ((recent[0]?.n ?? 0) >= LINKS_PER_HOUR) throw new ProviderError('Too many sign-in emails. Use the last one, or try again in an hour.', 429, 'TOO_MANY');
      const token = newToken();
      await q('INSERT INTO sign_in_links (token_hash, email, expires_at) VALUES ($1, $2, $3)', [await hashToken(token), email, new Date(now() + LINK_MINUTES * 60 * 1000).toISOString()]);
      await sendEmail(email, `${appUrl}/signin?token=${encodeURIComponent(token)}`);
      return { ok: true };
    },

    /** The link was tapped: one use, before it expires. */
    async verifyEmail(input) {
      const hash = await hashToken(String(input?.token ?? ''));
      const rows = await q(
        `UPDATE sign_in_links SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING email`,
        [hash, new Date(now()).toISOString()],
      );
      if (!rows[0]) throw new ProviderError('That sign-in link has expired or was already used. Ask for a new one.', 401, 'LINK_EXPIRED');
      return newSession(await userForEmail(rows[0].email));
    },

    /** Google's sign-in button gave the app an ID token. */
    async google(input) {
      return newSession(await googleUser(input));
    },

    /** The same, when Google brought them back in the same tab: a token for the app to trade in, once, within two minutes. */
    async googleLink(input) {
      const { email } = await googleUser(input);
      const token = newToken();
      await q('INSERT INTO sign_in_links (token_hash, email, expires_at) VALUES ($1, $2, $3)', [await hashToken(token), email, new Date(now() + 2 * MINUTE).toISOString()]);
      return token;
    },

    /** The signed-in artist for a session token, or undefined. */
    async sessionUser(token) {
      if (!token) return undefined;
      const rows = await q(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > $2`,
        [await hashToken(token), new Date(now()).toISOString()],
      );
      return rows[0];
    },

    /** What the director remembers about them, the way the app has it now: both devices' halves are put together there. */
    async remember(user, raw) {
      const memory = cleanMemory(raw);
      await q('UPDATE users SET memory = $1 WHERE id = $2', [JSON.stringify(memory), user.id]);
      return { memory };
    },

    async signOut(token) {
      if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [await hashToken(token)]);
      return { ok: true };
    },

    userBy,

    async setBillingRef(userId, ref) {
      await q('UPDATE users SET billing_ref = $1 WHERE id = $2', [ref, userId]);
    },

    /**
     * Takes back what a payment granted (a refund), once: `reversal:<ref>`. Never takes the balance
     * below zero; what's already spent on videos stays spent.
     */
    async reverse(userId, ref, reason = 'refund') {
      const granted = await q(`SELECT delta FROM ledger WHERE ref = $1 AND user_id = $2`, [ref, userId]);
      const amount = num(granted[0]?.delta);
      if (!(amount > 0)) return undefined;
      const rows = await q(
        `WITH bal AS (SELECT LEAST(credits, $3) AS take FROM users WHERE id = $2),
         ins AS (
           INSERT INTO ledger (ref, user_id, delta, reason) SELECT $1, $2, -take, $4 FROM bal ON CONFLICT (ref) DO NOTHING RETURNING delta)
         UPDATE users SET credits = credits + (SELECT delta FROM ins) WHERE id = $2 AND EXISTS (SELECT 1 FROM ins) RETURNING credits`,
        [`reversal:${ref}`, userId, amount, reason],
      );
      return rows[0] ? num(rows[0].credits) : undefined;
    },

    /** Whether a payment is on the books. */
    async granted(ref) {
      return !!(await q(`SELECT 1 FROM ledger WHERE ref = $1`, [ref]))[0];
    },

    grant,

    /**
     * Charges a video once, for what it is: a `hook`, a whole `video` shot where the artist is, a snippet with
     * no camera (`anime`, or `anime30` for half a minute), or one `switched` into new places. A video that grows
     * pays the difference: a hook that turns into the whole song (all of it, when the hook was the free one), or
     * one shot at home that goes somewhere new. The balance check and the ledger row are one statement, so two
     * requests at once can't both spend the same dollar, and the same video again costs nothing.
     */
    async chargeVideo(userId, projectId, kind) {
      const project = cleanProject(projectId);
      const ref = (what) => `${what}:${userId}:${project}`;
      const now = await standing(userId, project);
      if (DRAWN.includes(kind)) {
        if (now.kind !== 'anime') return { ...(await spend(userId, ref('anime'), PRICES[kind], kind)), kind: 'anime' };
        if (now.paid >= PRICES[kind]) return { charged: false, kind: 'anime' };
        return { ...(await spend(userId, ref('longer'), PRICES[kind] - now.paid, 'longer')), kind: 'anime' };
      }
      if (now.kind === 'video') return { charged: false, kind: 'video' };
      if (kind === 'switched') {
        const made = now.kind === 'real' ? await spend(userId, ref('upgrade'), Math.max(0, PRICES.minute - now.paid), 'upgrade') : await spend(userId, ref('video'), PRICES.minute, 'video');
        return { ...made, kind: 'video' };
      }
      const price = PRICES[kind];
      if (now.kind === 'real') {
        // What's paid for stays paid for, and the free one is free for as long as it's a hook.
        if ((now.free && (kind === 'hook' || now.whole)) || now.paid >= price) return { charged: false, kind: 'real' };
        return { ...(await spend(userId, ref('whole'), price - now.paid, 'whole')), kind: 'real' };
      }
      // The offer: every artist's first hook is free, once. The ledger's unique ref makes "once" hold even
      // when two of them start at the same moment.
      if (kind === 'hook' && freeOffer()) {
        // Both rows in one statement: the free video can't be used up without a video to show for it.
        const free = await q(
          `WITH f AS (INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, 0, 'free') ON CONFLICT (ref) DO NOTHING RETURNING ref)
           INSERT INTO ledger (ref, user_id, delta, reason) SELECT $3, $2, 0, 'real' FROM f ON CONFLICT (ref) DO NOTHING RETURNING ref`,
          [`free:${userId}`, userId, ref('real')],
        );
        if (free[0]) return { charged: false, kind: 'real', free: true };
      }
      return { ...(await spend(userId, ref('real'), price, kind)), kind: 'real' };
    },

    /**
     * Logs what one provider call used and roughly cost, once per ref. Returns true the first time.
     * Without a signed-in artist (the owner's access code) it's logged with no user.
     */
    async meter({ ref, userId, project, provider, units = 0, usd = 0, meta }) {
      const rows = await q(
        `INSERT INTO usage (ref, user_id, project, provider, units, usd, meta) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (ref) DO NOTHING RETURNING ref`,
        [String(ref).slice(0, 300), userId ?? null, project ?? null, provider, Number(units) || 0, Number(usd) || 0, meta ?? null],
      );
      return !!rows[0];
    },

    /** Which file a running upscale is, and whose: what's needed when it fails, stops or comes back. */
    async upscaleJob(jobId, userId) {
      const rows = await q(`SELECT project, meta FROM usage WHERE ref = $1 AND user_id = $2`, [`hold:${jobId}`.slice(0, 300), userId]);
      return rows[0] ? { project: rows[0].project, key: rows[0].meta } : undefined;
    },

    /**
     * Minutes this artist can still spend face to face with their director: a share a day (FACE_MINUTES_FREE,
     * 8, before they've paid for anything and FACE_MINUTES, 40, after), out of what they have in all.
     * FACE_MINUTES_START (3) comes with the account, once, and every dollar they pay brings FACE_MINUTES_PER_USD
     * (1) more, so the time on camera is always paid for by what they make. `spent`: it's all of it that
     * ran out, not only today's.
     */
    async faceMinutesLeft(user) {
      const [paying, paid, room] = await Promise.all([paidBefore(user), paidIn(user.id), talkingRoom(user.id)]);
      const share = Number(paying ? env.FACE_MINUTES || 40 : env.FACE_MINUTES_FREE || 8);
      const all = dollars('FACE_MINUTES_START', FACE_MINUTES.start) + dollars('FACE_MINUTES_PER_USD', FACE_MINUTES.perUsd) * paid;
      const rows = await q(`SELECT coalesce(sum(units) FILTER (WHERE created_at > $2), 0) AS day, coalesce(sum(units), 0) AS ever FROM usage WHERE user_id = $1 AND provider = 'face'`, [user.id, new Date(now() - DAY).toISOString()]);
      const talked = Number((await q(`SELECT usd FROM budgets WHERE key = $1`, [`talk:${user.id}`]))[0]?.usd ?? 0);
      // Chat and storyboards come out of the same room: what's left of it is minutes too.
      const ever = Math.min(all - Number(rows[0]?.ever ?? 0), (room - talked) / TALK_MINUTE_USD);
      return { minutes: Math.max(0, Math.floor(Math.min(share - Number(rows[0]?.day ?? 0), ever) * 10) / 10), spent: ever < 1 };
    },

    /**
     * A call ended, says the app: it counts for that, never more than it was counted for. That's only
     * until the next call, when the service's own clock settles it (settleFaces).
     */
    async endFace(ref, userId, seconds) {
      const minutes = Math.max(0.1, Math.min(120, seconds / 60));
      const rows = await q(
        `WITH was AS (SELECT ref, units, usd FROM usage WHERE ref = $1 AND provider = 'face' AND user_id IS NOT DISTINCT FROM $3 AND meta IS DISTINCT FROM 'settled' FOR UPDATE)
         UPDATE usage u SET meta = coalesce(u.meta, u.units::text), usd = was.usd * LEAST(was.units, $2) / GREATEST(was.units, 0.01), units = LEAST(was.units, $2)
         FROM was WHERE u.ref = was.ref RETURNING was.usd - u.usd AS back, u.created_at`,
        [ref, minutes, userId ?? null],
      );
      await squareUp(userId, rows[0]);
    },

    /**
     * Today's calls, by the service's own count instead of the browser's. `ran(callId)` gives seconds, or
     * `live` while it's still going, or undefined when it can't say (then the app's word stands).
     */
    async settleFaces(user, ran) {
      const rows = await q(`SELECT ref, units, usd, meta FROM usage WHERE user_id = $1 AND provider = 'face' AND meta IS DISTINCT FROM 'settled' AND created_at > $2 ORDER BY created_at DESC LIMIT 6`, [user.id, new Date(now() - DAY).toISOString()]);
      await Promise.all(
        rows.map(async (r) => {
          const held = Number(r.meta ?? r.units);
          const took = await ran(r.ref.replace(/^face:/, '')).catch(() => undefined);
          if (!took) return;
          const minutes = took.live ? held : Math.max(0.1, took.seconds / 60);
          const rate = Number(r.units) > 0 ? Number(r.usd) / Number(r.units) : 0;
          const done = await q(
            `WITH was AS (SELECT ref, usd FROM usage WHERE ref = $1 AND meta IS DISTINCT FROM 'settled' FOR UPDATE)
             UPDATE usage u SET units = $2, usd = $3, meta = $4 FROM was WHERE u.ref = was.ref RETURNING was.usd - u.usd AS back, u.created_at`,
            [r.ref, minutes, minutes * rate, took.live ? String(held) : 'settled'],
          );
          await squareUp(user.id, done[0]);
        }),
      );
    },

    /** Switched seconds counted for a video so far. */
    async switchedSeconds(userId, projectId) {
      const rows = await q(`SELECT coalesce(sum(units), 0) AS s FROM usage WHERE user_id = $1 AND project = $2 AND provider = 'switch'`, [userId, cleanProject(projectId)]);
      return Math.round(Number(rows[0]?.s ?? 0) * 10) / 10;
    },

    /**
     * One shot is about to go through the switch. Its seconds count toward the video's switched
     * minutes once (`key` is the shot, so a redo or a retry of it counts nothing more). When the
     * total starts a new minute, that minute is paid for first; without it, nothing starts.
     */
    async chargeSwitch(userId, projectId, seconds, key, cost = 0) {
      const project = cleanProject(projectId);
      const secs = Math.max(0, Math.min(600, Number(seconds) || 0));
      const ref = `switchsec:${userId}:${project}:${String(key ?? '').replace(/[^\w:.-]/g, '').slice(0, 160)}`;
      const seen = await q(`SELECT 1 FROM usage WHERE ref = $1`, [ref]);
      if (seen[0]) return { charged: false, counted: false };
      const total = (await this.switchedSeconds(userId, project)) + secs;
      const minutes = minutesOf(total);
      const extra = [];
      for (let k = 2; k <= minutes; k++) extra.push(`switchmin:${userId}:${project}:${k}`);
      const owned = extra.length ? await q(`SELECT ref FROM ledger WHERE ref = ANY($1::text[])`, [extra]) : [];
      const missing = extra.filter((r) => !owned.some((o) => o.ref === r));
      if (missing.length) {
        const me = await userBy('id', userId);
        const more = missing.length * PRICES.minute;
        if (num(me?.credits) < more) throw new ProviderError(`This video's footage in new places runs past ${minutes - 1} ${minutes === 2 ? 'minute' : 'minutes'}: that's ${usd(more)} more.`, 402, 'NO_BALANCE');
        for (const r of missing) await spend(userId, r, PRICES.minute, 'switch minute');
      }
      await this.meter({ ref, userId, project, provider: 'switch', units: secs, usd: cost });
      return { charged: missing.length > 0, counted: true, minutes };
    },

    /**
     * What a video costs and what's been paid, from this server's ledger: the one price the app
     * shows. `kind` and `seconds` describe the video as it is now.
     */
    async quote(user, projectId, input = {}) {
      const project = cleanProject(projectId);
      const now = await standing(user.id, project);
      const want = ['hook', 'video', 'switched', ...DRAWN].includes(input.kind) ? input.kind : 'video';
      const used = await this.switchedSeconds(user.id, project);
      // `seconds` is the switched footage as planned; `adding` is what's about to be switched again
      // (a new background on a scene), which counts on top of what's been switched already.
      const planned = Math.max(used + Math.max(0, Number(input.adding) || 0), Math.max(0, Number(input.seconds) || 0));
      const home = want === 'hook' || want === 'video';
      const free = now.kind ? home && now.free && (want === 'hook' || now.whole) : want === 'hook' && (await freeHookLeft(user));
      const more = (minutesOf(planned) - 1) * PRICES.minute;
      let due;
      if (DRAWN.includes(want)) due = now.kind === 'anime' ? Math.max(0, PRICES[want] - now.paid) : PRICES[want];
      else if (home) due = now.kind === 'video' || free ? 0 : Math.max(0, PRICES[want] - now.paid);
      else if (now.kind === 'video') due = Math.max(0, minutesOf(planned) - 1 - now.minutes) * PRICES.minute;
      else due = Math.max(0, PRICES.minute - now.paid) + more;
      // What a bigger size and max detail would add for this much finished video, by the same count the
      // charge goes by. Both come back whichever is picked, so every choice can say its price.
      const finished = Math.max(0, Math.min(MAX_FINISHED_SECONDS * 4, Number(input.finished) || 60));
      const count = await sizeCount(user.id, project);
      const size = count.size.due(finished) * PRICES.size;
      const detail = count.detail.due(finished) * PRICES.detail;
      const extras = Number(input.factor) > 1 ? size + (input.look === 'detail' ? detail : 0) : 0;
      // `free`: the free one is still the free one after its first paid step, so it keeps saying so.
      return { kind: now.kind, free, paid: now.paid, due, extras, size, detail, switchedSeconds: used, balance: num(user.credits) };
    },

    /**
     * One file is about to go to 1440p or 4K: counts its finished seconds and takes what they cost, all or
     * none. The seconds go in before the sum is done, so two files at once can't both be the last to fit. `key` is the job's name: the same one again counts nothing more.
     */
    async countUpscale(user, projectId, { key, seconds, detail = false, usd = 0 }) {
      const project = cleanProject(projectId);
      const secs = Math.max(5, Math.min(MAX_FINISHED_SECONDS, Number(seconds) || 0));
      const ref = `upscale:${user.id}:${project}:${key}`;
      const fresh = await this.meter({ ref, userId: user.id, project, provider: 'upscale', units: secs, usd });
      if (!fresh) return;
      if (detail) await this.meter({ ref: `${ref}:detail`, userId: user.id, project, provider: 'detail', units: secs });
      const count = await sizeCount(user.id, project);
      const wants = [count.size, count.detail].flatMap((part) => Array.from({ length: part.due() }, (_, i) => ({ ref: `${part.prefix}m${part.all.length + i + 1}`, price: part.price })));
      const took = [];
      try {
        // The balance first, then what's been taken since: another file in the same export may have just paid.
        const balance = wants.length ? num((await userBy('id', user.id))?.credits) : 0;
        const had = wants.length ? (await q(`SELECT ref FROM ledger WHERE ref = ANY($1::text[])`, [wants.map((w) => w.ref)])).map((r) => r.ref) : [];
        if (balance < wants.reduce((sum, w) => sum + (had.includes(w.ref) ? 0 : w.price), 0)) throw new ProviderError(SHORT, 402, 'NO_BALANCE');
        for (const w of wants) if ((await spend(user.id, w.ref, w.price, w.ref.split(':')[0])).charged) took.push(w.ref);
      } catch (err) {
        await q(`DELETE FROM usage WHERE ref = ANY($1::text[])`, [[ref, `${ref}:detail`]]);
        await release(user.id, took, 'not enough for all of it');
        throw err;
      }
    },

    /** That file never got made: its seconds come off, and what nothing else is using comes back. */
    async uncountUpscale(userId, projectId, key) {
      const project = cleanProject(projectId);
      const ref = `upscale:${userId}:${project}:${key}`;
      const gone = await q(`DELETE FROM usage WHERE ref = ANY($1::text[]) AND user_id = $2 RETURNING ref`, [[ref, `${ref}:detail`], userId]);
      return gone.length ? giveBackSpare(userId, project, 'upscale not made') : 0;
    },

    /** The finished file runs longer than what was counted: the count goes up to it, never down. */
    async stretchUpscale(userId, projectId, key, seconds) {
      const ref = `upscale:${userId}:${cleanProject(projectId)}:${key}`;
      const secs = Math.min(24 * 3600, Number(seconds) || 0);
      await q(`UPDATE usage SET units = $2, usd = CASE WHEN units > 0 THEN usd * $2 / units ELSE usd END WHERE ref = ANY($1::text[]) AND user_id = $3 AND units < $2`, [[ref, `${ref}:detail`], Math.round(secs), userId]);
    },

    release,
  };
}

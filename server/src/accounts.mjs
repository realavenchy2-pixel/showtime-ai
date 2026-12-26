// Artists' accounts and credits, on Postgres (Neon through Vercel Storage, DATABASE_URL).
//
// Sign-in has no passwords: a link by email (sent with Resend, RESEND_API_KEY and EMAIL_FROM) or
// Google (a Google ID token checked against GOOGLE_CLIENT_ID). Either one gives a session token the
// app keeps; only its hash is stored here.
//
// Credits live on this server, never in the app. Every change goes through the ledger, whose
// `ref` is unique: a Stripe payment can only grant once, and a video is only charged
// once, however many times the same request arrives.

import { ProviderError } from './beeble.mjs';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 60;
const LINK_MINUTES = 20;
const LINKS_PER_HOUR = 5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

/**
 * What a video costs. Shot where the artist is (no switch): half a credit, the first one free.
 * Switched: 1 credit for each started minute of switched footage, so a 30-second snippet is 1
 * credit and a full 3-minute song is 3. The first minute is the video's own credit; each further
 * minute is charged as the switch reaches it. The app shows the same rules (src/engine/pricing.ts).
 */
export const VIDEO_CREDITS = 1;
export const REAL_VIDEO_CREDITS = 0.5;
/** An anime snippet, up to 30 seconds, redos included. Never the free one: every second of it is made. */
export const ANIME_CREDITS = 0.5;
export const SWITCH_SECONDS_PER_CREDIT = 60;

/**
 * 1440p and 4K are finished by a service that bills every second it makes, in every shape. So a credit
 * covers finished time, not a video: ten minutes at either size, every shape and touch-up counted. Max
 * detail costs three times as much to make, so on top of that a credit covers three minutes of it.
 * Premium comes with ten minutes of the bigger sizes a month.
 */
export const SIZE_SECONDS_PER_CREDIT = 600;
export const DETAIL_SECONDS_PER_CREDIT = 180;
export const PREMIUM_SIZE_SECONDS = 600;
/** The longest one file can be, for the bigger sizes. */
export const MAX_FINISHED_SECONDS = 600;

/** Started minutes of switched footage, at least one. */
export function switchCredits(seconds) {
  return Math.max(1, Math.ceil(Number(seconds || 0) / SWITCH_SECONDS_PER_CREDIT - 1e-6));
}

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
];

/** A job that was asked for and never answered (the server stopped in the middle) can be asked for again after this. */
const JOB_STALE_MS = 5 * 60 * 1000;
/** Of the studio's day, what artists who haven't paid yet can use up, so there's always room for the ones who have. */
const FREE_SHARE = 2 / 3;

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

/** What the app is told about an artist: never ids or payment details. */
export function publicUser(u) {
  return { email: u.email ?? undefined, plan: u.plan === 'none' ? undefined : u.plan, credits: num(u.credits) };
}

/**
 * @param {{ sql: (text: string, params?: unknown[]) => Promise<any[]>, env: Record<string, string | undefined>, fetch?: typeof fetch, now?: () => number }} cfg
 */
export function createAccounts(cfg) {
  const { sql, env } = cfg;
  const doFetch = cfg.fetch ?? fetch;
  const now = cfg.now ?? (() => Date.now());
  const ownerEmails = new Set((env.OWNER_EMAILS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  /** The free first video is on unless FREE_FIRST_VIDEO is "off". */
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

  const isOwner = (user) => !!user?.email && ownerEmails.has(user.email.toLowerCase());

  async function freeVideoLeft(user) {
    if (!freeOffer()) return false;
    const rows = await q(`SELECT 1 FROM ledger WHERE ref = $1 LIMIT 1`, [`free:${user.id}`]);
    return !rows[0];
  }

  /**
   * An artist as the app sees them, the same from every door: signing in, coming back, asking what the
   * studio can do. The app prices a video from this, so it has to be whole the first time.
   */
  async function describe(user) {
    return { ...publicUser(user), freeVideo: await freeVideoLeft(user), ...(isOwner(user) ? { owner: true } : {}) };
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

  /** Premium's own minutes that are still there this month. */
  async function planSeconds(user) {
    if (user.plan !== 'Premium') return 0;
    const month = `${today().slice(0, 7)}-01T00:00:00.000Z`;
    const rows = await q(`SELECT coalesce(sum(units), 0) AS s FROM usage WHERE user_id = $1 AND provider = 'upscale' AND meta = 'plan' AND created_at >= $2`, [user.id, month]);
    return Math.max(0, PREMIUM_SIZE_SECONDS - Number(rows[0]?.s ?? 0));
  }

  /**
   * How a video stands on its bigger sizes: for each part, the seconds made so far, the credits that
   * covers and what's been taken. The price, the charge and the money back all go by this one count.
   */
  async function sizeCount(userId, project) {
    const rows = await q(`SELECT provider, coalesce(sum(units), 0) AS s FROM usage WHERE user_id = $1 AND project = $2 AND provider IN ('upscale', 'detail') AND meta IS DISTINCT FROM 'plan' GROUP BY provider`, [userId, project]);
    const part = async (provider, per) => {
      const prefix = `${provider}:${userId}:${project}:`;
      const seconds = Number(rows.find((r) => r.provider === provider)?.s ?? 0);
      const { all, held } = await blocks(userId, prefix);
      return { prefix, seconds, all, held, due: (more = 0) => Math.max(0, Math.ceil((seconds + more) / per - 1e-6) - held.length) };
    };
    return { size: await part('upscale', SIZE_SECONDS_PER_CREDIT), detail: await part('detail', DETAIL_SECONDS_PER_CREDIT) };
  }

  /** Gives back every credit on this video's bigger sizes that nothing it has made is using. */
  async function giveBackSpare(userId, project, reason) {
    let total = 0;
    const count = await sizeCount(userId, project);
    for (const [part, per] of [[count.size, SIZE_SECONDS_PER_CREDIT], [count.detail, DETAIL_SECONDS_PER_CREDIT]]) {
      const needed = Math.ceil(part.seconds / per - 1e-6);
      total += await release(userId, part.held.slice(needed), reason);
    }
    return total;
  }

  async function giveBack(holds) {
    for (const [key, usd] of holds) if (usd) await q(`UPDATE budgets SET usd = GREATEST(0, usd - $2) WHERE key = $1`, [key, usd]);
  }

  /** A call turned out shorter (or longer) than what was set aside for it. */
  async function squareUp(userId, row) {
    const back = Number(row?.back ?? 0);
    if (userId && back) await giveBack([[`day:${userId}:${dayOf(row.created_at)}`, back], [`studio:${dayOf(row.created_at)}`, back]]);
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
   * Spends credits once per `ref`. The balance check and the ledger row are one statement, so two
   * requests at once can't both spend the same credit, and the same ref twice costs nothing.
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
      if (rows[0]?.credits == null) throw new ProviderError('You’re out of credits. Get more to finish this.', 402, 'NO_CREDITS');
      return { charged: true, credits: num(rows[0].credits) };
    } catch (err) {
      // The same ref spent by a request that landed a moment earlier: already paid for.
      if (err?.code === '23505') return { charged: false };
      throw err;
    }
  }

  /** Adds credits once per `ref`. Returns the new balance, or undefined if that ref was already granted. */
  async function grant(userId, ref, credits, reason) {
    const rows = await q(
      `WITH ins AS (
         INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, $3, $4) ON CONFLICT (ref) DO NOTHING RETURNING delta)
       UPDATE users SET credits = credits + (SELECT delta FROM ins) WHERE id = $2 AND EXISTS (SELECT 1 FROM ins) RETURNING credits`,
      [ref, userId, credits, reason],
    );
    return rows[0] ? num(rows[0].credits) : undefined;
  }

  /** Gives back credits a step took, once each. */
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
    freeVideoLeft,

    /**
     * Sets money aside before work starts: for this video, for this artist today and for the whole
     * studio today. Any of the three that's used up stops it there, with nothing spent. Returns what was
     * set aside, to give back if the work never happens. It's for work that costs us and not the artist;
     * what they pay for with credits (a bigger size, new switched footage) is never held up by it.
     */
    async hold(user, projectId, usd) {
      const cost = Math.max(0, Number(usd) || 0);
      const paid = await paidBefore(user);
      const limits = [
        ...(projectId ? [[`video:${user.id}:${cleanProject(projectId)}`, paid ? dollars('SPEND_PROJECT_USD', 12) : dollars('SPEND_PROJECT_FREE_USD', 6), "That's all the AI work this video comes with. Everything you have is saved, and you can still cut it, edit it and export it."]] : []),
        [`day:${user.id}:${today()}`, paid ? dollars('SPEND_DAY_USD', 25) : dollars('SPEND_DAY_FREE_USD', 8), "That's all the studio work for today. Everything you have is saved. Pick it back up tomorrow."],
        [`studio:${today()}`, Math.round(dollars('SPEND_STUDIO_DAY_USD', 60) * (paid ? 1 : FREE_SHARE) * 100) / 100, "The studio's full for today. Everything you have is saved. Try again tomorrow."],
      ];
      const holds = [];
      for (const [key, limit, message] of limits) {
        const rows = await q(
          `INSERT INTO budgets (key, usd) SELECT $1, $2 WHERE $2::numeric <= $3::numeric
           ON CONFLICT (key) DO UPDATE SET usd = budgets.usd + EXCLUDED.usd WHERE budgets.usd + EXCLUDED.usd <= $3::numeric RETURNING usd`,
          [key, cost, limit],
        );
        if (!rows[0]) {
          await giveBack(holds);
          throw new ProviderError(message, 429, 'SPEND_LIMIT');
        }
        holds.push([key, cost]);
      }
      return holds;
    },

    giveBack,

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
    signInOptions() {
      return { email: !!(env.RESEND_API_KEY && env.EMAIL_FROM), google: env.GOOGLE_CLIENT_ID || undefined };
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

    /** Google's sign-in button gave the app an ID token: Google checks it, this server checks it's for this app. */
    async google(input) {
      if (!env.GOOGLE_CLIENT_ID) throw new ProviderError('Google sign-in is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const res = await doFetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(String(input?.credential ?? ''))}`);
      const info = await res.json().catch(() => undefined);
      const fresh = Number(info?.exp) * 1000 > now();
      const issuer = ['accounts.google.com', 'https://accounts.google.com'].includes(info?.iss);
      const email = cleanEmail(info?.email);
      if (!res.ok || info?.aud !== env.GOOGLE_CLIENT_ID || !issuer || !fresh || String(info?.email_verified) !== 'true' || !email || !info?.sub)
        throw new ProviderError('Google sign-in didn’t go through. Try again.', 401, 'GOOGLE_FAILED');
      return newSession(await userForEmail(email, String(info.sub)));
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

    async signOut(token) {
      if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [await hashToken(token)]);
      return { ok: true };
    },

    userBy,

    async setBillingRef(userId, ref) {
      await q('UPDATE users SET billing_ref = $1 WHERE id = $2', [ref, userId]);
    },

    async setPlan(userId, plan) {
      await q('UPDATE users SET plan = $1 WHERE id = $2', [plan || 'none', userId]);
    },

    /**
     * Takes back what a payment granted (a refund), once: `reversal:<ref>`. Never takes the balance
     * below zero; credits already spent on videos stay spent.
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

    /** Whether a payment's credits are on the books. */
    async granted(ref) {
      return !!(await q(`SELECT 1 FROM ledger WHERE ref = $1`, [ref]))[0];
    },

    grant,

    /**
     * Charges a video once: `video:<project>` for a switched one, `real:<project>` for one shot where
     * the artist is, `anime:<project>` for an anime snippet. The balance check and the ledger row are one statement, so two requests at
     * once can't both spend the same credit, and a second charge for the same video costs nothing.
     */
    async chargeVideo(userId, projectId, real, anime = false) {
      const project = cleanProject(projectId);
      if (anime) return { ...(await spend(userId, `anime:${userId}:${project}`, ANIME_CREDITS, 'anime')), kind: 'anime' };
      const owned = await q(`SELECT ref, delta FROM ledger WHERE user_id = $1 AND ref IN ($2, $3, $4)`, [userId, `video:${userId}:${project}`, `real:${userId}:${project}`, `upgrade:${userId}:${project}`]);
      const has = (prefix) => owned.find((r) => r.ref.startsWith(prefix));
      if (has('video:') || has('upgrade:')) return { charged: false, kind: 'video' };
      if (has('real:')) {
        if (real) return { charged: false, kind: 'real' };
        // Shot where they are, then a scene goes to the switch: it becomes a switched video, and
        // pays the difference (all of it if it was the free one).
        const paid = -num(has('real:').delta);
        const result = await spend(userId, `upgrade:${userId}:${project}`, Math.max(0, VIDEO_CREDITS - paid), 'upgrade');
        return { ...result, kind: 'video' };
      }
      const kind = real ? 'real' : 'video';
      // The offer: every artist's first video shot where they are (no switch) is free, once. The
      // ledger's unique ref makes "once" hold even when two videos start at the same moment.
      if (real && freeOffer()) {
        // Both rows in one statement: the free video can't be used up without a video to show for it.
        const free = await q(
          `WITH f AS (INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, 0, 'free') ON CONFLICT (ref) DO NOTHING RETURNING ref)
           INSERT INTO ledger (ref, user_id, delta, reason) SELECT $3, $2, 0, 'real' FROM f ON CONFLICT (ref) DO NOTHING RETURNING ref`,
          [`free:${userId}`, userId, `real:${userId}:${project}`],
        );
        if (free[0]) return { charged: false, kind, free: true };
      }
      const result = await spend(userId, `${kind}:${userId}:${project}`, real ? REAL_VIDEO_CREDITS : VIDEO_CREDITS, kind);
      return { ...result, kind };
    },

    /**
     * The light AI steps (song read, director, walkaround, take checks): for an artist who has paid
     * for something, who still has the free video to make, or while working on the free video itself.
     */
    async canUseStudio(user, projectId) {
      if (num(user.credits) > 0) return true;
      const paid = await q(`SELECT 1 FROM ledger WHERE user_id = $1 AND delta <> 0 LIMIT 1`, [user.id]);
      if (paid[0]) return true;
      if (await freeVideoLeft(user)) return true;
      if (!projectId) return false;
      const free = await q(`SELECT 1 FROM ledger WHERE ref = $1 AND delta = 0 LIMIT 1`, [`real:${user.id}:${cleanProject(projectId)}`]);
      return !!free[0];
    },

    /**
     * A few looks a day at something that's normally for artists with credits: `most` of them, then it's no.
     * Somebody who's out can still see their next storyboard before they decide.
     */
    async taste(user, what, most) {
      const rows = await q(
        `INSERT INTO budgets (key, usd) VALUES ($1, 1) ON CONFLICT (key) DO UPDATE SET usd = budgets.usd + 1 WHERE budgets.usd + 1 <= $2::numeric RETURNING usd`,
        [`taste:${what}:${user.id}:${today()}`, most],
      );
      return !!rows[0];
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
     * Minutes this artist can still spend face to face with their director in the last day's window:
     * FACE_MINUTES_FREE (8) before they've paid for anything, FACE_MINUTES (40) after.
     */
    async faceMinutesLeft(user) {
      const paid = await paidBefore(user);
      const cap = Number(paid ? env.FACE_MINUTES || 40 : env.FACE_MINUTES_FREE || 8);
      const rows = await q(`SELECT coalesce(sum(units), 0) AS s FROM usage WHERE user_id = $1 AND provider = 'face' AND created_at > $2`, [user.id, new Date(now() - DAY).toISOString()]);
      return Math.max(0, Math.floor((cap - Number(rows[0]?.s ?? 0)) * 10) / 10);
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
     * total starts a new minute, that minute's credit is taken first; without it, nothing starts.
     */
    async chargeSwitch(userId, projectId, seconds, key, usd = 0) {
      const project = cleanProject(projectId);
      const secs = Math.max(0, Math.min(600, Number(seconds) || 0));
      const ref = `switchsec:${userId}:${project}:${String(key ?? '').replace(/[^\w:.-]/g, '').slice(0, 160)}`;
      const seen = await q(`SELECT 1 FROM usage WHERE ref = $1`, [ref]);
      if (seen[0]) return { charged: false, counted: false };
      const total = (await this.switchedSeconds(userId, project)) + secs;
      const minutes = switchCredits(total);
      const extra = [];
      for (let k = 2; k <= minutes; k++) extra.push(`switchmin:${userId}:${project}:${k}`);
      const owned = extra.length ? await q(`SELECT ref FROM ledger WHERE ref = ANY($1::text[])`, [extra]) : [];
      const missing = extra.filter((r) => !owned.some((o) => o.ref === r));
      if (missing.length) {
        const me = await userBy('id', userId);
        if (num(me?.credits) < missing.length) throw new ProviderError(`This video's switched footage runs past ${minutes - 1} ${minutes === 2 ? 'minute' : 'minutes'}: it needs ${missing.length} more ${missing.length === 1 ? 'credit' : 'credits'}.`, 402, 'NO_CREDITS');
        for (const r of missing) await spend(userId, r, 1, 'switch minute');
      }
      await this.meter({ ref, userId, project, provider: 'switch', units: secs, usd });
      return { charged: missing.length > 0, counted: true, minutes };
    },

    /**
     * What a video costs and what's been paid, from this server's ledger: the one price the app
     * shows. `real` and `seconds` describe the video as planned now.
     */
    async quote(user, projectId, input = {}) {
      const project = cleanProject(projectId);
      // What the video itself has cost (sizes and detail are extras, paid on their own).
      const own = ['real', 'video', 'upgrade', 'switchmin', 'anime'].map((kind) => `${kind}:${user.id}:${project}`);
      const rows = await q(`SELECT ref, delta FROM ledger WHERE user_id = $1 AND (ref = ANY($2::text[]) OR starts_with(ref, $3))`, [user.id, own, `${own[3]}:`]);
      const videoRefs = rows;
      const paid = Math.max(0, -videoRefs.reduce((sum, r) => sum + num(r.delta), 0));
      const anime = input.anime === true;
      const kind = anime
        ? rows.some((r) => r.ref.startsWith('anime:')) ? 'anime' : null
        : rows.some((r) => r.ref.startsWith('video:') || r.ref.startsWith('upgrade:')) ? 'video' : rows.some((r) => r.ref.startsWith('real:')) ? 'real' : null;
      const real = input.real === true && !anime;
      const used = await this.switchedSeconds(user.id, project);
      // `seconds` is the switched footage as planned; `adding` is what's about to be switched again
      // (a new background on a scene), which counts on top of what's been switched already.
      const planned = Math.max(used + Math.max(0, Number(input.adding) || 0), Math.max(0, Number(input.seconds) || 0));
      const freeLeft = await freeVideoLeft(user);
      const minutesPaid = rows.filter((r) => r.ref.startsWith('switchmin:')).length;
      let due;
      if (anime) due = kind ? 0 : ANIME_CREDITS;
      else if (real) due = kind ? 0 : freeLeft ? 0 : REAL_VIDEO_CREDITS;
      else if (!kind) due = switchCredits(planned);
      else if (kind === 'real') due = Math.max(0, VIDEO_CREDITS - paid) + Math.max(0, switchCredits(planned) - 1);
      else due = Math.max(0, switchCredits(planned) - 1 - minutesPaid);
      // What a bigger size and max detail would add for this much finished video, by the same count the
      // charge goes by. Both come back whichever is picked, so every choice can say its price.
      const more = Math.max(0, Math.min(MAX_FINISHED_SECONDS * 4, Number(input.finished) || 60));
      const count = await sizeCount(user.id, project);
      const size = more <= (await planSeconds(user)) ? 0 : count.size.due(more);
      const detail = count.detail.due(more);
      const extras = Number(input.factor) > 1 ? size + (input.look === 'detail' ? detail : 0) : 0;
      // The free one is still the free one after its first paid step, so it keeps saying so.
      const free = real && (kind ? kind === 'real' && paid === 0 : freeLeft);
      return { kind, free, paid, due, extras, size, detail, switchedSeconds: used, credits: num(user.credits) };
    },

    /**
     * One file is about to go to 1440p or 4K: counts its finished seconds and takes the credits they
     * need, all or none. The seconds go in before the sum is done, so two files at once can't both be
     * the last to fit. `key` is the job's name: the same one again counts nothing more.
     * Returns how many credits it took, so the caller knows if it's paid for or on the house.
     */
    async countUpscale(user, projectId, { key, seconds, detail = false, usd = 0 }) {
      const project = cleanProject(projectId);
      const secs = Math.max(5, Math.min(MAX_FINISHED_SECONDS, Number(seconds) || 0));
      const ref = `upscale:${user.id}:${project}:${key}`;
      const onPlan = (await planSeconds(user)) >= secs;
      const fresh = await this.meter({ ref, userId: user.id, project, provider: 'upscale', units: secs, usd, meta: onPlan ? 'plan' : undefined });
      if (!fresh) return;
      if (detail) await this.meter({ ref: `${ref}:detail`, userId: user.id, project, provider: 'detail', units: secs });
      const count = await sizeCount(user.id, project);
      const wants = [count.size, count.detail].flatMap((part) => Array.from({ length: part.due() }, (_, i) => `${part.prefix}m${part.all.length + i + 1}`));
      const took = [];
      try {
        // The balance first, then what's been taken since: another file in the same export may have just paid.
        const balance = wants.length ? num((await userBy('id', user.id))?.credits) : 0;
        const had = wants.length ? await q(`SELECT ref FROM ledger WHERE ref = ANY($1::text[])`, [wants]) : [];
        if (balance < wants.length - had.length) throw new ProviderError('You’re out of credits. Get more to finish this.', 402, 'NO_CREDITS');
        for (const r of wants) if ((await spend(user.id, r, 1, r.split(':')[0])).charged) took.push(r);
      } catch (err) {
        await q(`DELETE FROM usage WHERE ref = ANY($1::text[])`, [[ref, `${ref}:detail`]]);
        await release(user.id, took, 'not enough for all of it');
        throw err;
      }
    },

    /** That file never got made: its seconds come off, and so does any credit nothing else is using. */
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

    /** Whether this artist has paid for anything yet: the light AI steps (song read, director) need that much. */
    async hasPaid(user) {
      if (num(user.credits) > 0) return true;
      const rows = await q(`SELECT 1 FROM ledger WHERE user_id = $1 LIMIT 1`, [user.id]);
      return !!rows[0];
    },
  };
}

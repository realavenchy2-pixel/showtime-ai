// Artists' accounts and credits, on Postgres (Neon through Vercel Storage, DATABASE_URL).
//
// Sign-in has no passwords: a link by email (sent with Resend, RESEND_API_KEY and EMAIL_FROM) or
// Google (a Google ID token checked against GOOGLE_CLIENT_ID). Either one gives a session token the
// app keeps; only its hash is stored here.
//
// Credits live on this server, never in the app. Every change goes through the ledger, whose
// `ref` is unique: a Whop payment can only grant once, and a video is only charged
// once, however many times the same request arrives.

import { ProviderError } from './beeble.mjs';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 60;
const LINK_MINUTES = 20;
const LINKS_PER_HOUR = 5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

/** What a video costs: one credit, half when it's shot where the artist is (no switch). */
export const VIDEO_CREDITS = 1;
export const REAL_VIDEO_CREDITS = 0.5;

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
  // The artist's Whop membership, for the Manage subscription link.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS billing_ref text`,
];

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
    return { session: token, user: publicUser(user) };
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

  return {
    migrate,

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

    /** Adds credits once per `ref`. Returns the new balance, or undefined if that ref was already granted. */
    async grant(userId, ref, credits, reason) {
      const rows = await q(
        `WITH ins AS (
           INSERT INTO ledger (ref, user_id, delta, reason) VALUES ($1, $2, $3, $4) ON CONFLICT (ref) DO NOTHING RETURNING delta)
         UPDATE users SET credits = credits + (SELECT delta FROM ins) WHERE id = $2 AND EXISTS (SELECT 1 FROM ins) RETURNING credits`,
        [ref, userId, credits, reason],
      );
      return rows[0] ? num(rows[0].credits) : undefined;
    },

    /**
     * Charges a video once: `video:<project>` for a switched one, `real:<project>` for one shot where
     * the artist is. The balance check and the ledger row are one statement, so two requests at
     * once can't both spend the same credit, and a second charge for the same video costs nothing.
     */
    async chargeVideo(userId, projectId, real) {
      const project = cleanProject(projectId);
      const owned = await q(`SELECT ref FROM ledger WHERE user_id = $1 AND ref IN ($2, $3)`, [userId, `video:${userId}:${project}`, `real:${userId}:${project}`]);
      if (owned[0]) return { charged: false, kind: owned[0].ref.startsWith('real:') ? 'real' : 'video' };
      const kind = real ? 'real' : 'video';
      // The offer: every artist's first video shot where they are (no switch) is free, once. The
      // ledger's unique ref makes "once" hold even when two videos start at the same moment.
      if (real && freeOffer()) {
        const free = await spend(userId, `free:${userId}`, 0, 'free');
        if (free.charged) {
          await spend(userId, `real:${userId}:${project}`, 0, 'real');
          return { charged: false, kind, free: true };
        }
      }
      const result = await spend(userId, `${kind}:${userId}:${project}`, real ? REAL_VIDEO_CREDITS : VIDEO_CREDITS, kind);
      return { ...result, kind };
    },

    /** Whether the artist's free first video (shot where they are, no switch) is still there to use. */
    async freeVideoLeft(user) {
      if (!freeOffer()) return false;
      const rows = await q(`SELECT 1 FROM ledger WHERE ref = $1 LIMIT 1`, [`free:${user.id}`]);
      return !rows[0];
    },

    /**
     * The light AI steps (song read, director, walkaround, take checks): for an artist who has paid
     * for something, who still has the free video to make, or while working on the free video itself.
     */
    async canUseStudio(user, projectId) {
      if (num(user.credits) > 0) return true;
      const paid = await q(`SELECT 1 FROM ledger WHERE user_id = $1 AND delta <> 0 LIMIT 1`, [user.id]);
      if (paid[0]) return true;
      if (await this.freeVideoLeft(user)) return true;
      if (!projectId) return false;
      const free = await q(`SELECT 1 FROM ledger WHERE ref = $1 AND delta = 0 LIMIT 1`, [`real:${user.id}:${cleanProject(projectId)}`]);
      return !!free[0];
    },

    /**
     * The extras on an export that finishes on this server: 1 credit the first time a video goes
     * to each bigger size (none on Premium), and 1 for max detail on every export that asks for it.
     */
    async chargeUpscale(user, projectId, input) {
      const project = cleanProject(projectId);
      const factor = Math.max(1, Math.min(4, Math.round(Number(input?.factor) || 1)));
      const exportId = String(input?.exportId ?? '').replace(/[^\w-]/g, '').slice(0, 60) || crypto.randomUUID();
      if (user.plan !== 'Premium') await spend(user.id, `upscale:${user.id}:${project}:${factor}`, 1, 'upscale');
      if (input?.look === 'detail') await spend(user.id, `detail:${user.id}:${project}:${exportId}`, 1, 'detail');
    },

    /** Whether this artist has paid for anything yet: the light AI steps (song read, director) need that much. */
    async hasPaid(user) {
      if (num(user.credits) > 0) return true;
      const rows = await q(`SELECT 1 FROM ledger WHERE user_id = $1 LIMIT 1`, [user.id]);
      return !!rows[0];
    },
  };
}

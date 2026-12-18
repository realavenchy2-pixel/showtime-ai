// The director's face and voice: a live, lip-synced avatar the artist talks to, face to face.
// Anam renders it over WebRTC in the browser. Its own brain is off (llmId CUSTOMER_CLIENT_V1), so
// every word it says is the director's (Claude's) answer; its ears hand the artist's words back to
// the app. The voice is whatever the persona or cast member carries: ElevenLabs voices imported into
// Anam with the owner's own ElevenLabs key sound the best (they need a Cara 4 avatar).
//
// Checked against https://anam.ai/docs on 2026-12-18: POST /v1/auth/session-token (personaConfig with
// avatarId, voiceId, llmId, avatarModel), GET /v1/personas (avatar and voice per persona,
// isDefaultPersona for Anam's own), GET /v1/avatars/{id} (preview images expire after about an hour).
//
// Who's in the picker (the cast):
//   DIRECTOR_CAST, a JSON list, picks them by hand: [{ "name": "Dre", "avatarId": "...", "voiceId": "..." }]
//     or persona ids: ["persona-uuid", ...]. Without it, the cast is every realistic persona on the
//     account (the owner's own first), then Anam's built-in realistic ones, up to 12.

import { ProviderError } from './beeble.mjs';

const ANAM = 'https://api.anam.ai';
/** Preview links expire after about an hour, so the cast is fetched again well before that. */
const CAST_TTL_MS = 30 * 60 * 1000;
const MAX_CAST = 12;

/**
 * @param {{ apiKey: string, cast?: string, avatarModel?: string, base?: string, fetch?: typeof fetch, now?: () => number }} cfg
 */
export function createAvatar(cfg) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const base = (cfg.base || ANAM).replace(/\/+$/, '');
  const now = cfg.now ?? (() => Date.now());
  let cached;

  async function anam(method, path, body) {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.apiKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.message ?? data?.error?.message ?? data?.error ?? `Anam answered ${res.status}`, res.status >= 500 ? 502 : res.status);
    return data;
  }

  /** The cast picked by hand in DIRECTOR_CAST, or undefined when it isn't set. */
  function handPicked() {
    if (!cfg.cast?.trim()) return undefined;
    let list;
    try {
      list = JSON.parse(cfg.cast);
    } catch {
      throw new ProviderError('DIRECTOR_CAST is not valid JSON.', 500, 'BAD_CAST');
    }
    return (Array.isArray(list) ? list : []).slice(0, MAX_CAST);
  }

  const realistic = (avatar) => !avatar?.renderStyle || avatar.renderStyle === 'realistic' || avatar.renderStyle === 'unknown';
  /** The best avatar model the avatar can run: the newest Cara 4 that isn't experimental. */
  const modelFor = (avatar) => {
    if (cfg.avatarModel) return cfg.avatarModel;
    const versions = avatar?.availableVersions ?? [];
    return versions.includes('cara-4.1-express') ? 'cara-4.1-express' : versions.includes('cara-4') ? 'cara-4' : undefined;
  };
  const member = (id, name, avatar, voiceId) => ({
    id,
    name: String(name ?? avatar?.displayName ?? 'Director').trim().slice(0, 40),
    avatarId: avatar?.id,
    voiceId,
    avatarModel: modelFor(avatar),
    image: avatar?.portraitImageUrl || avatar?.imageUrl || avatar?.landscapeImageUrl || undefined,
    video: avatar?.idleVideoUrl || avatar?.videoUrl || undefined,
  });

  async function loadCast() {
    const picked = handPicked();
    if (picked) {
      const out = [];
      for (const entry of picked) {
        if (typeof entry === 'string') {
          const persona = await anam('GET', `/v1/personas/${encodeURIComponent(entry)}`).catch(() => undefined);
          if (persona?.avatar?.id && persona?.voice?.id) out.push(member(persona.id, persona.name, persona.avatar, persona.voice.id));
          continue;
        }
        if (!entry?.avatarId || !entry?.voiceId) continue;
        const avatar = await anam('GET', `/v1/avatars/${encodeURIComponent(entry.avatarId)}`).catch(() => ({ id: entry.avatarId }));
        out.push(member(`cast-${out.length + 1}`, entry.name, { ...avatar, id: entry.avatarId }, entry.voiceId));
      }
      return out;
    }
    const list = await anam('GET', '/v1/personas?perPage=100');
    const personas = (list?.data ?? []).filter((x) => x?.avatar?.id && x?.voice?.id && realistic(x.avatar));
    // The owner's own directors first, then the built-in ones; Cara 4 faces before older ones.
    personas.sort((a, b) => Number(!!a.isDefaultPersona) - Number(!!b.isDefaultPersona) || Number(!modelFor(a.avatar)) - Number(!modelFor(b.avatar)));
    return personas.slice(0, MAX_CAST).map((x) => member(x.id, x.name, x.avatar, x.voice.id));
  }

  async function castMembers() {
    if (cached && now() - cached.at < CAST_TTL_MS) return cached.cast;
    const cast = await loadCast();
    cached = { at: now(), cast };
    return cast;
  }

  return {
    /** The directors an artist can pick: a name and a face, nothing about who makes them. */
    async cast() {
      return (await castMembers()).map(({ id, name, image, video }) => ({ id, name, ...(image ? { image } : {}), ...(video ? { video } : {}) }));
    },

    /**
     * A one-time token for the browser to open a live session with one director. The avatar's own
     * brain is off: the app speaks the director's answers through it.
     * @param {{ castId?: string, minutes?: number }} input
     */
    async session(input = {}) {
      const cast = await castMembers();
      if (cast.length === 0) throw new ProviderError('No director faces are set up on this server yet.', 501, 'NO_CAST');
      const pick = cast.find((c) => c.id === input.castId) ?? cast[0];
      const minutes = Math.max(2, Math.min(60, Math.round(Number(input.minutes) || 30)));
      const out = await anam('POST', '/v1/auth/session-token', {
        clientLabel: 'showtime-director',
        // The SDK retries a failed start up to 3 times.
        maxSessions: 3,
        expiresInSeconds: 600,
        personaConfig: {
          name: pick.name,
          avatarId: pick.avatarId,
          voiceId: pick.voiceId,
          llmId: 'CUSTOMER_CLIENT_V1',
          ...(pick.avatarModel ? { avatarModel: pick.avatarModel } : {}),
          languageCode: 'en',
          skipGreeting: true,
          maxSessionLengthSeconds: minutes * 60,
        },
      });
      if (typeof out?.sessionToken !== 'string') throw new ProviderError('The director could not start a session.', 502);
      return { sessionToken: out.sessionToken, castId: pick.id, name: pick.name };
    },
  };
}

// The director's face and voice: a live, lip-synced avatar the artist talks to, face to face.
// Anam renders it over WebRTC in the browser. Its own brain is off (llmId CUSTOMER_CLIENT_V1), so
// every word it says is the director's (Claude's) answer; its ears hand the artist's words back to
// the app.
//
// The voice is whatever the persona or cast member carries. ElevenLabs v3 and v4 voices act out the
// cues (a laugh, surprise, attitude), so they sound the most like a person. Many built-in voices are
// ElevenLabs v4 Turbo already; any voice from the ElevenLabs Voice Library imports into Anam with no
// ElevenLabs account, and a quick clone needs the owner's own ElevenLabs key.
//
// Checked against https://anam.ai/docs on 2026-12-25: POST /v1/auth/session-token (personaConfig with
// avatarId, voiceId, llmId, avatarModel, directorNotes, voiceDetectionOptions, voiceGenerationOptions;
// sessionOptions.dataRetention), GET /v1/personas (avatar and voice per persona, voice.sampleUrl,
// isDefaultPersona for Anam's own), GET /v1/avatars/{id}, GET /v1/voices/{id} (preview images expire
// after about an hour).
//
// Who's in the picker (the cast):
//   DIRECTOR_CAST, a JSON list, picks them by hand: [{ "name": "Dre", "avatarId": "...", "voiceId": "..." }]
//     or persona ids: ["persona-uuid", ...]. Without it, the cast is every realistic persona on the
//     account (the owner's own first), then Anam's built-in realistic ones, up to 12.

// Each director has a personality: how they talk (told to Claude), how they carry themselves (Anam's
// Director Notes, checked 2026-12-25: directorNotes { presetStyle, expressivity } in personaConfig, and
// inline cues such as [laughter] in the text they say, on Cara 4 avatars only), and one line for the
// lineup. DIRECTOR_CAST entries can name one: { "name": "Dre", "avatarId": "...", "voiceId": "...",
// "personality": "blunt" } or bring their own: { ..., "brief": "how they talk", "line": "one line" }.

import { ProviderError } from './beeble.mjs';

/** `steady` is the voice's stability: lower moves around more from line to line, like a person does. */
export const PERSONALITIES = [
  {
    id: 'hype',
    label: 'The hype one',
    line: 'Gasses you up, then tells you the one thing to fix.',
    brief: 'You are the hype one: loud, quick to laugh, first to get excited when something hits, and you make them want one more take. Then you name the one thing to fix, because hype with no notes is just noise.',
    style: 'playful',
    expressivity: 0.8,
    steady: 0.3,
  },
  {
    id: 'blunt',
    label: 'The blunt one',
    line: 'Hard to impress. When they say it hit, it hit.',
    brief: "You are the blunt one: dry, unhurried, hard to impress. You say what's wrong in one short sentence and how to fix it in the next. When something is good you say so once, plainly, and it means something.",
    style: 'neutral',
    expressivity: 0.65,
    steady: 0.5,
  },
  {
    id: 'funny',
    label: 'The funny one',
    line: 'Will roast your room. Will also make it look expensive.',
    brief: "You are the funny one: you can't help cracking jokes about the room, the lighting, the outfit choice, never about them as a person. The joke always lands on a real note they can use.",
    style: 'happy',
    expressivity: 0.85,
    steady: 0.3,
  },
  {
    id: 'vision',
    label: 'The visionary',
    line: 'Sees the whole video before you press record.',
    brief: 'You are the visionary: you talk in pictures. You describe the shot like it already exists, the light, the color, where they stand, and you get quietly intense when an idea is right.',
    style: 'warm',
    expressivity: 0.6,
    steady: 0.4,
  },
  {
    id: 'coach',
    label: 'The coach',
    line: 'Gets the best take out of you, every time.',
    brief: "You are the coach: warm, patient, dead serious about the performance. You pull the best take out of people who are camera shy, notice small wins out loud, and never let a scene go before it's right.",
    style: 'supportive',
    expressivity: 0.7,
    steady: 0.4,
  },
];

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
  /** Expressive faces take Director Notes and cues; older ones would read a cue out loud. */
  const isExpressive = (model) => /^cara-4/.test(model ?? '');
  const personality = (i, entry) => {
    const base = PERSONALITIES.find((x) => x.id === entry?.personality) ?? PERSONALITIES[i % PERSONALITIES.length];
    const own = typeof entry?.brief === 'string' && entry.brief.trim() ? entry.brief.trim().slice(0, 800) : undefined;
    return { ...base, ...(own ? { brief: own, label: 'Your director' } : {}), ...(typeof entry?.line === 'string' && entry.line.trim() ? { line: entry.line.trim().slice(0, 90) } : {}) };
  };
  const member = (id, name, avatar, voice, i, entry) => ({
    personality: personality(i, entry),
    id,
    name: String(name ?? avatar?.displayName ?? 'Director').trim().slice(0, 40),
    avatarId: avatar?.id,
    voiceId: voice.id,
    // How much the voice moves around, on the voices that take it.
    moves: voice.provider === 'ELEVENLABS' && /^eleven_v4/.test(voice.providerModelId ?? ''),
    sample: /^https:\/\//.test(voice.sampleUrl ?? '') ? voice.sampleUrl : undefined,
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
          if (persona?.avatar?.id && persona?.voice?.id) out.push(member(persona.id, persona.name, persona.avatar, persona.voice, out.length));
          continue;
        }
        if (!entry?.avatarId || !entry?.voiceId) continue;
        const [avatar, voice] = await Promise.all([
          anam('GET', `/v1/avatars/${encodeURIComponent(entry.avatarId)}`).catch(() => undefined),
          anam('GET', `/v1/voices/${encodeURIComponent(entry.voiceId)}`).catch(() => undefined),
        ]);
        out.push(member(`cast-${out.length + 1}`, entry.name, { ...avatar, id: entry.avatarId }, { ...voice, id: entry.voiceId }, out.length, entry));
      }
      return out;
    }
    const list = await anam('GET', '/v1/personas?perPage=100');
    const personas = (list?.data ?? []).filter((x) => x?.avatar?.id && x?.voice?.id && realistic(x.avatar));
    // The owner's own directors first, then the built-in ones; Cara 4 faces before older ones.
    personas.sort((a, b) => Number(!!a.isDefaultPersona) - Number(!!b.isDefaultPersona) || Number(!modelFor(a.avatar)) - Number(!modelFor(b.avatar)));
    return personas.slice(0, MAX_CAST).map((x, i) => member(x.id, x.name, x.avatar, x.voice, i));
  }

  async function castMembers() {
    if (cached && now() - cached.at < CAST_TTL_MS) return cached.cast;
    const cast = await loadCast();
    cached = { at: now(), cast };
    return cast;
  }

  return {
    /** The directors an artist can pick: a name, a face, a voice to hear and what they're like, nothing about who makes them. */
    async cast() {
      return (await castMembers()).map(({ id, name, image, video, sample, personality: p }) => ({ id, name, style: p.label, line: p.line, ...(image ? { image } : {}), ...(video ? { video } : {}), ...(sample ? { sample } : {}) }));
    },

    /** Who the director is, for the words they say: their name and how they talk. */
    async persona(castId) {
      const cast = await castMembers().catch(() => []);
      const pick = cast.find((c) => c.id === castId);
      return pick ? { name: pick.name, brief: pick.personality.brief } : undefined;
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
      const minutes = Math.max(1, Math.min(60, Number(input.minutes) || 10));
      const expressive = isExpressive(pick.avatarModel);
      const out = await anam('POST', '/v1/auth/session-token', {
        clientLabel: 'showtime-director',
        // The SDK retries a failed start up to 3 times.
        maxSessions: 3,
        expiresInSeconds: 600,
        // A call is between the artist and their director: nothing of it is kept over there.
        sessionOptions: { dataRetention: { recording: false, transcripts: false } },
        personaConfig: {
          name: pick.name,
          avatarId: pick.avatarId,
          voiceId: pick.voiceId,
          llmId: 'CUSTOMER_CLIENT_V1',
          ...(pick.avatarModel ? { avatarModel: pick.avatarModel } : {}),
          ...(expressive ? { directorNotes: { presetStyle: pick.personality.style, expressivity: pick.personality.expressivity } } : {}),
          ...(pick.moves ? { voiceGenerationOptions: { stability: pick.personality.steady } } : {}),
          // Quick to answer, like a person. The app handles the quiet moments itself; the long silence
          // here is only a safety net that hangs up a call nobody is on.
          voiceDetectionOptions: { endOfSpeechSensitivity: 0.7, silenceBeforeSkipTurnSeconds: 0, silenceBeforeSessionEndSeconds: 240 },
          languageCode: 'en',
          skipGreeting: true,
          maxSessionLengthSeconds: Math.round(minutes * 60),
        },
      }).catch((err) => {
        // Every line is in use, or this month's minutes are gone: say it like a person, keep the chat open.
        if (err instanceof ProviderError && (err.status === 429 || err.status === 402)) throw new ProviderError("Your director's on another set right now. Try again in a minute, or type to them here.", 429, 'DIRECTOR_BUSY');
        throw err;
      });
      if (typeof out?.sessionToken !== 'string') throw new ProviderError('The director could not start a session.', 502);
      return { sessionToken: out.sessionToken, castId: pick.id, name: pick.name, expressive, seconds: Math.round(minutes * 60) };
    },
  };
}

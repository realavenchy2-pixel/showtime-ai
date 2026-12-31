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
// sessionOptions with dataRetention, videoWidth and videoHeight, videoQuality), GET /v1/personas (avatar
// and voice per persona, voice.sampleUrl, isDefaultPersona for Anam's own), GET /v1/avatars and
// /v1/avatars/{id}, GET /v1/voices/{id} (preview images expire after about an hour).
//
// Who's in the picker (the cast):
//   DIRECTOR_CAST, a JSON list, picks them by hand: [{ "name": "Dre", "avatarId": "...", "voiceId": "..." }]
//     or persona ids: ["persona-uuid", ...]. Each entry can name a personality ("personality": "blunt")
//     or bring its own ("brief": how they talk, "line": one line for the lineup).
//   Without it, it's the realistic personas the owner made on their Anam account, then Showtime's own
//     lineup (directors.mjs), up to 12.
//   And one the artist made themselves (`own`: a face, a voice, an attitude and a name), which comes with
//     each request because it's kept on their device.
//
// Each director has a personality: how they talk (told to Claude), how they carry themselves (Anam's
// Director Notes: directorNotes { presetStyle, expressivity } in personaConfig, and inline cues such as
// [laughter] in the text they say, on Cara 4 avatars only), and one line for the lineup.

import { ProviderError } from './beeble.mjs';
import { FACES, LINEUP, OWN_ID, ownDirector, PERSONALITIES, VOICES } from './directors.mjs';

export { PERSONALITIES };

const ANAM = 'https://api.anam.ai';
/** Preview links expire after about an hour, so the cast is fetched again well before that. */
const CAST_TTL_MS = 30 * 60 * 1000;
/** Half a lineup (their service hiccuped) is asked for again soon. */
const PARTIAL_TTL_MS = 60 * 1000;
/** A voice and its sample don't change. */
const VOICE_TTL_MS = 24 * 60 * 60 * 1000;
/** Moving to a bigger plan shows within this long. */
const PLAN_TTL_MS = 10 * 60 * 1000;
/** Minutes a call can run on a plan with a single line (Free). The line just drops at that point. */
const ONE_LINE_MINUTES = 3;
const MAX_CAST = 12;
const NEWEST = 'cara-4.1-express';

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
    if (versions.includes(NEWEST)) return NEWEST;
    if (versions.includes('cara-4')) return 'cara-4';
    // Some answers list their own build numbers (cara-4-12) instead of the names a session takes.
    return versions.some((v) => /^cara-4-\d/.test(v)) ? NEWEST : undefined;
  };
  /** Expressive faces take Director Notes and cues; older ones would read a cue out loud. */
  const isExpressive = (model) => /^cara-4/.test(model ?? '');
  const personality = (i, entry) => {
    const base = PERSONALITIES.find((x) => x.id === entry?.personality) ?? PERSONALITIES[i % PERSONALITIES.length];
    const own = typeof entry?.brief === 'string' && entry.brief.trim() ? entry.brief.trim().slice(0, 800) : undefined;
    return {
      ...base,
      ...(entry?.flavor ? { brief: `${base.brief} ${entry.flavor}` } : {}),
      ...(own ? { brief: own, label: 'Your director' } : {}),
      ...(typeof entry?.line === 'string' && entry.line.trim() ? { line: entry.line.trim().slice(0, 90) } : {}),
    };
  };
  const link = (url) => (/^https:\/\//.test(url ?? '') ? url : undefined);
  /**
   * What the app shows of a face: an upright still, a quiet loop, and the loop's own still. The loop's
   * still only comes with an upright one, since the app lays the two over each other on a phone.
   */
  const pictures = (avatar) => ({
    image: avatar?.portraitImageUrl || avatar?.imageUrl || avatar?.landscapeImageUrl || undefined,
    poster: (avatar?.portraitImageUrl && avatar.landscapeImageUrl) || undefined,
    video: avatar?.idleVideoUrl || avatar?.videoUrl || undefined,
  });
  const member = (id, name, avatar, voice, i, entry) => ({
    personality: personality(i, entry),
    id,
    name: String(name ?? avatar?.displayName ?? 'Director').trim().slice(0, 40),
    avatarId: avatar?.id,
    // Which of our faces it is, whatever they're wearing.
    face: avatar?.face ?? avatar?.id,
    voiceId: voice.id,
    // How much the voice moves around, on the voices that take it.
    moves: voice.provider === 'ELEVENLABS' && /^eleven_v4/.test(voice.providerModelId ?? ''),
    sample: link(voice.sampleUrl),
    avatarModel: modelFor(avatar),
    ...pictures(avatar),
  });

  let plan;
  let faces;
  /** Our faces by id, with picture links that still work, each dressed for the set when the account has that version. */
  async function ourFaces() {
    if (faces && now() - faces.at < CAST_TTL_MS) return faces.map;
    const wanted = new Set(FACES.map((f) => f.id));
    const map = new Map();
    const made = [];
    for (let page = 1; page <= 4; page++) {
      const got = (await anam('GET', `/v1/avatars?perPage=100&page=${page}`))?.data ?? [];
      for (const a of got) {
        if (wanted.has(a?.id)) map.set(a.id, a);
        else if (a?.createdByOrganizationId) made.push(a);
      }
      if (got.length < 100) break;
    }
    if (map.size === 0) throw new ProviderError('None of the lineup’s faces came back.', 502);
    await Promise.all(
      FACES.filter((f) => map.has(f.id)).map(async (f) => {
        const named = made.filter((a) => a.displayName?.trim().toLowerCase() === f.name.toLowerCase() && wearable(a));
        // The newest one wins, so a new outfit replaces the old one.
        named.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
        const dressed = named[0] ?? (f.dressed ? await anam('GET', `/v1/avatars/${f.dressed}`).catch(() => undefined) : undefined);
        if (wearable(dressed)) map.set(f.id, { ...dressed, face: f.id });
      }),
    );
    faces = { at: now(), map };
    return map;
  }
  /** Finished being made: a face with a picture to show. A draft has none yet. */
  const wearable = (avatar) => !!avatar?.id && !!(avatar.portraitImageUrl || avatar.imageUrl) && realistic(avatar);

  const voices = new Map();
  /** One of our voices. What it is doesn't change, so a lookup that fails only costs its sample. */
  async function stockVoice(id) {
    const kept = voices.get(id);
    if (kept && now() - kept.at < VOICE_TTL_MS) return kept.voice;
    try {
      const voice = { ...(await anam('GET', `/v1/voices/${encodeURIComponent(id)}`)), id };
      voices.set(id, { at: now(), voice });
      return voice;
    } catch (err) {
      console.error('studio: voice', id, err instanceof Error ? err.message : err);
      return { id, provider: 'ELEVENLABS', providerModelId: 'eleven_v4_turbo' };
    }
  }

  /** Showtime's own directors, for every account. */
  async function lineup() {
    const map = await ourFaces();
    const here = LINEUP.filter((d) => map.has(d.face));
    const sounds = await Promise.all(here.map((d) => stockVoice(d.voice)));
    return here.map((d, i) => member(d.id, d.name, map.get(d.face), sounds[i], i, d));
  }

  /** Directors the owner built on their own Anam account. Not Anam's built-in ones, and not a draft nobody named. */
  async function ownersPersonas() {
    const list = await anam('GET', '/v1/personas?perPage=100');
    const untouched = (x) => !x.name?.trim() || /^unnamed/i.test(x.name) || (!x.avatar.createdByOrganizationId && x.name === x.avatar.displayName);
    const mine = (list?.data ?? []).filter((x) => x?.avatar?.id && x?.voice?.id && !x.isDefaultPersona && realistic(x.avatar) && !untouched(x));
    // Cara 4 faces before older ones.
    mine.sort((a, b) => Number(!modelFor(a.avatar)) - Number(!modelFor(b.avatar)));
    return mine.map((x, i) => member(x.id, x.name, x.avatar, x.voice, i));
  }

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
      return { cast: out, whole: true };
    }
    // The owner's own directors first, then ours. One list failing doesn't take the other down.
    const [mine, ours] = await Promise.allSettled([ownersPersonas(), lineup()]);
    if (mine.status === 'rejected' && ours.status === 'rejected') throw ours.reason;
    for (const x of [mine, ours]) if (x.status === 'rejected') console.error('studio: lineup', x.reason instanceof Error ? x.reason.message : x.reason);
    return { cast: [...(mine.value ?? []), ...(ours.value ?? [])].slice(0, MAX_CAST), whole: mine.status === ours.status };
  }

  async function castMembers() {
    if (cached && now() - cached.at < cached.ttl) return cached.cast;
    const { cast, whole } = await loadCast();
    cached = { at: now(), ttl: whole ? CAST_TTL_MS : PARTIAL_TTL_MS, cast };
    return cast;
  }

  /** The director an artist built, ready for a call. Their face's details are nice to have: the ids are enough. */
  async function ownMember(own) {
    const [map, voice] = await Promise.all([ourFaces().catch(() => new Map()), stockVoice(own.voice)]);
    const avatar = map.get(own.face) ?? { id: own.face, availableVersions: [NEWEST] };
    return { ...member(own.id, own.name, avatar, voice, 0), personality: own.personality };
  }

  /**
   * Asks for a one-time token to open a live session with one director. If their face can't run the
   * newest model, or a voice is gone, the call still happens: the next plainer setup is tried, down to
   * one with nothing on it that could be refused.
   */
  async function openLine(pick, { minutes, tall, label = 'showtime-director', lips = false }) {
    const setups = [{ model: pick.avatarModel, voice: pick.voiceId }];
    if (pick.avatarModel === NEWEST) setups.push({ model: 'cara-4', voice: pick.voiceId });
    const backup = LINEUP.find((d) => d.voice !== pick.voiceId && isLow(d.voice) === isLow(pick.voiceId)) ?? LINEUP[0];
    setups.push({ voice: pick.voiceId, plain: true });
    // The outfit was the problem: the same person in the clothes they came in.
    if (pick.face !== pick.avatarId) setups.push({ face: pick.face, voice: pick.voiceId, plain: true });
    setups.push({ face: pick.face, voice: backup.voice, plain: true });
    const refused = [];
    for (const { model, voice, plain, face = pick.avatarId } of setups) {
      const expressive = !plain && isExpressive(model);
      try {
        const out = await anam('POST', '/v1/auth/session-token', {
          clientLabel: label,
          // The SDK retries a failed start up to 3 times.
          maxSessions: 3,
          expiresInSeconds: 600,
          sessionOptions: {
            // A call is between the artist and their director: nothing of it is kept over there.
            dataRetention: { recording: false, transcripts: false },
            // Sharp from the first second, and framed for the screen it's on.
            ...(expressive ? { videoQuality: 'high', ...(tall ? { videoWidth: 768, videoHeight: 1152 } : {}) } : {}),
          },
          personaConfig: {
            name: pick.name,
            avatarId: face,
            ...(model ? { avatarModel: model } : {}),
            ...(expressive ? { directorNotes: { presetStyle: pick.personality.style, expressivity: pick.personality.expressivity } } : {}),
            // Only the face: the voice comes from somewhere else (liveVoice.mjs), and the page hands it over to be said.
            ...(lips
              ? { enableAudioPassthrough: true, maxSessionLengthSeconds: Math.round(minutes * 60) }
              : {
            voiceId: voice,
            llmId: 'CUSTOMER_CLIENT_V1',
            ...(pick.moves && !plain ? { voiceGenerationOptions: { stability: pick.personality.steady } } : {}),
            // Quick to answer, like a person. The app handles the quiet moments itself, and someone who
            // types never makes a sound, so silence alone doesn't end it here. The length of the call does.
            // Trailing off mid-sentence used to hold the answer back for five seconds.
            voiceDetectionOptions: { endOfSpeechSensitivity: 0.8, silenceBeforeAutoEndTurnSeconds: 2, silenceBeforeSkipTurnSeconds: 0, silenceBeforeSessionEndSeconds: 0 },
            languageCode: 'en',
            skipGreeting: true,
            maxSessionLengthSeconds: Math.round(minutes * 60),
                }),
          },
        });
        if (typeof out?.sessionToken !== 'string') throw new ProviderError('The session came back without a token.', 502);
        return { sessionToken: out.sessionToken, expressive, refused };
      } catch (err) {
        // A wrong key, a full house or no minutes left is the same for every setup. Anything else could be about this one.
        if (!(err instanceof ProviderError) || [401, 402, 429].includes(err.status)) throw err;
        console.error('studio: face refused', { face, voice, model: model ?? 'default', plain: !!plain }, err.message);
        refused.push(err.message);
      }
    }
    throw new ProviderError(refused[0], 502, 'NO_FACE');
  }

  return {
    /** The directors an artist can pick: a name, a face, a voice to hear and what they're like, nothing about who makes them. */
    async cast() {
      return (await castMembers()).map(({ id, name, image, poster, video, sample, face, voiceId, personality: p }) => ({
        id,
        name,
        style: p.label,
        line: p.line,
        ...(image ? { image } : {}),
        ...(poster ? { poster } : {}),
        ...(video ? { video } : {}),
        ...(sample ? { sample } : {}),
        // What to start from when an artist makes their own out of this one.
        from: { face, voice: voiceId, style: p.id },
      }));
    },

    /** Everything an artist can build a director of their own from: faces, voices to hear, and attitudes. */
    async options() {
      const map = await ourFaces();
      const sounds = await Promise.all(VOICES.map((v) => stockVoice(v.id)));
      return {
        faces: FACES.filter((f) => map.has(f.id)).map((f) => {
          const { image, poster, video } = pictures(map.get(f.id));
          return { id: f.id, name: f.name, voice: f.voice, ...(image ? { image } : {}), ...(poster ? { poster } : {}), ...(video ? { video } : {}) };
        }),
        voices: VOICES.map((v, i) => ({ id: v.id, label: v.label, low: v.low, ...(link(sounds[i].sampleUrl) ? { sample: sounds[i].sampleUrl } : {}) })),
        styles: PERSONALITIES.map(({ id, label, line }) => ({ id, label, line })),
      };
    },

    /** Who the director is, for the words they say: their name and how they talk. `own` is the one the artist made. */
    async persona(castId, own) {
      if (castId === OWN_ID) {
        const made = ownDirector(own);
        return made ? { name: made.name, brief: made.personality.brief } : undefined;
      }
      const cast = await castMembers().catch(() => []);
      const pick = cast.find((c) => c.id === castId);
      return pick ? { name: pick.name, brief: pick.personality.brief } : undefined;
    },

    /** Which of ours they are, when they are, and if they sound low: what a voice from somewhere else goes by. */
    async sound(castId, own) {
      const made = castId === OWN_ID ? ownDirector(own) : undefined;
      if (made) return { low: isLow(made.voice) };
      const cast = await castMembers().catch(() => []);
      const pick = cast.find((c) => c.id === castId) ?? cast[0];
      return pick ? { id: pick.id, low: isLow(pick.voiceId) } : {};
    },

    /**
     * A one-time token for the browser to open a live session with one director. The avatar's own
     * brain is off: the app speaks the director's answers through it. `tall` is for a screen held
     * upright, such as a phone. `lips`: only their face, saying what the page hands it.
     * @param {{ castId?: string, own?: unknown, minutes?: number, tall?: boolean, callId?: string, lips?: boolean }} input
     */
    async session(input = {}) {
      const made = input.castId === OWN_ID ? ownDirector(input.own) : undefined;
      let pick = made ? await ownMember(made) : undefined;
      if (!pick) {
        const cast = await castMembers();
        if (cast.length === 0) throw new ProviderError('No director faces are set up on this server yet.', 501, 'NO_CAST');
        pick = cast.find((c) => c.id === input.castId) ?? cast[0];
      }
      const minutes = Math.max(1, Math.min(60, Number(input.minutes) || 10));
      const line = await openLine(pick, { minutes, tall: input.tall === true, lips: input.lips === true, ...(input.callId ? { label: `showtime:${input.callId}` } : {}) }).catch((err) => {
        // Every line is in use, or this month's minutes are gone: say it like a person, keep the chat open.
        if (err instanceof ProviderError && (err.status === 429 || err.status === 402)) throw new ProviderError("Your director's on another set right now. Try again in a minute, or type to them here.", 429, 'DIRECTOR_BUSY');
        if (err instanceof ProviderError && err.code === 'NO_FACE') throw new ProviderError("Your director can't get on camera right now. Try again in a minute, or type to them here.", 502, 'NO_FACE');
        throw err;
      });
      return { sessionToken: line.sessionToken, castId: pick.id, name: pick.name, expressive: line.expressive, seconds: Math.round(minutes * 60) };
    },

    /**
     * The most one call can run on this plan, in minutes, or undefined when it's longer than the app's own
     * limit. The plan's cut is a dead line, so the app has to know: the director says goodbye before it.
     */
    async callMinutes() {
      if (Number(cfg.callMinutes) > 0) return Number(cfg.callMinutes);
      if (!plan || now() - plan.at > PLAN_TTL_MS) plan = { at: now(), lines: (await anam('GET', '/v1/sessions/concurrency').catch(() => undefined))?.limit };
      return plan.lines === 1 ? ONE_LINE_MINUTES : undefined;
    },

    /** How long a call really ran, by the service's own clock: seconds, or `live` while it's going. Undefined when it doesn't know the call. */
    async ran(callId) {
      const label = `showtime:${callId}`;
      const found = (await anam('GET', `/v1/sessions?search=${encodeURIComponent(label)}&perPage=10&includePersonaConfig=false`))?.data?.filter((x) => x?.clientLabel === label) ?? [];
      if (!found.length) return undefined;
      if (found.some((x) => !x.endTime && x.sessionLengthMs == null)) return { live: true };
      return { seconds: found.reduce((sum, x) => sum + (Number(x.sessionLengthMs) || 0), 0) / 1000 };
    },

    /** For the owner's checkup: who's in, and whether a call can really be opened. A token costs nothing until someone uses it. */
    async tryout() {
      const cast = await castMembers();
      if (cast.length === 0) throw new ProviderError('The key works, but no director came back with it.', 404, 'NO_CAST');
      const line = await openLine(cast[0], { minutes: 1, tall: true });
      const lines = (await anam('GET', '/v1/sessions/concurrency').catch(() => undefined))?.limit;
      return { directors: cast.length, faces: (await ourFaces().catch(() => new Map())).size, refused: line.refused, ...(Number(lines) > 0 ? { lines: Number(lines) } : {}) };
    },
  };
}

const isLow = (id) => VOICES.find((v) => v.id === id)?.low !== false;

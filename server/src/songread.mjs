// The director's read of a song, live: Gemini listens to the artist's track and gives genre, mood,
// key, tempo, how the energy moves and how much the vocal carries it, the words with their times,
// what the song is about, released songs with a similar sound, and released songs that say the
// same thing (the lyrics match). For those, YouTube finds the official videos (YOUTUBE_API_KEY), and Gemini watches
// each one for what the video does: shots, pacing, places, color. The plan takes that as
// inspiration for the feel only, never as shots to copy.
//
// The song itself goes to fal storage first (a signed upload, so a big file never passes through
// this server); this server reads it from there and sends it to Gemini inline.
//
// Checked against https://ai.google.dev/gemini-api/docs/models and the audio and video
// understanding guides on 2026-12-01: generateContent on gemini-3.8-flash (stable), with
// gemini-3.6-flash as the backup; audio inline up to about 20 MB a request; YouTube URLs as file_data.
//
// The words of a hook go on the screen while somebody's standing there, so they don't hang on one company having a
// good day: ElevenLabs' Scribe on fal is the other pair of ears (checked on 2026-12-29 against fal's published
// client 1.11 and https://fal.ai/models/fal-ai/elevenlabs/speech-to-text/scribe-v2: $0.008 a minute, a data URI is fine).
// After that it's OpenAI's whisper-1, $0.006 a minute and the only one of theirs that times every word. They switch it
// off on February 26, 2027 (https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions).

import { ProviderError } from './beeble.mjs';
import { PLAYERS } from './claude.mjs';
import { CLIP_TYPES, looksFor, WATCH_SEC } from './watch.mjs';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_FILES = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_UPLOAD = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
const FAL = 'https://fal.run/';
const OPENAI = 'https://api.openai.com/v1/audio/transcriptions';
/**
 * Google's small ones, for the words only. When a model's overloaded the others usually aren't: each has room of its
 * own (both stable, https://ai.google.dev/gemini-api/docs/models on 2026-12-29).
 */
const LITE = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
/** The day whisper-1 goes. From then on it isn't asked. */
const WHISPER_ENDS = Date.UTC(2027, 1, 26);
/** How long the first one listening to a hook's words has before somebody else is asked too. It's usually back in four seconds. */
const PATIENCE_MS = 6000;
/** Video searches one song read can use. */
const MAX_SEARCHES = 6;
const MAX_AUDIO = 18 * 1024 * 1024;
/** The biggest clip that gets watched. The app keeps to it too (`MOST_CLIP_MB` in src/live/showing.ts). */
export const MAX_CLIP = 100 * 1024 * 1024;
/** Past this a clip goes up as a file of its own: a request can be 20 MB, and what's in it grows by a third on the way. */
const CLIP_IN_REQUEST = 13 * 1024 * 1024;
const MOODS = ['aggressive', 'energetic', 'uplifting', 'dark', 'sad', 'romantic', 'chill', 'sexy', 'scary'];
/** Where the app's uploads go. Nothing else is fetched from here. */
const UPLOAD_HOSTS = /(^|\.)(fal\.media|fal\.run|fal\.ai)$/i;

const LISTEN = `You are a music video director listening to an artist's song before planning the video.
Answer only with JSON in exactly this shape:
{"genres": [string], "moods": [{"name": string, "score": number}], "bpm": number, "key": string,
 "energyLevel": "low" | "medium" | "high", "energyMoves": boolean, "voice": "low" | "medium" | "high",
 "band": [{"player": string, "plays": string}],
 "lyrics": [{"start": number, "text": string}], "themes": [string],
 "soundsLike": [{"title": string, "artist": string}], "saysLike": [{"title": string, "artist": string, "theme": string}]}
- genres: 2 or 3, broadest first, like "Rap / hip-hop", "Drill", "Melodic rap".
- moods: the 3 strongest, names only from: ${MOODS.join(', ')}; score 0 to 1.
- key like "C minor"; bpm as you hear it.
- energyMoves: true if the energy rises and falls a lot, false if it holds steady.
- voice: how much of the song the vocal carries.
- band: the live band that would play this beat, 2 to 5 players, the most prominent part of the beat first, player only from: ${PLAYERS.join(', ')}. Only parts you really hear: an 808 is bass, a drum machine is drums, a synth line is keys or whatever it sounds closest to. plays = what they'd play in this song, under 8 words, like "The 808, long and heavy".
- lyrics: every sung or rapped line as you hear it, in order, with start = seconds into the song when the line begins. Write only what is said; leave out ad-libs you can't make out. Empty if there are no words.
- themes: 2 or 3 things the song is about, from its words, each under 6 words, plain, like "Coming up from nothing", "Loyalty to the day ones", "Missing someone who left".
- soundsLike: up to 6 released songs by real artists with a similar sound, energy and era, that have an official music video. Only songs you are sure exist. Never this artist's own song.
- saysLike: up to 5 released songs by real artists whose lyrics are about the same thing as this song, any sound, that have an official music video; theme = the shared idea in under 8 words. Only songs you are sure exist and are sure are about that. Never this artist's own song, and none already in soundsLike.`;

/** The longest part anybody can send to have its words heard: a hook runs thirty seconds, give or take a bar. */
export const MAX_PART_SEC = 36;
/** That much sound as the app sends it: one channel, 16 bits, up to 24,000 times a second, and room for a header. */
export const MAX_PART = MAX_PART_SEC * 48_000 + 4096;

const PART = (seconds) => `This is ${seconds} seconds cut out of a song. Write down what the lead vocal says, for the words on the screen of a music video.
Answer only with JSON: {"lines": [{"start": number, "end": number, "text": string}]}
- One line for each phrase, the way captions break: where they breathe or the bar ends, 2 to 8 words each, in order.
- start = seconds into this clip when the first word of the line starts. end = when its last word starts. Both to a tenth of a second, going by the vocal and not by the beat.
- Only what's really said, spelled how the artist says it ("tryna", "finna", "ain't"), cursing included. No ad-libs from behind the lead, no brackets, nothing at the end of a line.
- Can't make a word out? Leave it out, never guess at it. Where the clip starts or stops in the middle of a line, write only the words that are in it.
- No vocal in it: {"lines": []}.`;

const WATCH = `You are a music video director studying a reference video for inspiration.
Answer only with JSON: {"takeaways": [string, string, string]}
Three short lines, under 12 words each, about what the video does that another artist could take the feel of:
shot types and camera moves, pacing and cuts, kinds of places, light and color. Plain words. No names, no lyrics.`;

const WATCH_STORY = (theme) => `You are a music video director studying a reference video for inspiration. The song is about: ${theme}.
Answer only with JSON: {"takeaways": [string, string, string]}
Three short lines, under 12 words each, about how the video shows that idea on screen, so another artist could
take the feel of it: the story it tells, the places and people in it, the moments it builds to, how it is shot.
Plain words. No names, no lyrics.`;

/** The JSON in a model's answer, with or without a code fence around it. */
export function parseJson(text) {
  const body = String(text ?? '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/** Keeps only what the app can use, in the shapes it expects. */
export function cleanRead(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const level = (v, d) => (['low', 'medium', 'high'].includes(v) ? v : d);
  const moods = (Array.isArray(r.moods) ? r.moods : [])
    .filter((m) => m && MOODS.includes(String(m.name).toLowerCase()))
    .map((m) => ({ name: String(m.name).toLowerCase(), score: Math.max(0, Math.min(1, Number(m.score) || 0.5)) }))
    .slice(0, 3);
  return {
    genres: (Array.isArray(r.genres) ? r.genres : []).map((g) => String(g).slice(0, 40)).filter(Boolean).slice(0, 3),
    moods,
    bpm: Number.isFinite(Number(r.bpm)) && Number(r.bpm) > 40 && Number(r.bpm) < 220 ? Math.round(Number(r.bpm)) : undefined,
    key: typeof r.key === 'string' && r.key.length < 20 ? r.key : undefined,
    energyLevel: level(r.energyLevel, 'medium'),
    energyMoves: r.energyMoves === true,
    voice: level(r.voice, 'high'),
    soundsLike: (Array.isArray(r.soundsLike) ? r.soundsLike : [])
      .filter((s) => s && typeof s.title === 'string' && typeof s.artist === 'string' && s.title.trim() && s.artist.trim())
      .map((s) => ({ title: s.title.trim().slice(0, 80), artist: s.artist.trim().slice(0, 60) }))
      .slice(0, 6),
    band: (Array.isArray(r.band) ? r.band : [])
      .filter((b, i, all) => b && PLAYERS.includes(b.player) && all.findIndex((x) => x?.player === b.player) === i)
      .map((b) => ({ player: b.player, plays: String(b.plays ?? '').replace(/\s+/g, ' ').trim().slice(0, 70) }))
      .slice(0, 5),
    lyrics: (Array.isArray(r.lyrics) ? r.lyrics : [])
      .filter((l) => l && typeof l.text === 'string' && l.text.trim() && Number.isFinite(Number(l.start)) && Number(l.start) >= 0)
      .map((l) => ({ start: Math.round(Number(l.start) * 10) / 10, text: l.text.replace(/\s+/g, ' ').trim().slice(0, 140) }))
      .sort((a, b) => a.start - b.start)
      .slice(0, 160),
    themes: (Array.isArray(r.themes) ? r.themes : []).map((t) => String(t).trim().slice(0, 48)).filter(Boolean).slice(0, 3),
    saysLike: (Array.isArray(r.saysLike) ? r.saysLike : [])
      .filter((s) => s && typeof s.title === 'string' && typeof s.artist === 'string' && s.title.trim() && s.artist.trim())
      .map((s) => ({ title: s.title.trim().slice(0, 80), artist: s.artist.trim().slice(0, 60), theme: String(s.theme ?? '').trim().slice(0, 60) }))
      .slice(0, 5),
  };
}

/** The lines of one part, only the ones that are in it. */
export function cleanPart(raw, seconds) {
  const lines = Array.isArray(raw?.lines) ? raw.lines : [];
  const tenth = (n) => Math.round(Number(n) * 100) / 100;
  return lines
    .filter((l) => l && typeof l.text === 'string' && /[\p{L}\p{N}]/u.test(l.text) && Number.isFinite(Number(l.start)) && Number(l.start) >= 0 && Number(l.start) < seconds)
    .map((l) => ({ start: tenth(l.start), ...(Number(l.end) > Number(l.start) && Number(l.end) <= seconds + 0.5 ? { end: tenth(l.end) } : {}), text: l.text.replace(/\s+/g, ' ').replace(/^[\s"'“”]+|[\s"“”,.;:]+$/g, '').slice(0, 100) }))
    .filter((l) => l.text)
    .sort((a, b) => a.start - b.start)
    .slice(0, 24);
}

/** The most words a caption holds, and how long a breath is. */
const LINE_WORDS = 8;
const BREATH_SEC = 0.4;

/**
 * Words with their times, put into lines the way captions break: where they breathe, where a phrase ends, and never
 * more than eight. What's in brackets is somebody behind the lead, or not a word at all.
 * @param {{ text?: string, start?: number, end?: number, type?: string }[]} heard
 */
export function linesFromWords(heard) {
  const words = [];
  let aside = 0;
  for (const w of Array.isArray(heard) ? heard : []) {
    const said = String(w?.text ?? '');
    const opens = (said.match(/[([]/g) ?? []).length;
    const out = aside > 0 || opens > 0;
    aside = Math.max(0, aside + opens - (said.match(/[)\]]/g) ?? []).length);
    if (out || (w.type && w.type !== 'word') || !Number.isFinite(w.start)) continue;
    // An apostrophe is part of the word: 'cause, nothin'.
    const text = said.replace(/^[^\p{L}\p{N}'’$#@&]+|[^\p{L}\p{N}'’$%]+$/gu, '');
    if (/[\p{L}\p{N}]/u.test(text)) words.push({ text, start: w.start, end: Number.isFinite(w.end) ? w.end : w.start, stop: /[.!?]["”]?\s*$/.test(said) ? 2 : /[,;:—–-]\s*$/.test(said) ? 1 : 0 });
  }
  const runs = [];
  for (const [i, w] of words.entries()) {
    const last = words[i - 1];
    const run = runs.at(-1);
    // A comma after a word or two is no place to stop: "Yeah, I came up".
    if (!last || w.start - last.end >= BREATH_SEC || (last.stop === 2 && run.length >= 2) || (last.stop === 1 && run.length >= 3)) runs.push([w]);
    else run.push(w);
  }
  // Too long for one line: it breaks at its biggest gap, away from the ends, and nearest the middle when it's all one breath.
  const short = (run) => {
    if (run.length <= LINE_WORDS) return [run];
    let at = 0;
    let best = -Infinity;
    for (let i = 2; i <= run.length - 2; i++) {
      const score = run[i].start - run[i - 1].end - Math.abs(i - run.length / 2) * 0.01;
      if (score > best) [best, at] = [score, i];
    }
    return [...short(run.slice(0, at)), ...short(run.slice(at))];
  };
  return runs.flatMap(short).map((run) => ({ start: run[0].start, ...(run.length > 1 ? { end: run.at(-1).start } : {}), text: run.map((w) => w.text).join(' ') }));
}

/**
 * Asks one, and the next one too as soon as that fails or `ms` goes by. Whoever has words first wins. Hearing none is
 * an answer as well, once nobody else has heard any.
 * @param {(() => Promise<{ lines: unknown[] }>)[]} asks
 */
export function firstToHear(asks, ms) {
  return new Promise((resolve, reject) => {
    let left = asks.length;
    let next = 0;
    let none;
    let last;
    let timer;
    let over = false;
    const end = (answer) => {
      over = true;
      clearTimeout(timer);
      answer();
    };
    const ask = () => {
      clearTimeout(timer);
      const one = over ? undefined : asks[next++];
      if (!one) return;
      if (next < asks.length) timer = setTimeout(ask, ms);
      one().then(
        (heard) => {
          if (heard.lines.length) return end(() => resolve(heard));
          none = heard;
          done();
        },
        (err) => {
          last = err;
          done();
        },
      );
    };
    const done = () => {
      left -= 1;
      if (left) return ask();
      end(() => (none ? resolve(none) : reject(last)));
    };
    ask();
  });
}

/** How long a WAV file plays: all the sound that's in it, whatever its header says there is. Undefined for anything else. */
export function wavSeconds(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at) => (at + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(at, at + 4)) : '');
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return undefined;
  let rate = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    if (tag(at) === 'data') return rate ? (bytes.length - at - 8) / rate : undefined;
    // Channels, samples a second and bits in each: what one second of it takes.
    if (tag(at) === 'fmt ' && at + 24 <= bytes.length) rate = (view.getUint16(at + 10, true) * view.getUint32(at + 12, true) * view.getUint16(at + 22, true)) / 8;
    const size = view.getUint32(at + 4, true);
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** The same song named twice, loosely: case, "feat." and punctuation aside. */
const songKey = (s) => `${s.artist.toLowerCase().split(/[,&]| feat\.? | ft\.? /)[0].replace(/\W/g, '')}|${s.title.toLowerCase().replace(/\(.*?\)|\W/g, '')}`;

/** "Artist - Song (Official Video)" to "Song". */
export function videoSongTitle(videoTitle, artist) {
  const plain = String(videoTitle).replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/&amp;/g, '&').trim();
  const dash = plain.split(/\s[-–|]\s/);
  const song = dash.length > 1 && dash[0].toLowerCase().includes(String(artist).toLowerCase()) ? dash.slice(1).join(' - ') : plain;
  return song.trim().slice(0, 80);
}

/** Loose match: the search result is plausibly that artist's video, not a cover or a reaction. */
export function looksLikeTheVideo(item, ref) {
  const hay = `${item?.snippet?.title ?? ''} ${item?.snippet?.channelTitle ?? ''}`.toLowerCase();
  const artist = ref.artist.toLowerCase().split(/[,&]| feat\.? | ft\.? /)[0].trim();
  return !!artist && hay.includes(artist) && !/\b(reaction|reacts|cover|lyrics?|karaoke|instrumental|type beat)\b/.test(hay);
}

/**
 * @param {{ geminiKey?: string, youtubeKey?: string, falKey?: string, openaiKey?: string, model?: string, backupModel?: string, wordsModel?: string, fetch?: typeof fetch, pollMs?: number, patienceMs?: number }} cfg
 */
export function createSongRead(cfg) {
  const doFetch = cfg.fetch ?? fetch;
  const models = [cfg.model || 'gemini-3.8-flash', cfg.backupModel || 'gemini-3.6-flash'];

  /** One model, once. `signal`: somebody else already answered. */
  async function askGemini(model, parts, timeoutMs, config, signal) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await doFetch(`${GEMINI}/${model}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', ...config } }),
        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
      });
      const data = await res.json().catch(() => undefined);
      if (!res.ok) throw new ProviderError(data?.error?.message ?? `Gemini answered ${res.status}`, res.status);
      const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      const json = parseJson(text);
      if (!json) throw new ProviderError('The listener answered without a read.', 502);
      return json;
    } catch (err) {
      if (!signal?.aborted) console.error(`songread: ${model} failed`, err instanceof Error ? err.message : err);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function gemini(parts, timeoutMs, config) {
    let last;
    for (const model of models) {
      try {
        return await askGemini(model, parts, timeoutMs, config);
      } catch (err) {
        last = err;
      }
    }
    throw last instanceof ProviderError ? last : new ProviderError('The song read failed.', 502);
  }

  /**
   * Somebody who gives every word its time, whoever they are: put into lines here. The sound goes along in the
   * request, so it's never stored anywhere.
   */
  async function wordForWord(name, url, init, signal) {
    try {
      const res = await doFetch(url, { method: 'POST', ...init, signal: AbortSignal.any([AbortSignal.timeout(25_000), signal]) });
      const data = await res.json().catch(() => undefined);
      if (!res.ok || !Array.isArray(data?.words)) {
        const why = data?.error?.message ?? data?.detail;
        throw new ProviderError(typeof why === 'string' ? why : `It answered ${res.status}`, res.ok ? 502 : res.status);
      }
      return data.words;
    } catch (err) {
      if (!signal.aborted) console.error(`songread: ${name} failed`, err instanceof Error ? err.message : err);
      throw err;
    }
  }

  const scribe = (sound, signal) =>
    wordForWord('scribe', `${FAL}${cfg.wordsModel || 'fal-ai/elevenlabs/speech-to-text/scribe-v2'}`, {
      headers: { authorization: `Key ${cfg.falKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ audio_url: `data:audio/wav;base64,${sound}`, tag_audio_events: false, diarize: false }),
    }, signal);

  async function whisper(bytes, signal) {
    const form = new FormData();
    form.set('file', new Blob([bytes], { type: 'audio/wav' }), 'part.wav');
    form.set('model', 'whisper-1');
    form.set('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    // It spells the way it's spoken to.
    form.set('prompt', "Rap lyrics, every word the way it's said, cursing included: tryna, finna, ain't, y'all.");
    const words = await wordForWord('whisper', OPENAI, { headers: { authorization: `Bearer ${cfg.openaiKey}` }, body: form }, signal);
    return words.map((w) => ({ text: w.word, start: w.start, end: w.end }));
  }

  async function findVideo(ref) {
    const q = `${ref.artist} ${ref.title} official music video`;
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=3&videoEmbeddable=true&q=${encodeURIComponent(q)}&key=${encodeURIComponent(cfg.youtubeKey)}`;
    const res = await doFetch(url);
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `YouTube answered ${res.status}`, res.status);
    const item = (data?.items ?? []).find((it) => looksLikeTheVideo(it, ref));
    if (!item?.id?.videoId) return undefined;
    // The listener can misremember a title: the video found is the truth, so its song is the one named.
    const found = String(item.snippet?.title ?? '');
    const title = found.toLowerCase().includes(ref.title.toLowerCase()) ? ref.title : videoSongTitle(found, ref.artist) || ref.title;
    return { url: `https://www.youtube.com/watch?v=${item.id.videoId}`, title };
  }

  async function watch(videoUrl, theme) {
    const out = await gemini([{ file_data: { file_uri: videoUrl } }, { text: theme ? WATCH_STORY(theme) : WATCH }], 120_000);
    return (Array.isArray(out?.takeaways) ? out.takeaways : []).map((t) => String(t).slice(0, 120)).filter(Boolean).slice(0, 3);
  }

  /** Hands a big clip over as a file, asks about it, and takes the file down again, however that went. */
  async function withFile(bytes, mime, use) {
    const auth = { 'x-goog-api-key': cfg.geminiKey };
    const start = await doFetch(GEMINI_UPLOAD, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json', 'x-goog-upload-protocol': 'resumable', 'x-goog-upload-command': 'start', 'x-goog-upload-header-content-length': String(bytes.length), 'x-goog-upload-header-content-type': mime },
      body: JSON.stringify({ file: { display_name: 'clip' } }),
    });
    const to = start.headers.get('x-goog-upload-url');
    if (!start.ok || !to) throw new ProviderError(`The clip could not be handed over (${start.status}).`, 502);
    const put = await doFetch(to, { method: 'POST', headers: { 'x-goog-upload-offset': '0', 'x-goog-upload-command': 'upload, finalize' }, body: bytes });
    let file = (await put.json().catch(() => undefined))?.file;
    if (!put.ok || !file?.name) throw new ProviderError(`The clip could not be handed over (${put.status}).`, 502);
    try {
      // It gets gone through first: a few seconds for a short one.
      for (let i = 0; file.state === 'PROCESSING' && i < 40; i++) {
        await new Promise((r) => setTimeout(r, cfg.pollMs ?? 1500));
        const res = await doFetch(`${GEMINI_FILES}/${file.name}`, { headers: auth });
        file = { ...file, ...(await res.json().catch(() => undefined)) };
      }
      if (file.state === 'FAILED' || file.state === 'PROCESSING') throw new ProviderError('That clip could not be opened.', 502);
      return await use(file.uri);
    } finally {
      await doFetch(`${GEMINI_FILES}/${file.name}`, { method: 'DELETE', headers: auth }).catch(() => undefined);
    }
  }

  /** A file the app put in storage, in memory, unless it's too big to be one. */
  async function fetched(url, most, tooBig, what) {
    let host = '';
    try {
      host = new URL(String(url)).hostname;
    } catch {
      // checked below
    }
    if (!UPLOAD_HOSTS.test(host)) throw new ProviderError(`Send the ${what} as an uploaded file.`, 400);
    const res = await doFetch(url);
    if (!res.ok) throw new ProviderError(`The uploaded ${what} could not be read.`, 502);
    // Too big is said before it's all in memory, not after.
    if (Number(res.headers.get('content-length')) > most) {
      await res.body?.cancel().catch(() => undefined);
      throw new ProviderError(tooBig, 413);
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > most) throw new ProviderError(tooBig, 413);
    return { bytes, type: res.headers.get('content-type') || '' };
  }

  return {
    /** What this server can do: listen (Gemini), and find and watch the videos too (YouTube). */
    caps() {
      return cfg.geminiKey ? { listen: true, videos: !!cfg.youtubeKey } : null;
    },

    /**
     * Watches one video by its address and answers `brief`, as JSON: the first few minutes, at the size that
     * reads fastest. Asked in a way it doesn't take, it watches the whole thing.
     */
    async see(url, brief) {
      if (!cfg.geminiKey) throw new ProviderError('Watching a link is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const file_data = { file_uri: url };
      try {
        return await gemini([{ file_data, video_metadata: { start_offset: '0s', end_offset: `${WATCH_SEC}s`, fps: looksFor(WATCH_SEC) } }, { text: brief }], 100_000, { mediaResolution: 'MEDIA_RESOLUTION_LOW' });
      } catch (err) {
        if (err?.status !== 400) throw err;
        return gemini([{ file_data }, { text: brief }], 120_000);
      }
    },

    /**
     * Watches a clip the app put in storage and answers `brief`, as JSON: all of it, moving, with its sound.
     * @param {{ url: string, mime?: string, seconds?: number }} clip
     */
    async seeClip(clip, brief) {
      if (!cfg.geminiKey) throw new ProviderError('Watching a clip is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const { bytes, type } = await fetched(clip.url, MAX_CLIP, 'That clip is too big to watch. Trim it, or show me a shorter one.', 'clip');
      const mime = [clip.mime, type].map((x) => String(x ?? '').split(';')[0].trim().toLowerCase()).find((x) => CLIP_TYPES.includes(x)) ?? 'video/mp4';
      const seconds = Number(clip.seconds) > 0 ? Number(clip.seconds) : undefined;
      const video_metadata = { fps: looksFor(seconds), ...(seconds > WATCH_SEC ? { start_offset: '0s', end_offset: `${WATCH_SEC}s` } : {}) };
      const ask = async (part) => {
        try {
          return await gemini([{ ...part, video_metadata }, { text: brief }], 100_000, { mediaResolution: 'MEDIA_RESOLUTION_LOW' });
        } catch (err) {
          if (err?.status !== 400) throw err;
          return gemini([part, { text: brief }], 100_000);
        }
      };
      if (bytes.length <= CLIP_IN_REQUEST) return ask({ inline_data: { mime_type: mime, data: bytes.toString('base64') } });
      return withFile(bytes, mime, (uri) => ask({ file_data: { mime_type: mime, file_uri: uri } }));
    },

    /** Whether the words of a part can be heard here: any one listener will do. */
    hears() {
      return !!(cfg.geminiKey || cfg.falKey || cfg.openaiKey);
    },

    /**
     * The words of one part of a song, listened to up close: fifteen seconds of it come back in a few, and a
     * lot closer to the beat than out of three minutes. `bytes` is that part, as WAV. When whoever's listening is
     * busy or slow, somebody from another company is asked as well, and the first with the words wins. `again`: it
     * didn't come out last time, so the others go first.
     */
    async part(bytes, seconds, { again } = {}) {
      const sound = Buffer.from(bytes).toString('base64');
      const parts = [{ inline_data: { mime_type: 'audio/wav', data: sound } }, { text: PART(Math.round(seconds * 10) / 10) }];
      const enough = new AbortController();
      const listen = (model) => async () => {
        const raw = await askGemini(model, parts, 25_000, { thinkingConfig: { thinkingLevel: 'low' } }, enough.signal).catch((err) => {
          if (err?.status !== 400) throw err;
          return askGemini(model, parts, 25_000, undefined, enough.signal);
        });
        return { lines: cleanPart(raw, seconds) };
      };
      const [first, lite, backup, last] = cfg.geminiKey ? [models[0], LITE[0], models[1], LITE[1]].map(listen) : [];
      const inLines = (ask) => async () => ({ lines: cleanPart({ lines: linesFromWords(await ask()) }, seconds) });
      const others = [
        cfg.falKey && inLines(() => scribe(sound, enough.signal)),
        cfg.openaiKey && Date.now() < WHISPER_ENDS && inLines(() => whisper(bytes, enough.signal)),
      ];
      const ears = (again ? [...others, lite, first, backup, last] : [first, ...others, lite, backup, last]).filter(Boolean);
      if (!ears.length) throw new ProviderError('Hearing the words is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      try {
        return await firstToHear(ears, cfg.patienceMs ?? PATIENCE_MS);
      } catch {
        // What they said is in the log. It's about their service, so it means nothing to an artist.
        throw new ProviderError("The words didn't come through. Try again in a minute.", 502, 'NOT_HEARD');
      } finally {
        enough.abort();
      }
    },

    /**
     * `videos: false`: only listen, for something quick that needs the words and the feel. No videos are
     * looked for or watched, so it's back in half the time and uses none of the day's searches.
     * @param {{ audioUrl: string, mime?: string, videos?: boolean }} input
     */
    async read(input) {
      if (!cfg.geminiKey) throw new ProviderError('The song read is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const { bytes, type } = await fetched(input.audioUrl, MAX_AUDIO, 'That song file is too big to read. Try an MP3.', 'song');
      const mime = /^audio\//.test(String(input.mime)) ? input.mime : type || 'audio/mpeg';

      const read = cleanRead(await gemini([{ inline_data: { mime_type: mime, data: bytes.toString('base64') } }, { text: LISTEN }], 120_000));

      // The first three songs that sound like it and the first two that say the same thing, each
      // with a real video, all watched side by side.
      const similar = [];
      if (cfg.youtubeKey && input.videos !== false) {
        const seen = new Set();
        const lists = [
          { refs: read.soundsLike.slice(0, 5), want: 3, match: 'sound' },
          { refs: read.saysLike.filter((s) => !read.soundsLike.some((t) => songKey(t) === songKey(s))).slice(0, 4), want: 2, match: 'words' },
        ];
        let searches = 0;
        search: for (const list of lists) {
          let found = 0;
          for (const ref of list.refs) {
            if (found >= list.want) break;
            // The video search only gives out about a hundred a day, for everybody.
            if (searches++ >= MAX_SEARCHES) break search;
            try {
              const video = await findVideo(ref);
              if (!video || seen.has(video.url)) continue;
              seen.add(video.url);
              found += 1;
              const { theme, ...song } = ref;
              similar.push({ ...song, title: video.title, videoUrl: video.url, match: list.match, ...(list.match === 'words' && theme ? { why: theme } : {}) });
            } catch (err) {
              console.error('songread: video search failed', err instanceof Error ? err.message : err);
              break search;
            }
          }
        }
        await Promise.all(
          similar.map(async (ref) => {
            ref.takeaways = await watch(ref.videoUrl, ref.match === 'words' ? ref.why || read.themes[0] : undefined).catch(() => []);
          }),
        );
      }
      const { soundsLike, saysLike, ...rest } = read;
      return {
        ...rest,
        // No videos to be had today: the songs themselves are still worth naming.
        similar: similar.length
          ? similar
          : [
              ...soundsLike.slice(0, 3).map((s) => ({ ...s, match: 'sound', takeaways: [] })),
              ...saysLike.slice(0, 2).map(({ theme, ...s }) => ({ ...s, match: 'words', ...(theme ? { why: theme } : {}), takeaways: [] })),
            ],
      };
    },
  };
}

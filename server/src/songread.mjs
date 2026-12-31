// The director's read of a song, live: Gemini listens to the artist's track and gives genre, mood,
// key, tempo, how the energy moves and how much the vocal carries it, the words with their times,
// what the song is about, released songs with a similar sound, and released songs that say the
// same thing (the lyrics match). For those, YouTube finds the official videos (YOUTUBE_API_KEY), and Gemini watches
// each one for what the video does: shots, pacing, places, color. The plan takes that as
// inspiration for the feel only, never as shots to copy.
//
// The song comes along in the request, so it isn't stored anywhere. One that's too long for that goes to fal storage
// (a signed upload, so a big file never passes through this server), and this server reads it from there.
//
// Checked against https://ai.google.dev/gemini-api/docs/models and the audio and video
// understanding guides on 2026-12-01: generateContent on gemini-3.8-flash (stable), with
// gemini-3.6-flash as the backup; audio inline up to about 20 MB a request; YouTube URLs as file_data.
//
// The words of a hook go on the screen while somebody's standing there, so they don't hang on one company having a
// good day: ElevenLabs' Scribe on fal is the other pair of ears (checked on 2026-12-29 against fal's published
// client 1.11 and https://fal.ai/models/fal-ai/elevenlabs/speech-to-text/scribe-v2: $0.008 a minute, a data URI is fine).
// Google's own key is on its free plan: only so many asks a day, and a song can sit in its line for minutes. The same
// models are on fal, and the sound can go along in the request there too, so that's where it goes first
// (https://fal.ai/models/openrouter/router/audio/api, 2026-12-30). Google's is asked when that's slow, says no or is empty.
// After that it's OpenAI's whisper-1, $0.006 a minute and the only one of theirs that times every word. They switch it
// off on February 26, 2027 (https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions).
//
// They have to be the right words too, and right when they're said. Google's gemini-3.5-transcribe listens to the part
// three times at once, at three speeds (https://ai.google.dev/gemini-api/docs/generate-content/transcribe, stable on
// 2026-11-02): it's back in a second or two, and it hears some of it differently every time. Scribe comes along when it
// can, and when they can't, the big ones that follow what a song is about take over, with the voice brought forward
// (`sound.mjs`). All of them get more of the song than goes on the screen, and its title. Then somebody who knows how rap
// goes works out what was really said (`settle.mjs`), or, when there's nobody, it's the likeliest way anybody heard it.
// Every word is put where it is in the sound (`align.mjs`), because nobody who hears words can be trusted with when.

import { onlyIfSaid, onTheWord, otherWays, soundsIn, stayClose, waysToHear } from './align.mjs';
import { midLine, songWords, startLine } from './alike.mjs';
import { ProviderError } from './beeble.mjs';
import { PLAYERS } from './claude.mjs';
import { settle, songName } from './settle.mjs';
import { atSpeed, openWav, plainWav, voiceForward } from './sound.mjs';
import { leadOnly, unstarred } from './unstar.mjs';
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
/** Google's one for speech, and nothing else. It writes down what's said, with no times and no lines. */
const TRANSCRIBE = 'gemini-3.5-transcribe';
/**
 * What it can listen out for besides the title: what's in half of all rap, and gets written down as something else. Never
 * something short that sounds like plain words: with "gon'" and "I'ma" on here, it heard "guns" and "I might" as those.
 */
const RAP = ['finna', 'tryna', "ain't", "y'all", 'lil', 'opps', 'racks', 'bands', 'drip', 'shawty', 'twin', 'Harley', 'Wraith', 'Maybach', 'Lambo', 'Hellcat', 'Trackhawk', 'Urus', 'Bentley', 'Rollie', 'Patek', 'AP', 'VVS', 'Cuban', 'Glock', 'Draco', 'gnarly'];
/** The day whisper-1 goes. From then on it isn't asked. */
const WHISPER_ENDS = Date.UTC(2027, 1, 26);
/** What Google says when a key's used up what its plan gives it. */
const USED_UP = /quota|billing/i;
/** How long fal has with a song before Google's own is asked for it too. */
const HEDGE_MS = 20_000;
/** The same for watching a video, which takes longer. */
const WATCH_HEDGE_MS = 40_000;
/** Past this long, a clip is only watched by whoever can stop after `WATCH_SEC`. */
const LONG_CLIP_SEC = 600;
/** How long whoever's listening to a hook's words has before somebody else is asked too. They're usually back in four seconds. */
const PATIENCE_MS = 6000;
/** How long the first one back waits for the others. */
const GRACE_MS = 6000;
/** And how long two of them wait for one more. */
const ONE_MORE_MS = 2000;
/** Video searches one song read can use. */
const MAX_SEARCHES = 6;
const MAX_AUDIO = 18 * 1024 * 1024;
/** The biggest song that comes along in the request. The host stops at 4.5 MB, and the app keeps under it (`MOST_SONG_BYTES` in src/media/ulaw.ts). */
export const MAX_SONG = 4.4 * 1024 * 1024;
/** The biggest clip that gets watched. The app keeps to it too (`MOST_CLIP_MB` in src/live/showing.ts). */
export const MAX_CLIP = 100 * 1024 * 1024;
/** Past this a clip goes up as a file of its own: a request can be 20 MB, and what's in it grows by a third on the way. */
const CLIP_IN_REQUEST = 13 * 1024 * 1024;
const MOODS = ['aggressive', 'energetic', 'uplifting', 'dark', 'sad', 'romantic', 'chill', 'sexy', 'scary'];
/** Where the app's uploads go. Nothing else is fetched from here. */
export const UPLOAD_HOSTS = /(^|\.)(fal\.media|fal\.run|fal\.ai)$/i;

const LISTEN = (name) => `You are a music video director listening to an artist's song${name ? ` called "${name}"` : ''} before planning the video.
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
- lyrics: every sung or rapped line as you hear it, in order, with start = seconds into the song when the line begins. Write only what is said; leave out ad-libs you can't make out. Only half hear a word? Go by how it sounds, then by the rhyme: bars close together rhyme, often on the vowel alone. Cars, brands, places, people and slang are likelier than a strange everyday phrase${name ? ', and the title is usually said in the hook, spelled the way it is here' : ''}. A hook says the same words every time it comes around. Empty if there are no words.
- themes: 2 or 3 things the song is about, from its words, each under 6 words, plain, like "Coming up from nothing", "Loyalty to the day ones", "Missing someone who left".
- soundsLike: up to 6 released songs by real artists with a similar sound, energy and era, that have an official music video. Only songs you are sure exist. Never this artist's own song.
- saysLike: up to 5 released songs by real artists whose lyrics are about the same thing as this song, any sound, that have an official music video; theme = the shared idea in under 8 words. Only songs you are sure exist and are sure are about that. Never this artist's own song, and none already in soundsLike.`;

/** The longest part anybody can send to have its words heard: a hook runs thirty seconds, give or take a bar. */
export const MAX_PART_SEC = 36;
/** That much sound as the app sends it: one channel, 16 bits, up to 24,000 times a second, and room for a header. */
export const MAX_PART = MAX_PART_SEC * 48_000 + 4096;

const PART = (seconds, { from, to }, name, forward) => `This is ${seconds} seconds cut out of a song${name ? ` called "${name}"` : ''}${forward ? ', with the voice brought forward' : ''}. Write down what the lead vocal says, for the words on the screen of a music video.
Answer only with JSON: {"lines": [{"start": number, "text": string}]}
- One line for each phrase, the way captions break: where they breathe or the bar ends, 2 to 8 words each, in order.
- start = seconds into this clip when the first word of the line starts, about.${
  from > 0.2 || to < seconds - 0.2 ? `\n- Write down all of it. What's between ${from} and ${to} seconds goes on the screen, so take the most care there: the rest is so you can follow the song.` : ''
}
- Only what's really said, spelled how the artist says it ("tryna", "finna", "ain't"), cursing included and never starred out. No ad-libs from behind the lead, no brackets, nothing at the end of a line.
- Only half hear a word? Go by how it sounds, then by the rhyme: bars close together rhyme, often on the vowel alone, for a few lines running. Cars, brands, jewelry, places, people and slang are likelier than a strange everyday phrase.${
  name ? "\n- The title, or part of it, is often said in the hook: spell it that way. A \"V2\" or \"final\" in it isn't said." : ''
}
- Still can't make a word out? Write what it sounds like. Where the clip starts or stops in the middle of a line, write only the words that are in it.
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
      .map((l) => ({ start: Math.round(Number(l.start) * 10) / 10, text: unstarred(l.text).replace(/\s+/g, ' ').trim().slice(0, 140) }))
      .filter((l) => l.text)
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
    .filter((l) => l && typeof l.text === 'string' && Number.isFinite(Number(l.start)) && Number(l.start) >= 0 && Number(l.start) < seconds)
    .map((l) => ({ start: tenth(l.start), ...(Number(l.end) > Number(l.start) && Number(l.end) <= seconds + 0.5 ? { end: tenth(l.end) } : {}), text: unstarred(leadOnly(l.text)).replace(/\s+/g, ' ').replace(/^[\s"'“”]+|[\s"“”,.;:]+$/g, '').slice(0, 100) }))
    .filter((l) => /[\p{L}\p{N}]/u.test(l.text))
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
    const text = unstarred(said).replace(/^[^\p{L}\p{N}'’$#@&]+|[^\p{L}\p{N}'’$%]+$/gu, '');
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

/** About how many beats of the mouth it takes to say something. The e at the end of "one" isn't one. */
const syllables = (text) => Math.max(1, (text.toLowerCase().replace(/([aeiouy][^aeiouy\W]+)e\b/g, '$1').match(/[aeiouy]+/g) ?? []).length);

/**
 * What was said by somebody who says nothing about when: a phrase at a time, commas and all, as if it was said evenly
 * from start to finish.
 */
export function phrases(text, seconds) {
  const said = unstarred(leadOnly(text))
    .split(/\n+/)
    .map((l) => l.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)))
    .filter((l) => l.length)
    // Where they went to a new line is a place to stop, whatever's at the end of it.
    .flatMap((l) => [...l.slice(0, -1), /[.!?]$/.test(l.at(-1)) ? l.at(-1) : `${l.at(-1).replace(/[,;:]$/, '')}.`]);
  const total = said.reduce((n, w) => n + syllables(w), 0);
  let before = 0;
  const out = [];
  for (const [i, w] of said.entries()) {
    const start = Math.round(((seconds * before) / total) * 100) / 100;
    before += syllables(w);
    if (!i || /[.!?,;:]$/.test(said[i - 1])) out.push({ start, text: w });
    else Object.assign(out.at(-1), { end: start, text: `${out.at(-1).text} ${w}` });
  }
  return out;
}

/** Two that fit the sound this close to each other fit it the same. */
const ABOUT_AS_WELL = 0.1;
/** Speeds that made it hear Avery's hook differently (Dec 30, 2026): "picture me gnarly" at the first, "guns sparking" at the second. */
const QUICK = 1.06;
const SLOW = 0.88;

/** Why somebody couldn't, in as few words as it takes: nobody's name, and nothing they said. */
const whyNot = (err) => [err?.status ?? err?.name ?? 'no', /limit: (\d+)/.exec(err?.message ?? '')?.[0]].filter(Boolean).join(', ');

/** Phrases into lines: broken where they really breathe, once it's known when every word is said. */
const inBreaths = (lines) =>
  linesFromWords(
    lines.flatMap((l, n) => {
      const words = l.text.split(' ');
      const step = words.length > 1 ? ((l.end ?? l.start) - l.start) / (words.length - 1) : 0;
      // Said right after the one before it, it's the same line, and a new sentence only to whoever wrote it down.
      if (l.at && l.at[0] - (lines[n - 1]?.till?.at(-1) ?? -Infinity) < BREATH_SEC) words[0] = midLine(words[0]);
      return words.map((text, i) => ({ text, start: l.at?.[i] ?? l.start + i * step, end: l.till?.[i] ?? l.start + (i + 0.8) * step }));
    }),
  );

/** Nobody says this many syllables in a second. */
const TOO_FAST = 9;

/**
 * Lines with only somebody's word for when they are. When that can't be, because they'd all be said at a speed nobody
 * can rap at, they're spread evenly over the whole sound instead: close enough to read along.
 */
export function unrushed(lines, seconds) {
  const span = lines.length > 1 ? lines.at(-1).start - lines[0].start : 0;
  const said = lines.slice(0, -1).reduce((n, l) => n + syllables(l.text), 0);
  if (lines.length < 3 || said <= span * TOO_FAST) return lines;
  const total = said + syllables(lines.at(-1).text);
  let before = 0;
  return lines.map(({ text }) => {
    const start = (seconds * before) / total;
    before += syllables(text);
    return { start: Math.round(start * 100) / 100, text };
  });
}

/** A word that starts right on a cut belongs to what comes after it. The app keeps to it too (`EARLY` in src/engine/words.ts). */
const EARLY = 0.08;

/** What's left of a line that started before the part is gone from the screen before anybody has read it. */
const TAIL_SEC = 0.6;

/**
 * Only what's said between two moments, counted from the first of them. A line that runs over one of the edges keeps
 * the words on this side of it, going by when each one is said, or by where they'd fall if it was said evenly.
 */
export function inPart(lines, { from, to }) {
  const round = (n) => Math.round(Math.max(0, n) * 100) / 100;
  return lines.flatMap((l, i) => {
    const words = l.text.split(' ');
    const last = l.end ?? l.start + (words.length - 1) * 0.3;
    const at = (i) => l.at?.[i] ?? (words.length > 1 ? l.start + ((last - l.start) * i) / (words.length - 1) : l.start);
    const mine = words.map((text, i) => ({ text, t: at(i) })).filter((w) => w.t >= from - EARLY && w.t < to - EARLY);
    if (!mine.length) return [];
    // A word or two of a line that starts or ends somewhere else is nothing to read, and neither is its tail end.
    const cut = mine.length < words.length;
    // The start of a sentence that goes on after the cut, with a breath in it, is the same thing.
    const next = lines[i + 1];
    if (mine.length <= 2 && l.till && next?.at && next.start >= to - EARLY && next.start - l.till.at(-1) < BREATH_SEC) return [];
    if (cut && mine.length <= 2 && mine.length * 2 <= words.length) return [];
    if (cut && at(0) < from - EARLY && mine.at(-1).t < from + TAIL_SEC) return [];
    return [
      {
        start: round(mine[0].t - from),
        // Its last word where that's known, or where this side of the cut has one.
        ...(mine.length > 1 && (l.end || mine.length < words.length) ? { end: round(mine.at(-1).t - from) } : {}),
        text: mine.map((w) => w.text).join(' '),
        ...(l.at ? { at: mine.map((w) => round(w.t - from)) } : {}),
        // The other ways to hear it are of all of it.
        ...(l.or && !cut ? { or: l.or } : {}),
      },
    ];
  });
}

/**
 * Asks the first `want` of them at once, and the next one as soon as somebody fails, or when `ms` goes by and nobody's
 * back. Everybody who heard words, in the order they're listed, once there's `want` of them, `grace` after the first, or
 * `more` after the second.
 * Hearing none is an answer as well, once nobody else has heard any.
 * @param {(() => Promise<{ lines: unknown[] }>)[]} asks
 */
export function listenAll(asks, { want = 1, ms, grace = 0, more = grace }) {
  return new Promise((resolve, reject) => {
    const heard = [];
    let next = 0;
    let running = 0;
    let none;
    let last;
    let patience;
    let waiting;
    let sooner;
    let over = false;
    const end = (answer) => {
      over = true;
      clearTimeout(patience);
      clearTimeout(waiting);
      clearTimeout(sooner);
      answer();
    };
    const finish = () => end(() => resolve(heard.sort((a, b) => a.turn - b.turn).map((h) => h.heard)));
    const ask = () => {
      clearTimeout(patience);
      if (over || next >= asks.length) return;
      const turn = next++;
      running += 1;
      if (next < asks.length && !heard.length) patience = setTimeout(ask, ms);
      asks[turn]().then(
        (one) => {
          running -= 1;
          if (over) return;
          if (!one.lines.length) {
            none = one;
            return lost();
          }
          heard.push({ turn, heard: one });
          clearTimeout(patience);
          if (heard.length >= want) return finish();
          waiting ??= setTimeout(finish, grace);
          if (heard.length === 2) sooner = setTimeout(finish, more);
          if (!running) lost();
        },
        (err) => {
          running -= 1;
          last = err;
          if (!over) lost();
        },
      );
    };
    // One of them is no help: somebody takes their place, while there's anybody left.
    const lost = () => {
      if (next < asks.length) return ask();
      if (running) return;
      if (heard.length) return finish();
      end(() => (none ? resolve([none]) : reject(last)));
    };
    for (let i = Math.min(want, asks.length); i > 0; i--) ask();
  });
}

/** How long a WAV file plays: all the sound that's in it, whatever its header says there is. Undefined for anything else. */
export const wavSeconds = (bytes) => openWav(bytes)?.seconds;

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
 * @param {{ geminiKey?: string, youtubeKey?: string, falKey?: string, dry?: () => boolean, hedgeMs?: number, openaiKey?: string, model?: string, backupModel?: string, wordsModel?: string, fetch?: typeof fetch, pollMs?: number, patienceMs?: number, graceMs?: number, settleMs?: number, claude?: { apiKey: string, fetch?: typeof fetch, wordsModel?: string } }} cfg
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

  const soundOf = (parts) => parts.find((p) => /^audio\//.test(p.inline_data?.mime_type ?? ''))?.inline_data;

  /** The same model, off fal's account. Only for sound. */
  async function askOnFal(model, parts, timeoutMs, signal) {
    const sound = soundOf(parts);
    const prompt = parts.map((p) => p.text ?? '').join('\n').trim();
    try {
      const res = await doFetch(`${FAL}openrouter/router/audio`, {
        method: 'POST',
        headers: { authorization: `Key ${cfg.falKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ audio_url: `data:${sound.mime_type};base64,${sound.data}`, prompt, model: `google/${model}` }),
        signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => undefined);
      if (!res.ok) throw new ProviderError(typeof data?.detail === 'string' ? data.detail : `It answered ${res.status}`, res.status);
      const json = parseJson(data?.output);
      if (!json) throw new ProviderError('The listener answered without a read.', 502);
      return json;
    } catch (err) {
      if (!signal?.aborted) console.error(`songread: ${model} on fal failed`, err instanceof Error ? err.message : err);
      throw err;
    }
  }

  /**
   * One model, wherever it answers first. Sound goes to fal, and to Google's own too when nothing's come back in a while
   * or fal says no. Whoever's still at it when there's an answer is let go.
   */
  async function ask(model, parts, timeoutMs, config, signal) {
    if (!cfg.falKey || !soundOf(parts) || cfg.dry?.()) return askGemini(model, parts, timeoutMs, config, signal);
    const done = new AbortController();
    const either = signal ? AbortSignal.any([signal, done.signal]) : done.signal;
    const paid = askOnFal(model, parts, timeoutMs, either);
    if (!cfg.geminiKey) return paid;
    const free = new Promise((resolve, reject) => {
      let asked = false;
      const go = () => {
        clearTimeout(timer);
        if (asked || either.aborted) return;
        asked = true;
        askGemini(model, parts, timeoutMs, config, either).then(resolve, reject);
      };
      const timer = setTimeout(go, cfg.hedgeMs ?? HEDGE_MS);
      paid.catch(go);
      either.addEventListener('abort', () => (clearTimeout(timer), reject(either.reason)), { once: true });
    });
    try {
      return await Promise.any([paid, free]);
    } catch (err) {
      throw err?.errors?.find((e) => e instanceof ProviderError && !USED_UP.test(e.message)) ?? err?.errors?.[0] ?? err;
    } finally {
      done.abort();
      free.catch(() => undefined);
    }
  }

  /** Watches a video by its address, off fal's account: one in storage, or a YouTube one. */
  async function watchOnFal(url, brief, timeoutMs) {
    let last;
    for (const model of models) {
      try {
        const res = await doFetch(`${FAL}openrouter/router/video`, {
          method: 'POST',
          headers: { authorization: `Key ${cfg.falKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ video_urls: [url], prompt: brief, model: `google/${model}` }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json().catch(() => undefined);
        if (!res.ok) throw new ProviderError(typeof data?.detail === 'string' ? data.detail : `It answered ${res.status}`, res.status);
        const json = parseJson(data?.output);
        if (!json) throw new ProviderError('The watcher answered without saying anything.', 502);
        return json;
      } catch (err) {
        last = err;
        console.error(`songread: ${model} on fal would not watch it`, err instanceof Error ? err.message : err);
      }
    }
    throw last;
  }

  /** Whoever answers first. The second one's asked when the first says no, or when it's had a while and nothing's come back. */
  async function either(first, second) {
    if (!first || !second) return (first ?? second)();
    const one = first();
    const two = new Promise((resolve, reject) => {
      let asked = false;
      const go = () => {
        clearTimeout(timer);
        if (asked) return;
        asked = true;
        second().then(resolve, reject);
      };
      const timer = setTimeout(go, cfg.watchHedgeMs ?? WATCH_HEDGE_MS);
      one.then(() => clearTimeout(timer), go);
    });
    try {
      return await Promise.any([one, two]);
    } catch (err) {
      throw err?.errors?.toReversed().find((e) => e instanceof ProviderError && !USED_UP.test(e.message)) ?? err?.errors?.[0] ?? err;
    }
  }
  /** How long a video on YouTube runs, in seconds. Nothing when there's no way to know. */
  async function runs(url) {
    const id = /[?&]v=([\w-]{11})/.exec(url)?.[1];
    if (!id || !cfg.youtubeKey) return undefined;
    try {
      const res = await doFetch(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${id}&key=${encodeURIComponent(cfg.youtubeKey)}`, { signal: AbortSignal.timeout(5000) });
      const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec((await res.json())?.items?.[0]?.contentDetails?.duration ?? '');
      return m ? [86400, 3600, 60, 1].reduce((sum, each, i) => sum + each * (Number(m[i + 1]) || 0), 0) || undefined : undefined;
    } catch {
      return undefined;
    }
  }

  /** The paid way to watch, when there's something to pay with. */
  const paidEyes = (url, brief) => (cfg.falKey && !cfg.dry?.() ? () => watchOnFal(url, brief, 100_000) : undefined);

  async function gemini(parts, timeoutMs, config) {
    let last;
    for (const model of models) {
      try {
        return await ask(model, parts, timeoutMs, config);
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

  /** What's in the sound, listened for right here. It keeps this server busy for seconds at a time, so whoever else is being asked goes first. */
  const sounds = (bytes) => new Promise((r) => setTimeout(r, cfg.sounds ? 0 : 700)).then(() => (cfg.sounds ?? soundsIn)(bytes));

  /** What somebody heard, where it is in the sound, and how well it fits. `rough`: it came with no times at all. */
  function placed(heard, sound) {
    // Its commas aren't where the lines are, so neither are its big letters.
    const lines = heard.rough ? inBreaths(onTheWord(heard.lines, sound)?.lines ?? heard.lines).map((l) => ({ ...l, text: startLine(l.text) })) : heard.lines;
    return { ...heard, lines, ...onTheWord(lines, sound) };
  }

  /**
   * What was really said and when, out of what everybody heard. One hearing is the one to go by; what the others heard
   * goes along with it, and so do the other ways to hear each line. Undefined when there's no sound to go by.
   */
  async function saidIn(base, others, sound, name, ms) {
    const settled = await settle(cfg.claude, base.lines, others.map((h) => h.lines), name, ms);
    // Nobody there to work it out: every line's the likeliest way anybody heard it.
    const ways = waysToHear(base.lines, others.map((h) => h.lines), sound, name);
    const said = settled ? stayClose(base.lines, settled, sound) : ways.map((w) => w[0].text);
    const lines = base.lines.flatMap((l, i) => {
      if (said[i] === undefined) return [];
      const or = sound ? otherWays(ways[i], said[i]) : [];
      return [{ ...(said[i] === l.text ? l : { start: l.start, ...(l.end ? { end: l.end } : {}), text: said[i] }), ...(or.length ? { or } : {}) }];
    });
    const onTime = onTheWord(lines, sound)?.lines;
    return { lines, onTime: onTime && onlyIfSaid(onTime, [base, ...others].map((h) => h.lines), sound) };
  }

  /** Google's one for speech: every word, in a row. */
  async function transcribe(sound, name, signal, ms = 25_000, list = RAP) {
    const res = await doFetch(`${GEMINI}/${cfg.transcribeModel || TRANSCRIBE}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: 'audio/wav', data: sound } }] }],
        generationConfig: { audioTranscriptionConfig: { mode: 'VERBATIM', customVocabulary: [...(name ? [name, ...name.split(' ').filter((w) => w.length > 3)] : []), ...list] } },
      }),
      signal: signal ? AbortSignal.any([AbortSignal.timeout(ms), signal]) : AbortSignal.timeout(ms),
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `It answered ${res.status}`, res.status);
    return (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join(' ');
  }

  /** It can be told what to listen for: up to fifty letters of it. */
  const scribe = (sound, signal, name) =>
    wordForWord('scribe', `${FAL}${cfg.wordsModel || 'fal-ai/elevenlabs/speech-to-text/scribe-v2'}`, {
      headers: { authorization: `Key ${cfg.falKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ audio_url: `data:audio/wav;base64,${sound}`, tag_audio_events: false, diarize: false, ...(name && name.length <= 50 ? { keyterms: [name] } : {}) }),
    }, signal);

  async function whisper(bytes, signal, name) {
    const form = new FormData();
    form.set('file', new Blob([bytes], { type: 'audio/wav' }), 'part.wav');
    form.set('model', 'whisper-1');
    form.set('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    // It spells the way it's spoken to.
    form.set('prompt', `${name ? `${name}. ` : ''}Rap lyrics, every word the way it's said, cursing included: tryna, finna, ain't, y'all.`);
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

  /** Only what the app put in storage gets opened, by anybody. */
  function ours(url, what) {
    let host = '';
    try {
      host = new URL(String(url)).hostname;
    } catch {
      // checked below
    }
    if (!UPLOAD_HOSTS.test(host)) throw new ProviderError(`Send the ${what} as an uploaded file.`, 400);
  }

  /** A file the app put in storage, in memory, unless it's too big to be one. */
  async function fetched(url, most, tooBig, what) {
    ours(url, what);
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
      return cfg.geminiKey || cfg.falKey ? { listen: true, videos: !!(cfg.geminiKey && cfg.youtubeKey) } : null;
    },

    /**
     * Watches one video by its address and answers `brief`, as JSON: the first few minutes, at the size that
     * reads fastest. Asked in a way it doesn't take, it watches the whole thing.
     */
    async see(url, brief) {
      if (!cfg.geminiKey && !cfg.falKey) throw new ProviderError('Watching a link is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const file_data = { file_uri: url };
      const own = async () => {
        try {
          return await gemini([{ file_data, video_metadata: { start_offset: '0s', end_offset: `${WATCH_SEC}s`, fps: looksFor(WATCH_SEC) } }, { text: brief }], 100_000, { mediaResolution: 'MEDIA_RESOLUTION_LOW' });
        } catch (err) {
          if (err?.status !== 400) throw err;
          return gemini([{ file_data }, { text: brief }], 120_000);
        }
      };
      // The paid one watches all of it, whatever that costs. One that runs long, or that nobody can say how long it
      // runs, goes to whoever can stop after the first few minutes.
      const paid = paidEyes(url, brief);
      const seconds = paid ? await runs(url) : undefined;
      if (seconds > LONG_CLIP_SEC && !cfg.geminiKey) throw new ProviderError("That one's too long for me to sit through. Screen record the part you love and show me that.", 413, 'CANT_WATCH');
      return seconds && seconds <= LONG_CLIP_SEC ? either(paid, cfg.geminiKey ? own : undefined) : either(cfg.geminiKey ? own : undefined, seconds ? undefined : paid);
    },

    /**
     * Watches a clip the app put in storage and answers `brief`, as JSON: all of it, moving, with its sound.
     * @param {{ url: string, mime?: string, seconds?: number }} clip
     */
    async seeClip(clip, brief) {
      if (!cfg.geminiKey && !cfg.falKey) throw new ProviderError('Watching a clip is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      ours(clip.url, 'clip');
      const seconds = Number(clip.seconds) > 0 ? Number(clip.seconds) : undefined;
      // It's in storage already, so it's watched right there. A long one goes to whoever can stop after the first few minutes.
      return either(seconds > LONG_CLIP_SEC && cfg.geminiKey ? undefined : paidEyes(clip.url, brief), cfg.geminiKey ? () => this.seeOwn(clip, brief, seconds) : undefined);
    },

    /** The same on Google's own account: the clip goes along in the request, or as a file when it's too big for one. */
    async seeOwn(clip, brief, seconds) {
      const { bytes, type } = await fetched(clip.url, MAX_CLIP, 'That clip is too big to watch. Trim it, or show me a shorter one.', 'clip');
      const mime = [clip.mime, type].map((x) => String(x ?? '').split(';')[0].trim().toLowerCase()).find((x) => CLIP_TYPES.includes(x)) ?? 'video/mp4';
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
     * lot closer to the beat than out of three minutes. `bytes` is that part, as WAV, with some of the song around it:
     * `over` is the piece that's wanted, in seconds into it, and what comes back counts from there. Two of them listen
     * at once, and somebody from another company takes the place of one that's busy or slow. `again`: it didn't come
     * out last time, so the others go first.
     */
    async part(bytes, seconds, { again, over, title, why } = {}) {
      const want = over ?? { from: 0, to: seconds };
      const name = songName(title);
      const long = Math.round(seconds * 10) / 10;
      const plain = Buffer.from(bytes).toString('base64');
      const listening = sounds(bytes);
      const enough = new AbortController();
      const listen = (model, forward = true) => async () => {
        const sound = forward ? Buffer.from(voiceForward(bytes)).toString('base64') : plain;
        const parts = [{ inline_data: { mime_type: 'audio/wav', data: sound } }, { text: PART(long, want, name, forward) }];
        const raw = await ask(model, parts, 25_000, { thinkingConfig: { thinkingLevel: 'low' } }, enough.signal).catch((err) => {
          if (err?.status !== 400) throw err;
          return ask(model, parts, 25_000, undefined, enough.signal);
        });
        return { lines: cleanPart(raw, seconds) };
      };
      // Every word with a time of its own: theirs are the ones to go by, where the sound itself can't say.
      const inLines = (ask) => async () => ({ lines: cleanPart({ lines: linesFromWords(await ask()) }, seconds), timed: true });
      const g = !!cfg.geminiKey;
      const speed = (by) => Buffer.from(atSpeed(bytes, by)).toString('base64');
      const speaks = (sound, list) => async () => {
        try {
          return { lines: phrases(await transcribe(sound, name, enough.signal, undefined, list), seconds), rough: true };
        } catch (err) {
          if (!enough.signal.aborted) console.error('songread: transcribe failed', err instanceof Error ? err.message : err);
          throw err;
        }
      };
      // One that only writes down speech is the best there is at this, and back in a second or two. It hears some of it
      // differently when it's a little faster or slower, so it gets all three: what one gets wrong, the next gets right.
      const speech = g && speaks(plain);
      const quick = g && speaks(speed(QUICK));
      const slow = g && speaks(speed(SLOW), songWords());
      // The ones that follow the song take longer, and put the words in lines.
      const first = g && listen(models[0]);
      const backup = g && listen(models[1], false);
      const [lite, last] = g ? LITE.map((model) => listen(model)) : [];
      const other = cfg.falKey && inLines(() => scribe(plain, enough.signal, name));
      const third = cfg.openaiKey && Date.now() < WHISPER_ENDS && inLines(() => whisper(bytes, enough.signal, name));
      // What everybody made of it, for whoever's working on this: what the artist gets doesn't say.
      const notes = [];
      const named = (by, ask) =>
        ask &&
        (async () => {
          const from = Date.now();
          try {
            const out = await ask();
            notes.push({ by, ms: Date.now() - from, heard: out.lines.map((l) => l.text) });
            return out;
          } catch (err) {
            notes.push({ by, ms: Date.now() - from, failed: whyNot(err) });
            throw err;
          }
        });
      const all = { speech, quick, slow, first, backup, third, lite, last };
      const order = again ? ['lite', 'speech', 'first', 'quick', 'backup', 'third', 'last'] : ['speech', 'quick', 'slow', 'first', 'backup', 'third', 'lite', 'last'];
      const ears = order.map((by) => named(by, all[by])).filter(Boolean);
      // The one that times every word itself comes along when it can: nobody waits for it, and nobody takes its place.
      const along = named('other', other)?.().catch(() => undefined);
      if (!ears.length && !along) throw new ProviderError('Hearing the words is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const patience = { ms: cfg.patienceMs ?? PATIENCE_MS, grace: cfg.graceMs ?? GRACE_MS };
      let heard;
      let sound;
      try {
        heard = ears.length ? await listenAll(ears, { ...patience, want: 3, more: Math.min(patience.grace, ONE_MORE_MS) }).catch(() => []) : [];
        const one = await (heard.length ? Promise.race([along, new Promise((done) => setTimeout(done, Math.min(patience.grace, ONE_MORE_MS)))]) : along);
        if (one?.lines.length || (one && !heard.length)) heard = [...heard.filter((h) => h.lines.length), one];
        // What they said is in the log. It's about their service, so it means nothing to an artist.
        if (!heard.length) throw new ProviderError("The words didn't come through. Try again in a minute.", 502, 'NOT_HEARD');
        sound = await listening;
        // The sound can't say when any of it's said, and neither can anybody who heard it: one that follows the song can.
        const follows = ['first', 'backup', 'lite', 'last'].filter((by) => all[by] && !notes.some((n) => n.by === by));
        if (!sound && follows.length && heard.every((h) => h.rough && h.lines.length)) heard = [...(await listenAll(follows.map((by) => named(by, all[by])), patience).catch(() => [])), ...heard];
      } finally {
        enough.abort();
      }
      const laid = heard.map((h) => placed(h, sound));
      // Whose lines to go by: the first of them, unless somebody else's fit the sound a lot better.
      const best = Math.max(...laid.map((h) => h.fit ?? -Infinity));
      const base = laid.find((h) => h.fit > best - ABOUT_AS_WELL) ?? laid.find((h) => h.timed) ?? laid.find((h) => !h.rough) ?? laid[0];
      const { lines, onTime } = await saidIn(base, laid.filter((h) => h !== base), sound, name, cfg.settleMs);
      return { lines: inPart(onTime ?? (base.timed ? lines : unrushed(lines, seconds)), want), ...(why ? { why: { from: laid.indexOf(base), fits: laid.map((h) => h.fit), notes } } : {}) };
    },

    /**
     * `videos: false`: only listen, for something quick that needs the words and the feel. No videos are
     * looked for or watched, so it's back in half the time and uses none of the day's searches.
     * @param {{ audioUrl?: string, bytes?: Uint8Array, mime?: string, videos?: boolean, title?: string }} input
     */
    async read(input) {
      if (!cfg.geminiKey) throw new ProviderError('The song read is not set up on this server yet.', 501, 'NOT_CONFIGURED');
      const { bytes, type } = input.bytes ? { bytes: Buffer.from(plainWav(input.bytes)) } : await fetched(input.audioUrl, MAX_AUDIO, 'That song file is too big to read. Try an MP3.', 'song');
      if (bytes.length < 1000 && input.bytes) throw new ProviderError('That song came through empty.', 400);
      const mime = /^audio\//.test(String(input.mime)) ? input.mime : type || 'audio/mpeg';

      const name = songName(input.title);
      const data = bytes.toString('base64');
      // A song that came along in the request gets its words gone over like a hook's are. Its storage copy is an MP3 or
      // whatever it was, and there's nothing here that opens those.
      const listening = input.bytes ? sounds(bytes) : undefined;
      const second = input.bytes ? transcribe(data, name, undefined, 90_000).catch((err) => void console.error('songread: transcribe failed', err instanceof Error ? err.message : err)) : undefined;
      const read = cleanRead(await gemini([{ inline_data: { mime_type: mime, data } }, { text: LISTEN(name) }], 120_000));
      const sound = read.lyrics.length ? await listening : undefined;
      if (sound) {
        const text = await second;
        const base = placed({ lines: read.lyrics }, sound);
        const others = text ? [placed({ lines: phrases(text, (sound.steps * 4) / 100), rough: true }, sound)] : [];
        // Not in there, any of it: whoever heard them knows better than this does.
        if (base.fit !== undefined) {
          const { onTime } = await saidIn(base, others, sound, name, 60_000);
          if (onTime) read.lyrics = onTime.map(({ start, end, text: said, at }) => ({ start, ...(end ? { end } : {}), text: said, at }));
        }
      }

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

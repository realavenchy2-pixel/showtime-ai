// When every word is said. Whoever hears the words gets the words, and the times they put on them are a guess: one
// of them had six lines over in the first four seconds. So the times come from the sound itself. A small speech model
// says which sounds are in every 40 thousandths of a second, and the words as they were settled get laid over that, in
// order, wherever they fit best. It never decides what was said, only when.
//
// The model is stt_en_conformer_ctc_small by NVIDIA (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/), made
// smaller and cut down to 40 seconds at a time: server/models/ears.onnx. Checked on 2026-12-29 on Avery's own song with
// the beat under it, next to a much bigger one listening to his voice on its own: half of the words within 0.03 of a
// second, nine out of ten within 0.15. It runs here, next to the request, so no sound goes anywhere for it.

import { readFileSync } from 'node:fs';

import { midLine, saidLike, songWord, soundsApart, startLine } from './alike.mjs';
import { openWav } from './sound.mjs';

const RATE = 16_000;
const HOP = 160;
const WINDOW = 400;
const FFT = 512;
const MELS = 80;
/** What one step of the answer stands for. */
const STEP_SEC = 0.04;
/** The longest it takes at once: its tables are cut to that. */
export const MOST_SEC = 39;

// ---------- What it hears in ----------

/** 16-bit sound as numbers, one channel, 16,000 of them a second. */
export function samplesOf(bytes) {
  const wav = openWav(bytes);
  if (!wav || wav.bits !== 16 || (wav.format !== 1 && wav.format !== 0xfffe)) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor((bytes.length - wav.from) / (2 * wav.channels));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < wav.channels; c++) sum += view.getInt16(wav.from + (i * wav.channels + c) * 2, true);
    x[i] = sum / wav.channels / 32768;
  }
  if (wav.rate === RATE) return x;
  const out = new Float32Array(Math.floor((n * RATE) / wav.rate));
  for (let i = 0; i < out.length; i++) {
    const at = (i * wav.rate) / RATE;
    const k = Math.floor(at);
    out[i] = x[k] + ((x[k + 1] ?? x[k]) - x[k]) * (at - k);
  }
  return out;
}

const TURN = Array.from({ length: FFT / 2 }, (_, i) => [Math.cos((2 * Math.PI * i) / FFT), -Math.sin((2 * Math.PI * i) / FFT)]);

/** How strong every pitch is, in place. */
function spectrum(re, im) {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    const by = FFT / size;
    for (let i = 0; i < FFT; i += size)
      for (let k = 0; k < half; k++) {
        const [c, s] = TURN[k * by];
        const a = i + k;
        const b = a + half;
        const r = re[b] * c - im[b] * s;
        const m = re[b] * s + im[b] * c;
        re[b] = re[a] - r;
        im[b] = im[a] - m;
        re[a] += r;
        im[a] += m;
      }
  }
}

/** The bands an ear hears in: even up to 1,000 Hz, wider and wider after. */
const BANDS = (() => {
  const mel = (hz) => (hz < 1000 ? hz / (200 / 3) : 15 + Math.log(hz / 1000) / (Math.log(6.4) / 27));
  const hz = (m) => (m < 15 ? m * (200 / 3) : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)));
  const top = mel(RATE / 2);
  const edges = Array.from({ length: MELS + 2 }, (_, i) => hz((top * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, i) => {
    const [low, mid, high] = edges.slice(i, i + 3);
    const weights = [];
    for (let k = 0; k <= FFT / 2; k++) {
      const f = (k * RATE) / FFT;
      const w = Math.min((f - low) / (mid - low), (high - f) / (high - mid));
      if (w > 0) weights.push([k, (w * 2) / (high - low)]);
    }
    return weights;
  });
})();

/** The sound as the model takes it: every band, a hundred times a second, each band around its own middle. */
export function bandsOf(samples) {
  const frames = 1 + Math.floor(samples.length / HOP);
  const out = new Float32Array(MELS * frames);
  const window = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const x = (i) => (i < 0 || i >= samples.length ? 0 : samples[i] - (i ? 0.97 * samples[i - 1] : 0));
  for (let t = 0; t < frames; t++) {
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WINDOW; i++) re[(FFT - WINDOW) / 2 + i] = x(t * HOP - WINDOW / 2 + i) * window[i];
    spectrum(re, im);
    for (let b = 0; b < MELS; b++) {
      let sum = 0;
      for (const [k, w] of BANDS[b]) sum += w * (re[k] * re[k] + im[k] * im[k]);
      out[b * frames + t] = Math.log(sum + 2 ** -24);
    }
  }
  for (let b = 0; b < MELS; b++) {
    const row = out.subarray(b * frames, (b + 1) * frames);
    const mean = row.reduce((a, v) => a + v, 0) / frames;
    const spread = Math.sqrt(row.reduce((a, v) => a + (v - mean) ** 2, 0) / frames) + 1e-5;
    for (let t = 0; t < frames; t++) row[t] = (row[t] - mean) / spread;
  }
  return { bands: out, frames };
}

// ---------- The words, as sounds ----------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A number the way it's said: 808 is "eight oh eight", 2026 is "twenty twenty six". */
function said(digits) {
  const n = Number(digits);
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 ? ONES[n % 10] : ''].filter(Boolean).join(' ');
  if (digits.length > 4) return [...digits].map((d) => ONES[Number(d)]).join(' ');
  if (n % 1000 === 0) return `${ONES[n / 1000]} thousand`;
  if (n % 100 === 0) return `${said(String(n / 100))} hundred`;
  const last = n % 100;
  return `${said(String(Math.floor(n / 100)))} ${last < 10 ? `oh ${ONES[last]}` : said(String(last))}`;
}

/** A word in the letters the model knows. Empty when there's nothing in it to say. */
export function spoken(word) {
  return word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\$(\d+)/g, '$1 dollars')
    .replace(/&/g, ' and ')
    .replace(/%/g, ' percent ')
    .replace(/\d+/g, (d) => ` ${said(d)} `)
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .replace(/^'+$/, '');
}

// ---------- Laying them over the sound ----------

const NEVER = -1e30;
/**
 * What a moment of nothing costs in the middle of a line. People breathe between their lines, not inside of them, so a
 * line stays together even when some of what's around it was never written down.
 */
const HOLD = 0.12;

/**
 * Where each word falls. `heard`: for every step, how likely each of the model's sounds is (logs), and `sounds` is
 * what each one spells, the last being nothing at all. The words can be spelled out of any of them, whichever way fits
 * best. Undefined when they can't fit in there at all.
 * @param {Float32Array} heard
 * @param {number} steps
 * @param {string[]} sounds
 * @param {string[][]} lines The words of every line, spelled by `spoken`, none empty.
 */
export function layOver(heard, steps, sounds, lines) {
  const kinds = sounds.length;
  const blank = kinds - 1;
  const words = lines.flat();
  const text = words.map((w) => ` ${w}`).join('');
  const L = text.length;
  if (!L || !steps) return undefined;
  const hold = new Float64Array(L + 1).fill(HOLD);
  hold[0] = 0;
  lines.reduce((at, l) => {
    const end = at + l.reduce((n, w) => n + w.length + 1, 0);
    hold[end] = 0;
    return end;
  }, 0);
  const ids = new Map();
  let longest = 0;
  sounds.forEach((s, i) => {
    if (!s || i === blank) return;
    ids.set(s, i);
    longest = Math.max(longest, s.length);
  });

  // Every piece of the text that's one of its sounds, by where it ends.
  const [from, to, id] = [[], [], []];
  const first = new Int32Array(L + 2);
  for (let end = 1; end <= L; end++) {
    first[end] = from.length;
    for (let n = 1; n <= Math.min(longest, end); n++) {
      const i = ids.get(text.slice(end - n, end));
      if (i === undefined) continue;
      from.push(end - n);
      to.push(end);
      id.push(i);
    }
  }
  first[L + 1] = from.length;
  const P = from.length;

  // The best way to be at each moment, with everything up to a place in the text said: on nothing (`gap`), or on a piece.
  let gap = new Float64Array(L + 1).fill(NEVER);
  let on = new Float64Array(P).fill(NEVER);
  gap[0] = 0;
  // Half the room while it does the job: a whole song is a lot of words at a lot of moments.
  const Table = P < 32_768 ? Int16Array : Int32Array;
  const gapFrom = new Table(steps * (L + 1));
  const onFrom = new Table(steps * P);
  const best = new Int32Array(L + 1);
  const second = new Int32Array(L + 1);
  for (let t = 0; t < steps; t++) {
    const now = t * kinds;
    for (let end = 0; end <= L; end++) {
      let a = -1;
      let b = -1;
      if (end)
        for (let k = first[end]; k < first[end + 1]; k++) {
          if (a < 0 || on[k] > on[a]) [a, b] = [k, a];
          else if (b < 0 || on[k] > on[b]) b = k;
        }
      best[end] = a;
      second[end] = b;
    }
    const nextGap = new Float64Array(L + 1);
    const nextOn = new Float64Array(P);
    for (let end = 0; end <= L; end++) {
      const k = best[end];
      const stay = k < 0 || gap[end] >= on[k];
      nextGap[end] = (stay ? gap[end] : on[k]) + heard[now + blank] - hold[end];
      gapFrom[t * (L + 1) + end] = stay ? -1 : k;
    }
    for (let k = 0; k < P; k++) {
      let value = on[k];
      let source = k;
      if (gap[from[k]] > value) [value, source] = [gap[from[k]], -1];
      // The same sound twice needs nothing between them, or it's one long one.
      const before = from[k] ? (best[from[k]] >= 0 && id[best[from[k]]] === id[k] ? second[from[k]] : best[from[k]]) : -1;
      if (before >= 0 && id[before] !== id[k] && on[before] > value) [value, source] = [on[before], before];
      nextOn[k] = value + heard[now + id[k]];
      onFrom[t * P + k] = source;
    }
    [gap, on] = [nextGap, nextOn];
  }

  let piece = -1;
  for (let k = first[L]; k < first[L + 1]; k++) if (on[k] > (piece < 0 ? gap[L] : on[piece])) piece = k;
  const total = piece < 0 ? gap[L] : on[piece];
  if (!(total > NEVER / 2)) return undefined;

  // Back from the end: the first and the last moment of every letter that starts or ends a piece.
  const starts = new Int32Array(L).fill(-1);
  const ends = new Int32Array(L + 1).fill(-1);
  let place = L;
  for (let t = steps - 1; t >= 0; t--) {
    if (piece < 0) {
      const k = gapFrom[t * (L + 1) + place];
      if (k >= 0) piece = k;
      continue;
    }
    starts[from[piece]] = t;
    if (ends[to[piece]] < 0) ends[to[piece]] = t;
    const k = onFrom[t * P + piece];
    if (k === piece) continue;
    if (k < 0) place = from[piece];
    piece = k;
  }

  let at = 0;
  return {
    fit: total / steps,
    words: words.map((w) => {
      const a = at;
      at += w.length + 1;
      let start = -1;
      let end = -1;
      for (let i = a; i < at; i++) if (starts[i] >= 0 && (start < 0 || starts[i] < start)) start = starts[i];
      for (let i = a + 1; i <= at; i++) if (ends[i] > end) end = ends[i];
      return { start, end: end + 1 };
    }),
  };
}

// ---------- Both together ----------

/** Below this, on average, the words aren't in there: a wrong song, or no voice at all. */
const NO_FIT = -1.9;

let ears;

/** The model, opened once for as long as this server's up. */
function openEars() {
  ears ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    const model = (name) => new URL(`../models/${name}`, import.meta.url);
    const session = await ort.InferenceSession.create(readFileSync(model('ears.onnx')), { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled' });
    return { ort, session, sounds: JSON.parse(readFileSync(model('ears.json'), 'utf8')) };
  })().catch((err) => {
    ears = undefined;
    throw err;
  });
  return ears;
}

/** A whole song goes through a piece at a time. Both ends of a piece are heard again in the ones next to it, where there's more around them. */
const PIECE_SEC = 36;
const EDGE_SEC = 2;
/** The longest song it goes through. */
const MOST_SONG_SEC = 600;

/**
 * Listens to a WAV for the sounds in it. It takes about a second for every ten of them, and can go on while somebody
 * else is still working out the words. Undefined when it can't: too long, not sound, or it won't run here.
 */
export async function soundsIn(bytes) {
  const samples = samplesOf(bytes);
  if (!samples || samples.length < RATE / 2 || samples.length > MOST_SONG_SEC * RATE) return undefined;
  if (samples.length <= MOST_SEC * RATE) return heardIn(samples);
  const pieces = [];
  const step = STEP_SEC * RATE;
  const edge = EDGE_SEC * RATE;
  for (let from = 0; from < samples.length; from += (PIECE_SEC - 2 * EDGE_SEC) * RATE) {
    const to = Math.min(samples.length, from + PIECE_SEC * RATE);
    const piece = await heardIn(samples.subarray(from, to));
    if (!piece) return undefined;
    const kinds = piece.sounds.length;
    const start = from ? edge / step : 0;
    const end = to < samples.length ? Math.floor((to - from - edge) / step) : piece.steps;
    pieces.push({ ...piece, heard: piece.heard.subarray(start * kinds, end * kinds), steps: end - start });
    if (to >= samples.length) break;
  }
  const kinds = pieces[0].sounds.length;
  const steps = pieces.reduce((n, p) => n + p.steps, 0);
  const heard = new Float32Array(steps * kinds);
  let at = 0;
  for (const p of pieces) {
    heard.set(p.heard, at);
    at += p.heard.length;
  }
  return { heard, steps, sounds: pieces[0].sounds };
}

async function heardIn(samples) {
  try {
    const { ort, session, sounds } = await openEars();
    const { bands, frames } = bandsOf(samples);
    const out = await session.run({
      [session.inputNames[0]]: new ort.Tensor('float32', bands, [1, MELS, frames]),
      [session.inputNames[1]]: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]),
    });
    const heard = out[session.outputNames[0]];
    return { heard: heard.data, steps: heard.dims[1], sounds };
  } catch (err) {
    console.error("align: couldn't listen", err instanceof Error ? err.message : err);
    return undefined;
  }
}

const round = (n) => Math.round(n * 100) / 100;

/**
 * The lines, with the moment every one of their words starts (`at`) and stops (`till`), in seconds, and how well all
 * of them fit (closer to 0 is better). Undefined when they don't belong to this sound.
 * @param {{ start: number, end?: number, text: string }[]} lines
 * @param {{ heard: Float32Array, steps: number, sounds: string[] } | undefined} sound
 */
export function onTheWord(lines, sound) {
  if (!sound || !lines.length) return undefined;
  const all = lines.map((l) => l.text.split(' ').filter(Boolean));
  const spelled = all.map((words) => words.map(spoken));
  const laid = layOver(sound.heard, sound.steps, sound.sounds, spelled.map((words) => words.filter(Boolean)));
  if (!laid || laid.fit < NO_FIT) return undefined;
  let k = 0;
  const timed = all.flatMap((words, i) => {
    const mine = spelled[i].map((s) => (s ? laid.words[k++] : undefined));
    // Something with no sound of its own ("..."): it comes with the word before it.
    const near = mine.map((m, j) => m ?? mine.slice(0, j).findLast(Boolean) ?? mine.find(Boolean));
    if (!near[0]) return [];
    const at = near.map((m) => round(m.start * STEP_SEC));
    return [{ start: at[0], ...(at.length > 1 ? { end: at.at(-1) } : {}), text: words.join(' '), at, till: near.map((m) => round(m.end * STEP_SEC)), ...(lines[i].or ? { or: lines[i].or } : {}) }];
  });
  return { lines: timed, fit: laid.fit };
}

/** How well some words fit one stretch of the sound, all of it together: closer to 0 is better. */
function fitOver(text, sound, from, to) {
  const a = Math.max(0, Math.floor(from / STEP_SEC));
  const b = Math.min(sound.steps, Math.ceil(to / STEP_SEC));
  const words = text.split(' ').map(spoken).filter(Boolean);
  const kinds = sound.sounds.length;
  const laid = words.length && b > a ? layOver(sound.heard.subarray(a * kinds, b * kinds), b - a, sound.sounds, [words]) : undefined;
  return laid ? laid.fit * (b - a) : -Infinity;
}

/** How much worse a line can fit before it's a different line. Under five is nothing: it's a small model over a loud beat. */
const DRIFT = 10;

/**
 * Whoever settled the words never heard the song. A line of theirs that sounds a lot less like what's really there
 * than what was heard goes back to what was heard.
 * @param {{ text: string, at?: number[], till?: number[] }[]} was The lines as they were heard, on the word.
 * @param {(string | undefined)[]} now What each of them was settled to. Undefined where it's gone.
 */
export function stayClose(was, now, sound) {
  return was.map((l, i) => {
    const text = now[i];
    if (text === undefined || text === l.text || !sound || !l.at) return text;
    const over = around(was, i);
    return fitOver(text, sound, ...over) < fitOver(l.text, sound, ...over) - DRIFT ? l.text : text;
  });
}

/** The stretch of the sound a line's in, with a little on both sides. */
function around(lines, i) {
  const { at, till } = lines[i];
  const end = till.at(-1);
  return [at[0] - 0.3, Math.min(end + 0.6, Math.max(end + 0.1, (lines[i + 1]?.at?.[0] ?? Infinity) - 0.05))];
}

/** What every letter takes off how well words fit. Without this, saying less always fits better. */
const A_LETTER = 2;
/** The hearing that's right about most of it is right about this too, unless somebody else is this much closer. */
const CLOSER = 2;
const letters = (text) => text.replace(/[^\p{L}]/gu, '').length;
/** Whether these words are those ones, in the same order, with some of them gone. */
const without = (some, all) => some.length < all.length && some.every(((k) => (w) => (k = all.indexOf(w, k) + 1) > 0)(0));

/** What it takes off that everybody else heard something that sounds nothing like it. */
const ALONE = 100;
/** A hook says its title more than anything, and the title's the one thing that's known for sure. */
const TITLED = 14;
/** What every word that songs are made of is worth: guns over gone, a Rolls-Royce over a Rolls for. */
const SUNG = 6;

const parts = (text) => text.split(/[\s-]+/).filter(Boolean);
/** A line as one long word: how it's said, a letter a sound. */
const asSaid = (text) => parts(text).map(saidLike).join('');
/** What's in a title that nobody says. */
const VERSION = /^(?:final|master|mastered|prod|remix|version|feat|demo|clean|dirty|explicit|instrumental)$/i;
/** How far one line is from another by how they're said, 1 when it's nothing like it. */
const lineApart = (a, b) => (a && b ? Math.min(1, (soundsApart(a, b) + soundsApart(b, a)) / 2) : 1);

/**
 * Every way somebody heard each line, the likeliest first: how close it is to the sound, how close it is to what
 * everybody else heard there, whether the title's in it, and how much of it is what songs are made of. The sound on its
 * own is a small model over a loud beat, and most of them hearing it the same way doesn't make it so. On Avery's hook,
 * out of what three of them heard, this finds "guns sparking" and "picture me gnarly", and only one of them heard either.
 * @param {{ text: string, at?: number[], till?: number[] }[]} lines The hearing to go by, on the word.
 * @param {{ text: string, at?: number[], till?: number[] }[][]} others What the others heard, on the word where that worked out.
 * @param {string} [name] What the song's called.
 * @returns {{ text: string, by: number }[][]}
 */
export function waysToHear(lines, others, sound, name) {
  if (!sound) return lines.map((l) => [{ text: l.text, by: 0 }]);
  const heard = others.map((o) => o.flatMap((l) => (l.at ? l.text.split(' ').map((text, i) => ({ text, first: !i, mid: (l.at[i] + (l.till?.[i] ?? l.at[i])) / 2 })) : [])));
  const titled = [...new Set((name ?? '').split(' ').filter((w) => /^\p{L}{4,}$/u.test(w) && !VERSION.test(w)).map(plain))];
  return lines.map((l, i) => {
    if (!l.at || !l.till) return [{ text: l.text, by: 0 }];
    const over = around(lines, i);
    const fits = (text) => fitOver(text, sound, ...over);
    // Halfway to the lines around it, what's said is theirs.
    const [first, last] = [l.at[0], l.till.at(-1)];
    const from = Math.max(first - 0.3, ((lines[i - 1]?.till?.at(-1) ?? -Infinity) + first) / 2);
    const to = Math.min(last + 0.3, (last + (lines[i + 1]?.at?.[0] ?? Infinity)) / 2);
    const theirs = heard.map((words) => {
      const text = words.filter((w) => w.mid > from && w.mid < to).map((w, k) => (k && w.first ? midLine(w.text) : w.text)).join(' ');
      return /^\P{L}*\p{Lu}/u.test(l.text) ? startLine(text) : text;
    });
    const votes = [l.text, ...theirs].map(asSaid);
    const close = (text) => {
      const mine = asSaid(text);
      const alone = votes.reduce((n, v) => n + lineApart(mine, v), 0) / votes.length;
      const words = plain(text).split(' ');
      const title = titled.length ? titled.filter((w) => words.includes(w)).length / titled.length : 0;
      return fits(text) + A_LETTER * letters(text) - ALONE * alone + TITLED * title + SUNG * parts(text).filter(songWord).length;
    };
    // With only one other to go by, the one that's right about most of it is right about this too, unless they're clearly closer.
    const ways = new Map([[plain(l.text), { text: l.text, by: close(l.text) + (others.length < 2 ? CLOSER : 0) }]]);
    for (const text of theirs) {
      if (!text || ways.has(plain(text))) continue;
      const [was, is] = [l.text, text].map((t) => t.split(' ').map(spoken));
      // The same line with a word left out isn't another way to hear it. Some of them leave out the ones they won't write.
      if (without(is, was)) continue;
      if (without(was, is) && is.some((w) => SLUR.test(w)) && !was.some((w) => SLUR.test(w))) {
        if (fits(l.text) - fits(text) <= NOT_THERE) ways.set(plain(text), { text, by: Infinity });
        continue;
      }
      // A different amount of it is a line that breaks somewhere else.
      if (Math.abs(letters(text) - letters(l.text)) > Math.max(3, letters(l.text) * 0.3)) continue;
      ways.set(plain(text), { text, by: close(text) });
    }
    return [...ways.values()].sort((a, b) => b.by - a.by);
  });
}

/** The same words, however they're written down. */
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/ing\b/g, 'in').replace(/ +/g, ' ').trim();

/** Nobody was there to settle it: every line's the likeliest way anybody heard it. */
export const bySound = (lines, others, sound, name) => waysToHear(lines, others, sound, name).map((ways) => ways[0].text);

/**
 * The other ways it was heard, for somebody who sees it's wrong: a few of them, never the one that's up already, and
 * only ones that are still this line.
 */
export function otherWays(ways, up) {
  const mine = plain(up).split(' ');
  return ways.filter((w) => plain(w.text) !== plain(up) && plain(w.text).split(' ').some((x) => mine.includes(x))).slice(0, 3).map((w) => w.text);
}

/** Words nobody wants on their video when they never said them. */
const SLUR = /^(?:n+[i1]+g+(?:a+h?|u+h|e+r|a+z)s?|fag(?:got)?s?|dykes?|trann(?:y|ies)|retards?|spics?|chinks?|kikes?)$/i;
/**
 * How much better a line can fit without a word that's really in it: 29 at the most on Avery's song, and 25 for the one
 * this got wrong. One that was never said is mostly past 32. The small model here hardly knows these words, so it only
 * gets a say when nobody backs up whoever heard it.
 */
const NOT_THERE = 30;

/**
 * What the artist says is what goes on the screen. This used to go by the sound alone, and it took a word out of Avery's
 * hook that he says, with two listeners hearing it. So: two heard it, it's theirs, whatever this thinks. One did, and
 * it only goes when the sound has no room for it at all, because everybody who sees the video would think it was said.
 * @param {{ start: number, end?: number, text: string, at: number[], till: number[] }[]} lines On the word.
 * @param {{ text: string, at?: number[] }[][]} hearings What each of them heard, on the word where that worked out.
 */
export function onlyIfSaid(lines, hearings, sound) {
  let gone = false;
  const out = lines.flatMap((l) => {
    const words = l.text.split(' ');
    const stays = words.map((w, i) => {
      if (!SLUR.test(spoken(w))) return true;
      const heard = hearings.filter((h) => h.some((x) => x.at && x.text.split(' ').some((y, j) => SLUR.test(spoken(y)) && Math.abs(x.at[j] - l.at[i]) < 0.6))).length;
      if (heard > 1) return true;
      const over = [l.at[0] - 0.25, l.till.at(-1) + 0.25];
      return fitOver(words.filter((_, j) => j !== i).join(' '), sound, ...over) - fitOver(l.text, sound, ...over) <= NOT_THERE;
    });
    if (stays.every(Boolean)) return [l];
    gone = true;
    const [text, at, till] = [words, l.at, l.till].map((x) => x.filter((_, i) => stays[i]));
    return at.length ? [{ start: at[0], ...(at.length > 1 ? { end: at.at(-1) } : {}), text: text.join(' '), at, till }] : [];
  });
  // The words next to it were pushed aside for it.
  return gone ? (onTheWord(out, sound)?.lines ?? out) : out;
}

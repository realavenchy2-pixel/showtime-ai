import type { Section, SectionKind } from '@/engine/types';

// Finds the beat grid of a song from its raw audio: tempo, first downbeat, sections and waveform peaks.
// Pure math on Float32Arrays, so it runs the same in the browser, in tests and on a server.

/** Envelope frames per second. 10 ms is fine enough to land cuts on a beat. */
export const ENV_RATE = 100;

export interface Envelopes {
  /** Onset strength across the whole spectrum. */
  onset: Float32Array;
  /** Onset strength of the low end only: kicks and 808s. */
  low: Float32Array;
  /** Of the claps and snares, where voices and melodies are quietest. */
  clap: Float32Array;
  /** Of the hats. */
  hat: Float32Array;
  /** Loudness per frame, linear. */
  level: Float32Array;
  rate: number;
}

export interface Analysis {
  bpm: number;
  /** Song time of the first bar line. */
  downbeatSec: number;
  durationSec: number;
  sections: Section[];
  peaks: number[];
  /** 0 to 1: how clearly the tempo stood out. Below 0.25 the artist should tap it in. */
  confidence: number;
}

export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  const k = 1 / channels.length;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** Splits the signal into bands with one-pole filters and tracks how each one jumps: the kick, the clap, the hats and all of it. */
export function envelopes(mono: Float32Array, sampleRate: number, rate = ENV_RATE): Envelopes {
  const hop = sampleRate / rate;
  const frames = Math.floor(mono.length / hop);
  const eLow = new Float32Array(frames);
  const eMid = new Float32Array(frames);
  const eHigh = new Float32Array(frames);
  const eClap = new Float32Array(frames);
  const eHat = new Float32Array(frames);
  const level = new Float32Array(frames);
  const pole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
  const aLow = pole(150);
  const aHigh = pole(2500);
  const aClapFrom = pole(1100);
  const aClapTo = pole(4500);
  const aHat = pole(6000);
  let lp1 = 0;
  let lp2 = 0;
  // Two poles each way for the clap and the hats, so the voice stays out of them.
  let c1 = 0;
  let c2 = 0;
  let c3 = 0;
  let c4 = 0;
  let h1 = 0;
  let h2 = 0;
  for (let f = 0; f < frames; f++) {
    const from = Math.floor(f * hop);
    const to = Math.min(mono.length, Math.floor((f + 1) * hop));
    let sl = 0;
    let sm = 0;
    let sh = 0;
    let sc = 0;
    let st = 0;
    let sa = 0;
    for (let i = from; i < to; i++) {
      const x = mono[i];
      lp1 += aLow * (x - lp1);
      lp2 += aHigh * (x - lp2);
      const high = x - lp2;
      const mid = lp2 - lp1;
      c1 += aClapFrom * (x - c1);
      c2 += aClapFrom * (x - c1 - c2);
      c3 += aClapTo * (x - c1 - c2 - c3);
      c4 += aClapTo * (c3 - c4);
      h1 += aHat * (x - h1);
      h2 += aHat * (x - h1 - h2);
      const hat = x - h1 - h2;
      sc += c4 * c4;
      st += hat * hat;
      sl += lp1 * lp1;
      sm += mid * mid;
      sh += high * high;
      sa += x * x;
    }
    const n = Math.max(1, to - from);
    eLow[f] = sl / n;
    eMid[f] = sm / n;
    eHigh[f] = sh / n;
    eClap[f] = sc / n;
    eHat[f] = st / n;
    level[f] = Math.sqrt(sa / n);
  }
  const flux = (e: Float32Array, gain = 1000) => {
    const out = new Float32Array(frames);
    let prev = Math.log1p(e[0] * gain);
    for (let f = 1; f < frames; f++) {
      const cur = Math.log1p(e[f] * gain);
      out[f] = Math.max(0, cur - prev);
      prev = cur;
    }
    return out;
  };
  const low = flux(eLow);
  const mid = flux(eMid);
  const high = flux(eHigh);
  const onset = new Float32Array(frames);
  for (let f = 0; f < frames; f++) onset[f] = low[f] + mid[f] + high[f] * 0.6;
  // These two bands are thin, so they're turned up before they're compared.
  return { onset, low, clap: flux(eClap, 20000), hat: flux(eHat, 20000), level, rate };
}

function sampleAt(env: Float32Array, pos: number): number {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  const frac = pos - i;
  return env[i] * (1 - frac) + env[i + 1] * frac;
}

/** Sum of the envelope on a grid of the given period, for the best starting phase. */
function combScore(env: Float32Array, period: number): { score: number; phase: number } {
  let best = -1;
  let bestPhase = 0;
  for (let phase = 0; phase < period; phase += 1) {
    let sum = 0;
    for (let pos = phase; pos < env.length - 1; pos += period) sum += sampleAt(env, pos);
    if (sum > best) {
      best = sum;
      bestPhase = phase;
    }
  }
  return { score: best, phase: bestPhase };
}

/** How much a song looks like itself a while later, for every lag up to `most`. 1 is exactly the same. */
function repeats(env: Float32Array, limit: number, most: number): Float32Array {
  const x = new Float32Array(limit);
  let mean = 0;
  for (let i = 0; i < limit; i++) {
    // A hair of blur: nobody's hits are all on the same frame.
    x[i] = 0.25 * (env[i - 1] ?? 0) + 0.5 * env[i] + 0.25 * (env[i + 1] ?? 0);
    mean += x[i];
  }
  mean /= limit;
  let energy = 0;
  for (let i = 0; i < limit; i++) {
    x[i] -= mean;
    energy += x[i] * x[i];
  }
  energy = Math.max(1e-12, energy / limit);
  const out = new Float32Array(most + 2);
  for (let lag = 1; lag <= most; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < limit; i++) sum += x[i] * x[i + lag];
    out[lag] = sum / (limit - lag) / energy;
  }
  return out;
}

const SLOWEST = 60;
const FASTEST = 200;
/** Artists count in this range: half-time trap is 140, not 70, and boom bap is 92, not 184. */
const COUNT_FROM = 82;

/**
 * Tempo. A beat repeats itself every bar and every two bars, and a wrong tempo's "bar" lands in the middle of the
 * pattern, so each one is scored by how well the song matches itself 4, 8 and 16 beats later, with the kick, the
 * clap and the hats each heard on their own. The beats in between count for little: on a dotted pattern (kicks on
 * 1, 4 and 7 of 16) they point at the wrong tempo.
 */
export function estimateTempo(env: Envelopes): { bpm: number; confidence: number } {
  const { rate, onset } = env;
  const n = onset.length;
  if (n < rate * 4) return { bpm: 120, confidence: 0 };
  const limit = Math.min(n, rate * 120); // the first two minutes are plenty
  const most = Math.min(limit - rate * 2, Math.ceil(((rate * 60) / SLOWEST) * 16) + 2);
  const bands: [number, Float32Array][] = [
    [1, repeats(env.low, limit, most)],
    [1, repeats(env.clap, limit, most)],
    [0.35, repeats(env.hat, limit, most)],
    [0.8, repeats(onset, limit, most)],
  ];
  let best = { bpm: 120, score: -Infinity, raw: 0 };
  for (let bpm = SLOWEST; bpm <= FASTEST; bpm += 0.5) {
    const beat = (rate * 60) / bpm;
    let raw = 0;
    let weight = 0;
    for (const [w, ac] of bands) {
      // Undefined when the song is too short to say.
      const after = (beats: number): number | undefined => {
        const i = Math.floor(beat * beats);
        const f = beat * beats - i;
        return i + 1 > most ? undefined : ac[i] * (1 - f) + ac[i + 1] * f;
      };
      const four = after(4) ?? 0;
      const eight = after(8) ?? four;
      const sixteen = after(16) ?? eight;
      raw += w * (0.2 * (after(1) ?? 0) + 0.3 * (after(2) ?? 0) + 0.7 * four + 1.2 * eight + 0.4 * sixteen + 0.5 * Math.max(four, eight, sixteen));
      weight += w * 3.3;
    }
    raw /= weight;
    // A light lean toward the middle, only enough to settle a tie.
    const score = raw * Math.exp(-0.5 * Math.pow(Math.log2(bpm / 116) / 1.1, 2));
    if (score > best.score) best = { bpm, score, raw };
  }

  // Refine the beat period to a fraction of a frame: over a whole song a 1% tempo error drifts by seconds.
  const coarse = (rate * 60) / best.bpm;
  let period = coarse;
  let bestComb = combScore(onset, period).score;
  for (let p = coarse * 0.99; p <= coarse * 1.01; p += 0.005) {
    const s = combScore(onset, p).score;
    if (s > bestComb) {
      bestComb = s;
      period = p;
    }
  }
  let bpm = (rate * 60) / period;
  // Released music is almost always on a whole (or half) BPM. Snap when it costs nothing.
  for (const snapped of [Math.round(bpm), Math.round(bpm * 2) / 2]) {
    if (Math.abs(snapped - bpm) < 0.3 && combScore(onset, (rate * 60) / snapped).score >= bestComb * 0.985) {
      bpm = snapped;
      break;
    }
  }
  if (Math.abs(bpm - Math.round(bpm)) < 0.06) bpm = Math.round(bpm);
  while (bpm < COUNT_FROM) bpm *= 2;
  while (bpm >= COUNT_FROM * 2) bpm /= 2;
  const confidence = Math.max(0, Math.min(1, best.raw / 0.7));
  return { bpm: Math.round(bpm * 100) / 100, confidence: Math.round(confidence * 100) / 100 };
}

/** The pattern is read in sixteen steps: one bar of a slow beat, two of a fast one. */
const STEPS = 16;
const FAST_BPM = 125;
/** The first bar line of a song nearly always is the start of the file: that's how beats get bounced. In frames, with what an MP3 adds. */
const STARTS_ON_IT = 6;

/**
 * Where bar lines fall. The song is folded onto one pattern of sixteen steps, and the bar starts where a pattern
 * does: a kick on it, no clap on it, and the claps a quarter and three quarters of the way through.
 */
export function estimateDownbeat(env: Envelopes, bpm: number): number {
  const beat = (env.rate * 60) / bpm;
  const fast = bpm >= FAST_BPM;
  const step = beat / (fast ? 2 : 4);
  const n = env.onset.length;

  // Where the grid itself sits: the moment every step has the most hits on it, whoever's they are.
  const mix = new Float32Array(n);
  for (const band of [env.low, env.clap, env.hat]) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += band[i];
    mean = mean / n || 1;
    for (let i = 0; i < n; i++) mix[i] += band[i] / mean;
  }
  let phase = 0;
  let most = -1;
  for (let at = 0; at < step; at += 0.5) {
    let sum = 0;
    for (let pos = at; pos < n - 1; pos += step) sum += sampleAt(mix, pos);
    if (sum > most) {
      most = sum;
      phase = at;
    }
  }
  // A hair before the first frame is the first frame.
  if (phase > step - 3) phase -= step;

  const fold = (band: Float32Array): number[] => {
    const sum = new Array<number>(STEPS).fill(0);
    const count = new Array<number>(STEPS).fill(0);
    for (let k = 0; phase + k * step < n - 1; k++) {
      sum[k % STEPS] += windowMax(band, phase + k * step, 3);
      count[k % STEPS] += 1;
    }
    const mean = sum.map((v, i) => v / Math.max(1, count[i]));
    const low = Math.min(...mean);
    const span = Math.max(1e-9, Math.max(...mean) - low);
    return mean.map((v) => (v - low) / span);
  };
  const kick = fold(env.low);
  const clap = fold(env.clap);
  const both = (a: number[], i: number, j: number) => (a[i % STEPS] + a[j % STEPS]) / 2;
  let score = Array.from({ length: STEPS }, (_, i) => kick[i] + both(clap, i + 4, i + 12) - 0.5 * both(clap, i, i + 8) - 0.3 * both(kick, i + 4, i + 12));
  // Fast ones have two bars in the pattern, and either one's start will do: the better of the two, a little of the other.
  if (fast) score = score.slice(0, STEPS / 2).map((v, i) => (Math.max(v, score[i + STEPS / 2]) + 0.3 * Math.min(v, score[i + STEPS / 2])) / 1.3);
  if (phase <= STARTS_ON_IT) score[0] += 0.5;

  const bar = beat * 4;
  let first = phase + score.indexOf(Math.max(...score)) * step;
  while (first - bar >= -5) first -= bar;
  return Math.max(0, Math.round((first / env.rate) * 1000) / 1000);
}

function windowMax(env: Float32Array, pos: number, radius: number): number {
  let m = 0;
  const from = Math.max(0, Math.round(pos) - radius);
  const to = Math.min(env.length - 1, Math.round(pos) + radius);
  for (let i = from; i <= to; i++) if (env[i] > m) m = env[i];
  return m;
}

/** Loudness of every bar, 0 to 1 against the loudest bar. */
export function barLevels(env: Envelopes, bpm: number, downbeatSec: number): number[] {
  const bar = (env.rate * 240) / bpm;
  const start = downbeatSec * env.rate;
  const out: number[] = [];
  for (let from = start; from + bar * 0.5 < env.level.length; from += bar) {
    let sum = 0;
    let n = 0;
    for (let i = Math.max(0, Math.floor(from)); i < Math.min(env.level.length, Math.floor(from + bar)); i++) {
      sum += env.level[i] * env.level[i];
      n += 1;
    }
    out.push(Math.sqrt(sum / Math.max(1, n)));
  }
  const max = Math.max(1e-9, ...out);
  return out.map((v) => v / max);
}

/**
 * A first guess at the song's sections from how loud each 4-bar block is: quiet edges are the intro
 * and outro, the loudest stretches are hooks, the rest are verses. The artist can relabel any of them.
 */
export function guessSections(levels: number[], bpm: number, downbeatSec: number, durationSec: number): Section[] {
  const bar = 240 / bpm;
  const bars = levels.length;
  if (bars < 8) {
    return [{ id: 'sec-1', kind: 'verse', label: 'Verse 1', start: 0, end: round(durationSec) }];
  }
  const blocks: number[] = [];
  for (let b = 0; b < bars; b += 4) {
    const slice = levels.slice(b, b + 4);
    blocks.push(slice.reduce((s, v) => s + v, 0) / slice.length);
  }
  const sorted = [...blocks].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const top = sorted[Math.floor(sorted.length * 0.85)];
  const quiet = median * 0.72;
  const spread = top - median;

  const kinds: SectionKind[] = blocks.map((v) => (v < quiet ? 'bridge' : spread > 0.06 && v >= median + spread * 0.55 ? 'hook' : 'verse'));
  // Quiet blocks at the edges are the intro and outro; quiet blocks in the middle stay bridges.
  for (let i = 0; i < kinds.length && kinds[i] === 'bridge'; i++) kinds[i] = 'intro';
  for (let i = kinds.length - 1; i >= 0 && kinds[i] === 'bridge'; i--) kinds[i] = 'outro';
  // With no loud/quiet contrast, fall back to the common layout: verse 16, hook 8.
  if (!kinds.includes('hook')) {
    let i = kinds.indexOf('verse');
    let run = 0;
    for (; i >= 0 && i < kinds.length; i++) {
      if (kinds[i] !== 'verse') continue;
      if (run >= 4 && run < 6) kinds[i] = 'hook';
      run = (run + 1) % 6;
    }
  }

  const sections: Section[] = [];
  let verse = 0;
  let from = 0;
  for (let i = 1; i <= kinds.length; i++) {
    if (i < kinds.length && kinds[i] === kinds[from]) continue;
    const kind = kinds[from];
    const start = sections.length === 0 ? 0 : downbeatSec + from * 4 * bar;
    const end = i === kinds.length ? durationSec : downbeatSec + i * 4 * bar;
    const label = kind === 'verse' ? `Verse ${++verse}` : kind === 'hook' ? 'Hook' : kind === 'intro' ? 'Intro' : kind === 'outro' ? 'Outro' : 'Bridge';
    sections.push({ id: `sec-${sections.length + 1}`, kind, label, start: round(start), end: round(end) });
    from = i;
  }
  // A sliver left after the last bar line (a fade-out tail) belongs to the section before it.
  const last = sections[sections.length - 1];
  if (sections.length > 1 && last.end - last.start < 2 * bar) {
    sections.pop();
    sections[sections.length - 1].end = last.end;
  }
  return sections;
}

/** Peak loudness in `count` slices, 0 to 1, for drawing the waveform. */
export function peaks(mono: Float32Array, count = 240): number[] {
  const out: number[] = [];
  const step = mono.length / count;
  let max = 1e-9;
  for (let i = 0; i < count; i++) {
    let m = 0;
    const from = Math.floor(i * step);
    const to = Math.min(mono.length, Math.floor((i + 1) * step));
    const stride = Math.max(1, Math.floor((to - from) / 400));
    for (let j = from; j < to; j += stride) {
      const v = Math.abs(mono[j]);
      if (v > m) m = v;
    }
    out.push(m);
    if (m > max) max = m;
  }
  return out.map((v) => Math.round((v / max) * 100) / 100);
}

export function analyzeTrack(mono: Float32Array, sampleRate: number): Analysis {
  const durationSec = mono.length / sampleRate;
  const env = envelopes(mono, sampleRate);
  const { bpm, confidence } = estimateTempo(env);
  const downbeatSec = estimateDownbeat(env, bpm);
  const sections = guessSections(barLevels(env, bpm, downbeatSec), bpm, downbeatSec, durationSec);
  return { bpm, downbeatSec, durationSec: round(durationSec), sections, peaks: peaks(mono), confidence };
}

/** Sections for a tempo the artist tapped in: the common rap layout on that bar grid. */
export function sectionsForTempo(bpm: number, downbeatSec: number, durationSec: number): Section[] {
  const bars = Math.max(1, Math.floor((durationSec - downbeatSec) / (240 / bpm)));
  const levels = Array.from({ length: bars }, (_, i) => (i < 4 || i >= bars - 4 ? 0.3 : 1));
  return guessSections(levels, bpm, downbeatSec, durationSec);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

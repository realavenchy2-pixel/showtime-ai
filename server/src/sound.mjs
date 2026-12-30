// Sound, worked on here before anybody listens to it. Plain numbers in and out: no codecs, nothing to install.

const tagAt = (bytes, at) => (at + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(at, at + 4)) : '');

/**
 * What's in a WAV file: how it was recorded, and where its sound starts and stops. The length in its header isn't
 * trusted, only what's really there. Undefined for anything that isn't one.
 */
export function openWav(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tagAt(bytes, 0) !== 'RIFF' || tagAt(bytes, 8) !== 'WAVE') return undefined;
  let fmt;
  for (let at = 12; at + 8 <= bytes.length; ) {
    if (tagAt(bytes, at) === 'data') return fmt ? { ...fmt, from: at + 8, seconds: (bytes.length - at - 8) / ((fmt.channels * fmt.rate * fmt.bits) / 8) } : undefined;
    if (tagAt(bytes, at) === 'fmt ' && at + 24 <= bytes.length) {
      fmt = { format: view.getUint16(at + 8, true), channels: view.getUint16(at + 10, true), rate: view.getUint32(at + 12, true), bits: view.getUint16(at + 22, true) };
      if (!fmt.channels || !fmt.rate || !fmt.bits) return undefined;
    }
    const size = view.getUint32(at + 4, true);
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** Sound a byte a sample, the way phone lines carry it (G.711 mu-law), as the number it stands for. */
function loudness(byte) {
  const b = ~byte & 0xff;
  const v = (((b & 0x0f) << 3) + 0x84) << ((b & 0x70) >> 4);
  return b & 0x80 ? 0x84 - v : v - 0x84;
}

/** The app sends a whole song a byte a sample, so it fits in one request. Whoever listens gets it the usual way. */
export function plainWav(bytes) {
  const wav = openWav(bytes);
  if (!wav || wav.format !== 7 || wav.bits !== 8) return bytes;
  const n = bytes.length - wav.from;
  const { out, view } = emptyWav(n, wav.rate, wav.channels);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, loudness(bytes[wav.from + i]), true);
  return out;
}

/** A 16-bit WAV with room for `n` numbers in it. */
function emptyWav(n, rate, channels = 1) {
  const out = new Uint8Array(44 + n * 2);
  const view = new DataView(out.buffer);
  const tag = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + n * 2, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, n * 2, true);
  return { out, view };
}

/** One pass of a second-order filter, in place (the RBJ cookbook's, normalized). */
function pass(x, [b0, b1, b2, a1, a2]) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
}

function filter(kind, rate, hz, q, db = 0) {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = 10 ** (db / 40);
  const [b0, b1, b2, a0, a1, a2] =
    kind === 'high'
      ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha]
      : kind === 'low'
        ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha]
        : [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A];
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** The 808 and the kick go below this, and the hats above that. Words are what's between them. */
const LOWEST = 140;
const HIGHEST = 7600;

/**
 * The same sound with the voice brought forward: no 808 or kick under it, the part of a voice that makes the words
 * clear turned up, and the quiet ends of words lifted. On a loud trap beat it's the difference between a name and a
 * word that only sounds like it. Anything that isn't 16-bit sound goes back the way it came.
 */
export function voiceForward(bytes) {
  const wav = openWav(bytes);
  if (!wav || wav.bits !== 16 || (wav.format !== 1 && wav.format !== 0xfffe)) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor((bytes.length - wav.from) / (2 * wav.channels));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < wav.channels; c++) sum += view.getInt16(wav.from + (i * wav.channels + c) * 2, true);
    x[i] = sum / wav.channels / 32768;
  }
  for (const f of [filter('high', wav.rate, LOWEST, 0.71), filter('high', wav.rate, LOWEST, 0.71), filter('low', wav.rate, HIGHEST, 0.71), filter('peak', wav.rate, 2600, 1, 4)]) pass(x, f);

  // Loud parts come down and the rest comes up with it: over -22 dB, three to one.
  const over = 10 ** (-22 / 20);
  const up = Math.exp(-1 / (wav.rate * 0.004));
  const down = Math.exp(-1 / (wav.rate * 0.09));
  let level = 0;
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    const now = Math.abs(x[i]);
    level = now > level ? up * level + (1 - up) * now : down * level + (1 - down) * now;
    if (level > over) x[i] *= (over / level) ** (2 / 3);
    peak = Math.max(peak, Math.abs(x[i]));
  }
  const gain = 0.92 / peak;

  const { out, view: o } = emptyWav(n, wav.rate);
  for (let i = 0; i < n; i++) o.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i] * gain)) * 32767, true);
  return out;
}

/**
 * The same sound, played slower and a little deeper: fast bars have more time in them that way, and whoever only writes
 * down speech hears some of them differently. Only what it says about itself changes, so there's nothing to work out.
 */
export function slower(bytes, by = 0.88) {
  const wav = openWav(bytes);
  if (!wav || (wav.format !== 1 && wav.format !== 0xfffe)) return bytes;
  const out = Uint8Array.from(bytes);
  const view = new DataView(out.buffer);
  for (let at = 12; at + 8 <= out.length; ) {
    const size = view.getUint32(at + 4, true);
    if (tagAt(out, at) === 'fmt ') {
      const rate = Math.round(wav.rate * by);
      view.setUint32(at + 12, rate, true);
      view.setUint32(at + 16, (rate * wav.channels * wav.bits) / 8, true);
      return out;
    }
    at += 8 + size + (size % 2);
  }
  return bytes;
}

/** A piece of 16-bit sound, from one second to another. */
export function pieceOf(bytes, from, to) {
  const wav = openWav(bytes);
  if (!wav || wav.bits !== 16) return bytes;
  const step = 2 * wav.channels;
  const at = (sec) => wav.from + Math.max(0, Math.min(Math.floor((bytes.length - wav.from) / step), Math.round(sec * wav.rate))) * step;
  const mine = bytes.subarray(at(from), at(to));
  const { out } = emptyWav(mine.length / 2, wav.rate, wav.channels);
  out.set(mine, 44);
  return out;
}

/** 16-bit sound through some filters, as loud as it goes. */
export function shaped(bytes, filters) {
  const wav = openWav(bytes);
  if (!wav || wav.bits !== 16) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor((bytes.length - wav.from) / 2);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = view.getInt16(wav.from + i * 2, true) / 32768;
  for (const [kind, hz, q, db] of filters) pass(x, filter(kind, wav.rate, hz, q, db));
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  const { out, view: o } = emptyWav(n, wav.rate, wav.channels);
  for (let i = 0; i < n; i++) o.setInt16(44 + i * 2, (x[i] / peak) * 0.92 * 32767, true);
  return out;
}

// A whole song small enough to send in one request: one channel, a byte a sample, the way phone lines carry a voice
// (G.711 mu-law). Every browser can make it with nothing but arithmetic, the words come through as clear as in the
// file, and it means nobody's song has to be put in storage somewhere to be listened to.

/** The studio takes a little more than this (`MAX_SONG` in server/src/songread.mjs). */
export const MOST_SONG_BYTES = 4.2 * 1024 * 1024;
/** Under this many samples a second the ends of words start to go: that song's better off in storage. */
const FEWEST = 9000;

/** One sample, from -1 to 1, as its byte. */
export function squeeze(sample: number): number {
  const n = Math.round(Math.max(-1, Math.min(1, sample)) * 32635);
  const size = Math.abs(n) + 0x84;
  const step = Math.max(0, Math.floor(Math.log2(size)) - 7);
  return ~((n < 0 ? 0x80 : 0) | (step << 4) | ((size >> (step + 3)) & 0x0f)) & 0xff;
}

/** The song as a WAV that fits. Undefined when it's so long that nothing would be left of the words. */
export function smallSong(mono: Float32Array, sampleRate: number, most = MOST_SONG_BYTES): Blob | undefined {
  const room = most - 58;
  const rate = Math.min(sampleRate, Math.floor((room * sampleRate) / Math.max(1, mono.length)));
  if (rate < FEWEST) return undefined;
  const step = sampleRate / rate;
  const n = Math.min(Math.floor(room), Math.floor(mono.length / step));
  const file = new Uint8Array(58 + n);
  const view = new DataView(file.buffer);
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 50 + n, true);
  tag(8, 'WAVEfmt ');
  // Anything but plain sound carries two more bytes, and says how many samples there are.
  view.setUint32(16, 18, true);
  view.setUint16(20, 7, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  view.setUint16(36, 0, true);
  tag(38, 'fact');
  view.setUint32(42, 4, true);
  view.setUint32(46, n, true);
  tag(50, 'data');
  view.setUint32(54, n, true);
  for (let i = 0; i < n; i++) {
    // Fewer samples: each one's the middle of the ones it stands for, so nothing high folds over into the words.
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.min(mono.length, Math.floor((i + 1) * step)));
    let sum = 0;
    for (let j = from; j < to; j++) sum += mono[j];
    file[58 + i] = squeeze(sum / (to - from));
  }
  return new Blob([file.buffer as ArrayBuffer], { type: 'audio/wav' });
}

import { describe, expect, it } from 'vitest';

import { openWav, plainWav } from '../../../server/src/sound.mjs';
import { MAX_SONG } from '../../../server/src/songread.mjs';
import { MOST_SONG_BYTES, smallSong } from '../ulaw';

const tone = (seconds: number, rate = 22050) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.6 * Math.sin((2 * Math.PI * 440 * i) / rate));
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

describe('a whole song, small enough to send', () => {
  it('sounds the same when the studio opens it up again', async () => {
    const song = tone(2);
    const sent = await bytesOf(smallSong(song, 22050)!);
    // A byte a sample: half of what it would be.
    expect(sent.length).toBe(58 + song.length);
    expect(openWav(sent)).toMatchObject({ format: 7, channels: 1, rate: 22050, bits: 8 });
    const back = plainWav(sent);
    expect(openWav(back)).toMatchObject({ format: 1, rate: 22050, bits: 16 });
    const view = new DataView(back.buffer, back.byteOffset, back.byteLength);
    let off = 0;
    for (let i = 0; i < song.length; i++) off += (view.getInt16(44 + i * 2, true) / 32768 - song[i]) ** 2;
    // More than 35 dB under the sound itself.
    expect(Math.sqrt(off / song.length)).toBeLessThan(0.6 * Math.SQRT1_2 * 0.018);
  });

  it('holds quiet, loud and past loud', async () => {
    const back = plainWav(await bytesOf(smallSong(Float32Array.from([0, 1, -1, 2, -2, 0.001, -0.001]), 22050)!));
    const view = new DataView(back.buffer, back.byteOffset, back.byteLength);
    const said = Array.from({ length: 7 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(Math.abs(said[0])).toBeLessThan(10);
    expect(said[1]).toBeGreaterThan(31000);
    expect(said[2]).toBeLessThan(-31000);
    expect([said[3], said[4]]).toEqual([said[1], said[2]]);
    expect(said[5]).toBeGreaterThan(0);
    expect(said[6]).toBeLessThan(0);
  });

  it('gives a long one fewer samples a second, and a very long one to storage', async () => {
    const four = await bytesOf(smallSong(tone(240, 22050), 22050)!);
    expect(four.length).toBeLessThanOrEqual(MOST_SONG_BYTES);
    expect(MOST_SONG_BYTES).toBeLessThan(MAX_SONG);
    const wav = openWav(four)!;
    expect(wav.rate).toBeGreaterThan(16000);
    expect(wav.seconds).toBeCloseTo(240, 0);
    expect(smallSong(new Float32Array(22050 * 60 * 10), 22050)).toBeUndefined();
  });

  it("leaves a file that isn't one of these the way it is", () => {
    const words = new TextEncoder().encode('ID3 an mp3, or anything else');
    expect(plainWav(words)).toBe(words);
  });
});

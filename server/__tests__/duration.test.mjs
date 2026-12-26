import { describe, expect, it } from 'vitest';

import { videoSeconds } from '../src/duration.mjs';

// The length of a video, read from the few bytes of the file that say so.

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type, ...body) => {
  const all = body.flat();
  return [...u32(all.length + 8), ...[...type].map((c) => c.charCodeAt(0)), ...all];
};
const timed = (type, seconds, scale = 1000) => box(type, 0, 0, 0, 0, u32(0), u32(0), u32(scale), u32(Math.round(seconds * scale)), new Array(20).fill(0));
const moov = (movie, track = movie) => box('moov', timed('mvhd', movie), box('trak', box('mdia', timed('mdhd', track, 24000))));
const ftyp = box('ftyp', [105, 115, 111, 109], u32(0));

/** A file on a server that honours ranges, or one that ignores them. */
function served(bytes, { ranges = true } = {}) {
  const asked = [];
  const fetch = async (_url, init) => {
    const range = init.headers.range;
    asked.push(range);
    if (!ranges) return new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } });
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range).map(Number);
    const part = bytes.slice(from, Math.min(to + 1, bytes.length));
    return new Response(part, { status: 206, headers: { 'content-range': `bytes ${from}-${from + part.length - 1}/${bytes.length}` } });
  };
  return { fetch, asked };
}
const secondsOf = async (bytes, opts) => videoSeconds(served(new Uint8Array(bytes), opts).fetch, 'https://v3.fal.media/x.mp4');

describe('how long a video really runs', () => {
  it('reads it off the front of the file, the way this app writes them', async () => {
    expect(await secondsOf([...ftyp, ...moov(183.5), ...box('mdat', new Array(1000).fill(7))])).toBeCloseTo(183.5, 2);
    expect(await secondsOf([...ftyp, ...moov(42)], { ranges: false })).toBeCloseTo(42, 2);
  });

  it('finds it at the back without fetching the picture', async () => {
    const mdat = new Uint8Array(900_000).fill(9);
    const head = [...ftyp, ...u32(mdat.length + 8), ...[...'mdat'].map((c) => c.charCodeAt(0))];
    const tail = moov(61);
    const file = new Uint8Array(head.length + mdat.length + tail.length);
    file.set(head, 0);
    file.set(mdat, head.length);
    file.set(tail, head.length + mdat.length);
    const { fetch, asked } = served(file);
    expect(await videoSeconds(fetch, 'https://v3.fal.media/x.mp4')).toBeCloseTo(61, 2);
    // The first look, the last box's name, and the box.
    expect(asked).toHaveLength(3);
  });

  it('goes by the longest thing in the file, so a short label on a long track is no use', async () => {
    expect(await secondsOf([...ftyp, ...moov(5, 600)])).toBeCloseTo(600, 1);
  });

  it('reads a browser recording by the time on its last piece', async () => {
    const cluster = (ms) => [0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xe7, 0x83, (ms >> 16) & 255, (ms >> 8) & 255, ms & 255, 0xa3, 0x81, 0, 0, 0, 0, 0];
    const file = [0x1a, 0x45, 0xdf, 0xa3, ...new Array(40).fill(0x81), ...cluster(0), ...cluster(5000), ...cluster(95_000)];
    expect(await secondsOf(file)).toBeCloseTo(95, 1);
  });

  it('says nothing when it can not tell', async () => {
    expect(await secondsOf(new Array(64).fill(0))).toBeUndefined();
    expect(await secondsOf([...ftyp, ...box('mdat', [1, 2, 3])])).toBeUndefined();
    expect(await videoSeconds(async () => new Response('no', { status: 404 }), 'https://v3.fal.media/x.mp4')).toBeUndefined();
    expect(await videoSeconds(async () => Promise.reject(new Error('down')), 'https://v3.fal.media/x.mp4')).toBeUndefined();
  });
});

// How long a video really runs, read from the file itself: the browser says how long its export is, and
// the price goes by it, so this server checks. Only the few bytes that say so are fetched, never the
// whole file: an MP4 or MOV keeps its length in a "moov" box at the front or the back.
//
// Anything it can't read comes back undefined, and the caller decides what that means.

const FIRST = 256 * 1024;
const MAX_MOOV = 4 * 1024 * 1024;
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'mvex']);

const name4 = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

/** One box's header at `at`: its name, where its body starts and where it ends. Undefined past the end. */
function header(v, at) {
  if (at + 8 > v.byteLength) return undefined;
  const small = v.getUint32(at);
  const type = name4(v, at + 4);
  if (small === 1) {
    if (at + 16 > v.byteLength) return undefined;
    return { type, body: at + 16, end: at + v.getUint32(at + 8) * 2 ** 32 + v.getUint32(at + 12) };
  }
  return { type, body: at + 8, end: small === 0 ? Infinity : at + small };
}

/** Seconds out of an mvhd or mdhd box: how many ticks, over how many a second. */
function ticks(v, body) {
  const wide = v.getUint8(body) === 1;
  const scale = v.getUint32(body + (wide ? 20 : 12));
  const count = wide ? v.getUint32(body + 24) * 2 ** 32 + v.getUint32(body + 28) : v.getUint32(body + 16);
  // All ones is the format's way of saying "not known".
  const unknown = wide ? v.getUint32(body + 24) === 0xffffffff : count === 0xffffffff;
  return scale > 0 && !unknown ? count / scale : 0;
}

/** The longest length anything in a moov box claims: the movie, or any track in it. */
export function moovSeconds(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let longest = 0;
  let scale = 0;
  const walk = (from, to) => {
    for (let at = from; at < to; ) {
      const box = header(v, at);
      if (!box || box.end <= at) return;
      const end = Math.min(box.end, to);
      if (box.type === 'mvhd' && box.body + 20 <= end) {
        longest = Math.max(longest, ticks(v, box.body));
        scale = v.getUint32(box.body + (v.getUint8(box.body) === 1 ? 20 : 12));
      } else if (box.type === 'mdhd' && box.body + 20 <= end) longest = Math.max(longest, ticks(v, box.body));
      // A file written in pieces says its whole length here instead.
      else if (box.type === 'mehd' && box.body + 8 <= end && scale) longest = Math.max(longest, (v.getUint8(box.body) === 1 && box.body + 12 <= end ? v.getUint32(box.body + 4) * 2 ** 32 + v.getUint32(box.body + 8) : v.getUint32(box.body + 4)) / scale);
      else if (CONTAINERS.has(box.type)) walk(box.body, end);
      at = box.end;
    }
  };
  walk(0, v.byteLength);
  return longest > 0 ? longest : undefined;
}

/** A WebM from a browser's recorder often has no length written down, so it's the time on its last piece. */
function webmSeconds(tail) {
  // Cluster (1F 43 B6 75), then its size, then its Timestamp (E7), in milliseconds.
  let last;
  for (let i = 0; i + 14 < tail.length; i++) {
    if (tail[i] !== 0x1f || tail[i + 1] !== 0x43 || tail[i + 2] !== 0xb6 || tail[i + 3] !== 0x75) continue;
    let at = i + 4;
    const first = tail[at];
    if (!first) continue;
    at += Math.clz32(first) - 24 + 1;
    if (tail[at] !== 0xe7) continue;
    const size = (tail[at + 1] ?? 0) & 0x7f;
    if (!size || size > 6 || at + 2 + size > tail.length) continue;
    let ms = 0;
    for (let k = 0; k < size; k++) ms = ms * 256 + tail[at + 2 + k];
    last = Math.max(last ?? 0, ms / 1000);
  }
  return last;
}

/**
 * Seconds of video in the file at `url`, or undefined when it can't be read in time.
 * @param {typeof fetch} doFetch
 */
export async function videoSeconds(doFetch, url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  /** A slice of the file. A server that ignores the range sends it all, so reading stops as soon as there's enough. */
  const read = async (range, enough) => {
    const res = await doFetch(url, { headers: { range }, signal: controller.signal });
    if (!res.ok || !res.body) return undefined;
    const ranged = res.status === 206;
    if (!ranged && !range.startsWith('bytes=0-')) {
      await res.body.cancel().catch(() => undefined);
      return undefined;
    }
    const parts = [];
    let got = 0;
    const reader = res.body.getReader();
    while (got < enough) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
    }
    await reader.cancel().catch(() => undefined);
    const bytes = new Uint8Array(Math.min(got, enough));
    let at = 0;
    for (const p of parts) {
      const piece = p.subarray(0, bytes.length - at);
      bytes.set(piece, at);
      at += piece.length;
    }
    const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]) || (ranged ? undefined : Number(res.headers.get('content-length')) || undefined);
    return { bytes, total };
  };
  try {
    const head = await read(`bytes=0-${FIRST - 1}`, FIRST);
    if (!head || head.bytes.length < 16) return undefined;
    if (head.bytes[0] === 0x1a && head.bytes[1] === 0x45 && head.bytes[2] === 0xdf && head.bytes[3] === 0xa3) {
      const from = Math.max(0, (head.total ?? 0) - MAX_MOOV);
      const tail = head.total && head.total > FIRST ? await read(`bytes=${from}-${head.total - 1}`, MAX_MOOV) : head;
      return tail ? webmSeconds(tail.bytes) : undefined;
    }
    const v = new DataView(head.bytes.buffer);
    for (let at = 0, n = 0; n < 40; n++) {
      // The boxes at the top of the file, one after another. The picture itself is skipped, never fetched.
      let box = header(v, at);
      let from = 0;
      if (!box) {
        if (!head.total || at + 8 > head.total) return undefined;
        const more = await read(`bytes=${at}-${Math.min(head.total, at + 16) - 1}`, 16);
        if (!more || more.bytes.length < 8) return undefined;
        box = header(new DataView(more.bytes.buffer), 0);
        if (!box) return undefined;
        from = at;
      }
      const [body, end] = [box.body + from, box.end + from];
      if (box.type === 'moov') {
        const size = Math.min(end, head.total ?? end) - body;
        if (!(size > 0 && size <= MAX_MOOV)) return undefined;
        if (body + size <= head.bytes.length) return moovSeconds(head.bytes.slice(body, body + size));
        const moov = await read(`bytes=${body}-${body + size - 1}`, size);
        return moov ? moovSeconds(moov.bytes) : undefined;
      }
      if (!(end > at)) return undefined;
      at = end;
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

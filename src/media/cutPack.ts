// Every cutout of a stretch in one piece, to keep next to the take it's of.

/** A stretch of a take with somebody cut out of every frame of it. */
export interface CutOut {
  from: number;
  to: number;
  w: number;
  h: number;
  /** When every frame of it starts, in order, and them in it. */
  t: number[];
  packed: Uint8Array[];
  unsure: number;
  speed: number;
}

/** What wrote it. Cutouts from before the nets got better are worked out again. */
const KIND = 1;

export function packCuts({ from, to, w, h, t, packed, unsure, speed }: CutOut): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify({ kind: KIND, from, to, w, h, t, unsure, speed, sizes: packed.map((p) => p.length) }));
  const out = new Uint8Array(4 + head.length + packed.reduce((n, p) => n + p.length, 0));
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const p of packed) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Undefined for anything that isn't one of these, whole. */
export function unpackCuts(bytes: Uint8Array): CutOut | undefined {
  try {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    const { kind, sizes, ...rest } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))) as Omit<CutOut, 'packed'> & { kind: number; sizes: number[] };
    if (kind !== KIND || !sizes.length || sizes.length !== rest.t.length) return undefined;
    let at = 4 + size;
    const packed = sizes.map((n) => bytes.slice(at, (at += n)));
    return at === bytes.length ? { ...rest, packed } : undefined;
  } catch {
    return undefined;
  }
}

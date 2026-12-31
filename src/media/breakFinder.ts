// Where a video cuts, going by what every frame of it looks like at the size of a stamp. It's how the director
// knows how long each take runs in a video somebody shows them: measured on the phone, not guessed.

/** A frame, as this many squares a side of red, green and blue. */
export const GLANCE = 16;
/** Glances a second. */
export const GLANCES = 15;
export interface Glance {
  t: number;
  px: ArrayLike<number>;
}

/** Two pictures of different things are about 1 apart. A video that only fills part of the screen it was recorded off is a good deal less. */
const APART = 0.34;
/** A cut's this many times more than what's going on around it: a camera on the move does a lot all the time. */
const OVER = 2.4;
/** The glances around it that say so, on each side. */
const AROUND = 4;
/** A light going off, a hit on the beat: the picture from before it is back within this many. */
const BACK = 5;
/** Back means this much closer than the jump was. */
const SAME = 0.6;
/** Nothing's a shot of its own for less than this. */
const SHORTEST_SEC = 0.3;

/** The picture without its light: the same room is the same picture when the lights go down, or when it's turned black and white. */
function plain({ px }: Glance): Float32Array {
  let sum = 0;
  for (let i = 0; i < px.length; i++) sum += px[i];
  const mean = sum / px.length;
  let off = 0;
  for (let i = 0; i < px.length; i++) off += Math.abs(px[i] - mean);
  // A frame that's nearly one color has nothing in it but noise, and noise isn't a picture.
  const spread = off / px.length + 4;
  return Float32Array.from(px, (x) => (x - mean) / spread);
}

/** The seconds it cuts at, in order. */
export function breaksIn(glances: Glance[]): number[] {
  const n = glances.length;
  const seen = glances.map(plain);
  const apart = (a: number, b: number): number => {
    const x = seen[a];
    const y = seen[b];
    let sum = 0;
    for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]);
    return sum / x.length;
  };
  const jump = glances.map((_, i) => (i ? apart(i - 1, i) : 0));
  const found: { t: number; by: number }[] = [];
  for (let i = 1; i < n; i++) {
    const by = jump[i];
    if (by < APART) continue;
    let sum = 0;
    let count = 0;
    for (let k = Math.max(1, i - AROUND); k <= Math.min(n - 1, i + AROUND); k++) {
      if (k === i) continue;
      sum += jump[k];
      count++;
    }
    if (count && by < (OVER * sum) / count) continue;
    let back = false;
    for (let k = 1; k <= BACK && !back; k++) back = (i + k < n && apart(i - 1, i + k) < SAME * by) || (i - 1 - k >= 0 && apart(i - 1 - k, i) < SAME * by);
    if (back) continue;
    const last = found[found.length - 1];
    if (last && glances[i].t - last.t < SHORTEST_SEC) {
      if (by > last.by) Object.assign(last, { t: glances[i].t, by });
    } else found.push({ t: glances[i].t, by });
  }
  return found.map((x) => Math.round(x.t * 100) / 100);
}

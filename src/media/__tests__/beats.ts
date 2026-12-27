// Beats of every kind an artist brings, with the bar line known, to try the beat finder on. Each one has a melody
// that changes on the bar and somebody rapping over it who's never quite on the grid.

const SR = 22050;

interface Pattern {
  /** As it's counted. The pattern is sixteen steps: a bar of a slow beat, two of a fast one. */
  bpm: number;
  kick: number[];
  clap: number[];
  /** Quieter claps in between. */
  ghost?: number[];
  /** A step between hats. */
  hat: number;
  /** Kicks that ring like an 808. */
  sub?: boolean;
}

export const PATTERNS: Record<string, Pattern> = {
  trap: { bpm: 144, kick: [0, 3.5, 6, 10, 11], clap: [4, 12], hat: 1, sub: true },
  drill: { bpm: 142, kick: [0, 3, 10], clap: [4, 14], hat: 4 / 3, sub: true },
  // Kicks on 1, 4 and 7, claps a hair late of where you'd put them: read as 100 BPM before.
  detroit: { bpm: 150, kick: [0, 3, 6, 12], clap: [5, 13], ghost: [2, 10], hat: 1, sub: true },
  boomBap: { bpm: 88, kick: [0, 7, 10], clap: [4, 12], hat: 2 },
  westCoast: { bpm: 98, kick: [0, 3, 6, 8, 11], clap: [4, 12], hat: 2, sub: true },
  house: { bpm: 122, kick: [0, 4, 8, 12], clap: [4, 12], hat: 2 },
};

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `lead`: seconds into the file where a bar starts. */
export function makeBeat(p: Pattern, { lead = 0.026, seconds = 45, seed = 1 } = {}): Float32Array {
  const rand = rng(seed);
  const noise = () => rand() * 2 - 1;
  const vary = () => 0.8 + rand() * 0.4;
  const step = (p.bpm >= 125 ? 30 : 15) / p.bpm;
  const cycle = 16 * step;
  const out = new Float32Array(Math.round(seconds * SR));
  const add = (at: number, length: number, sound: (t: number) => number) => {
    const from = Math.round(at * SR);
    for (let i = 0; i < length * SR; i++) if (from + i >= 0 && from + i < out.length) out[from + i] += sound(i / SR);
  };
  for (let c = lead > 0.1 ? -1 : 0; lead + c * cycle < seconds; c++) {
    const at = lead + c * cycle;
    if (c >= 1) {
      for (const k of p.kick) {
        const v = 0.9 * vary();
        add(at + k * step, p.sub ? 0.5 : 0.25, (t) => v * Math.sin(2 * Math.PI * (48 * t + (38 * (1 - Math.exp(-t * 30))) / 30)) * Math.exp(-t * (p.sub ? 5 : 14)));
      }
      for (const k of [...p.clap, ...(p.ghost ?? [])]) {
        const v = (p.clap.includes(k) ? 0.55 : 0.2) * vary();
        let y = 0;
        add(at + k * step, 0.18, (t) => {
          y += 0.45 * (noise() - y);
          return v * y * Math.exp(-t * 22);
        });
      }
      for (let h = 0; h < 16; h += p.hat) {
        const v = 0.22 * vary();
        let last = 0;
        add(at + h * step, 0.06, (t) => {
          const w = noise();
          const d = w - last;
          last = w;
          return v * d * Math.exp(-t * 70);
        });
      }
    }
    for (const k of [0, 3, 6, 10, 13]) {
      const hz = 176 * Math.pow(2, ([0, 3, 7, 10][Math.floor(rand() * 4)] + [0, 5, -2, 3][((c % 4) + 4) % 4]) / 12);
      const v = 0.08 * vary();
      add(at + k * step, 0.5, (t) => v * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * 3) * Math.min(1, t * 200));
    }
    for (let k = 0; c >= 2 && k < 16; k++) {
      if (rand() < 0.35) continue;
      const hz = 110 + rand() * 60;
      const v = 0.1 * vary();
      add(at + (k + (rand() - 0.5) * 0.35) * step, 0.12, (t) => v * (Math.sin(2 * Math.PI * hz * t) + 0.4 * noise()) * Math.sin(Math.PI * Math.min(1, t / 0.12)));
    }
  }
  return out;
}

/** How far a bar line is from the real ones, in seconds. */
export function barOff(p: Pattern, lead: number, downbeat: number): number {
  const bar = 240 / p.bpm;
  const off = (((downbeat - lead) % bar) + bar) % bar;
  return Math.min(off, bar - off);
}

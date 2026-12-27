import { player } from '@/engine/band';
import { frameWidth } from '@/engine/shots';
import type { BandPlayer, SetGuide } from '@/engine/types';

// Whoever plays behind you, roughed in the same way in the 3D guide and on the storyboard: a person and
// what they play, in meters around where they stand. x is right of them, y is up, z is toward the phone.

export type Point = [number, number, number];

export interface Stroke {
  points: Point[];
  /** How thick, in meters. */
  wide: number;
}

export interface Disc {
  at: Point;
  r: number;
}

export interface BandFigure {
  head: Point;
  body: Stroke[];
  gear: Stroke[];
  discs: Disc[];
}

const mirror = (points: Point[]): Point[] => points.map(([x, y, z]) => [-x, y, z]);
const both = (points: Point[], wide: number): Stroke[] => [{ points, wide }, { points: mirror(points), wide }];

const STANDING = { head: [0, 1.66, 0] as Point, body: [{ points: [[0, 0.96, 0], [0, 1.36, 0]] as Point[], wide: 0.27 }, ...both([[0.09, 0.9, 0], [0.12, 0.47, 0.03], [0.15, 0.05, 0]], 0.11)] };
const SEATED = { head: [0, 1.28, -0.08] as Point, body: [{ points: [[0, 0.58, -0.1], [0, 0.98, -0.1]] as Point[], wide: 0.27 }, ...both([[0.1, 0.52, -0.06], [0.22, 0.5, 0.28], [0.24, 0.05, 0.32]], 0.11)] };
const arm = (points: Point[]): Stroke => ({ points, wide: 0.075 });

const FIGURES: Record<BandPlayer, BandFigure> = {
  drums: {
    head: SEATED.head,
    body: [...SEATED.body, arm([[-0.2, 1.0, -0.1], [-0.34, 0.8, 0.06], [-0.2, 0.86, 0.26]]), arm([[0.2, 1.0, -0.1], [0.36, 0.92, 0.04], [0.26, 1.12, 0.2]])],
    gear: [
      { points: [[-0.72, 1.06, 0.3], [-0.3, 1.12, 0.3]], wide: 0.025 },
      { points: [[-0.51, 1.09, 0.3], [-0.51, 0.02, 0.3]], wide: 0.018 },
      { points: [[0.32, 1.2, 0.3], [0.78, 1.14, 0.3]], wide: 0.025 },
      { points: [[0.56, 1.17, 0.3], [0.56, 0.02, 0.3]], wide: 0.018 },
      { points: [[-0.2, 0.86, 0.26], [-0.06, 0.78, 0.42]], wide: 0.02 },
      { points: [[0.26, 1.12, 0.2], [0.4, 1.2, 0.34]], wide: 0.02 },
    ],
    discs: [{ at: [0, 0.3, 0.46], r: 0.29 }, { at: [-0.34, 0.66, 0.36], r: 0.15 }, { at: [0.2, 0.74, 0.4], r: 0.13 }],
  },
  bass: {
    head: STANDING.head,
    body: [...STANDING.body, arm([[-0.2, 1.36, 0], [-0.4, 1.16, 0.12], [-0.5, 1.22, 0.2]]), arm([[0.2, 1.36, 0], [0.33, 1.08, 0.1], [0.16, 0.98, 0.2]])],
    gear: [{ points: [[0.14, 0.94, 0.18], [-0.78, 1.32, 0.2]], wide: 0.05 }],
    discs: [{ at: [0.16, 0.93, 0.18], r: 0.17 }],
  },
  guitar: {
    head: STANDING.head,
    body: [...STANDING.body, arm([[-0.2, 1.36, 0], [-0.38, 1.14, 0.12], [-0.44, 1.2, 0.2]]), arm([[0.2, 1.36, 0], [0.33, 1.08, 0.1], [0.14, 1.0, 0.2]])],
    gear: [{ points: [[0.14, 0.98, 0.18], [-0.62, 1.28, 0.2]], wide: 0.045 }],
    discs: [{ at: [0.15, 0.97, 0.18], r: 0.16 }],
  },
  keys: {
    head: STANDING.head,
    body: [...STANDING.body, ...both([[0.2, 1.36, 0], [0.3, 1.1, 0.12], [0.18, 0.96, 0.34]], 0.075)],
    gear: [
      { points: [[-0.6, 0.9, 0.38], [0.6, 0.9, 0.38]], wide: 0.09 },
      { points: [[-0.4, 0.86, 0.38], [0.34, 0.03, 0.38]], wide: 0.03 },
      { points: [[0.4, 0.86, 0.38], [-0.34, 0.03, 0.38]], wide: 0.03 },
    ],
    discs: [],
  },
  strings: {
    head: SEATED.head,
    body: [...SEATED.body, arm([[-0.2, 1.0, -0.1], [-0.3, 0.98, 0.1], [-0.08, 1.12, 0.18]]), arm([[0.2, 1.0, -0.1], [0.4, 0.8, 0.1], [0.32, 0.62, 0.3]])],
    gear: [{ points: [[0, 0.1, 0.3], [-0.06, 1.24, 0.12]], wide: 0.04 }, { points: [[0.42, 0.6, 0.34], [-0.34, 0.68, 0.34]], wide: 0.018 }],
    discs: [{ at: [0, 0.42, 0.28], r: 0.21 }, { at: [0, 0.72, 0.22], r: 0.15 }],
  },
  horns: {
    head: STANDING.head,
    body: [...STANDING.body, ...both([[0.2, 1.36, 0], [0.3, 1.24, 0.2], [0.05, 1.52, 0.32]], 0.075)],
    gear: [{ points: [[0, 1.58, 0.12], [0, 1.54, 0.6]], wide: 0.035 }],
    discs: [{ at: [0, 1.54, 0.62], r: 0.08 }],
  },
  percussion: {
    head: STANDING.head,
    body: [...STANDING.body, ...both([[0.2, 1.36, 0], [0.32, 1.12, 0.12], [0.18, 0.9, 0.3]], 0.075)],
    gear: [{ points: [[-0.18, 0.8, 0.36], [-0.18, 0.05, 0.36]], wide: 0.24 }, { points: [[0.18, 0.8, 0.36], [0.18, 0.05, 0.36]], wide: 0.24 }],
    discs: [],
  },
  dj: {
    head: STANDING.head,
    body: [...STANDING.body, ...both([[0.2, 1.36, 0], [0.34, 1.12, 0.12], [0.26, 0.98, 0.34]], 0.075)],
    gear: [
      { points: [[-0.72, 0.9, 0.38], [0.72, 0.9, 0.38]], wide: 0.06 },
      { points: [[-0.68, 0.88, 0.38], [-0.68, 0.03, 0.38]], wide: 0.03 },
      { points: [[0.68, 0.88, 0.38], [0.68, 0.03, 0.38]], wide: 0.03 },
    ],
    discs: [{ at: [-0.38, 0.99, 0.34], r: 0.11 }, { at: [0.38, 0.99, 0.34], r: 0.11 }],
  },
};

const move = ([x, y, z]: Point, [right, behind]: [number, number]): Point => [x + right, y, z - behind];

/** One player where they stand on this set. It goes by the frame: a tall one pulls everybody in close, a wide one spreads them out. */
export function bandFigure(id: BandPlayer, guide: Pick<SetGuide, 'camera' | 'lensMm' | 'upright'>): BandFigure {
  const f = FIGURES[id];
  const [out, behind] = player(id).at;
  const spot: [number, number] = [(out * frameWidth(guide.camera.z + behind, guide.lensMm, guide.upright)) / 2, behind];
  const strokes = (all: Stroke[]) => all.map((s) => ({ ...s, points: s.points.map((p) => move(p, spot)) }));
  return { head: move(f.head, spot), body: strokes(f.body), gear: strokes(f.gear), discs: f.discs.map((d) => ({ ...d, at: move(d.at, spot) })) };
}

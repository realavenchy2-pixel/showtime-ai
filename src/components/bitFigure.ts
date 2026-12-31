import type { Bit } from '@/engine/types';

// The artist in a bit, for the 3D guide: walking up on the phone, counting money, leaning back, head down. Joints in
// meters, the same ones the standing figure has, moved to where they are at this moment of it.

type Vec = [number, number, number];

export interface Figure {
  head: Vec;
  /** Hips to the base of the neck. */
  torso: [Vec, Vec];
  /** Each one shoulder, elbow, hand. */
  arms: Vec[][];
  /** Each one hip, knee, foot. */
  legs: Vec[][];
}

/** How long the walk up takes, and how long they stay there. */
const WALK_SEC = 2.6;
const STAY_SEC = 1.2;

const mirror = (joints: Vec[]): Vec[] => joints.map(([x, y, z]): Vec => [-x, y, z]);
const ease = (u: number) => u * u * (3 - 2 * u);

/** Where they are at this second, and how far into it they are, 0 to 1. */
function bitAt(bit: Bit, t: number): { x: number; z: number; walking: number } {
  const u = Math.min(1, (t % (WALK_SEC + STAY_SEC)) / WALK_SEC);
  const on = ease(u);
  const moves = bit.from[0] !== bit.to[0] || bit.from[1] !== bit.to[1];
  return { x: bit.from[0] + (bit.to[0] - bit.from[0]) * on, z: bit.from[1] + (bit.to[1] - bit.from[1]) * on, walking: moves && u < 1 ? 1 : 0 };
}

export function bitFigure(bit: Bit, t: number): Figure {
  const { x, z, walking } = bitAt(bit, t);
  const sway = Math.sin(t * Math.PI * 2 * 0.8);
  const stride = walking * Math.sin(t * Math.PI * 2 * 1.25) * 0.24;
  const leg = (side: 1 | -1): Vec[] => [[0.09 * side, 0.9, 0], [0.11 * side, 0.48, 0.05 + stride * side * 0.6], [0.13 * side, 0.05 + Math.max(0, stride * side) * 0.25, stride * side]];
  let figure: Figure;
  switch (bit.doing) {
    case 'walkUp': {
      // One hand up at the lens, the way anybody raps to a phone.
      const near = bit.to[1] ? (z - bit.from[1]) / (bit.to[1] - bit.from[1]) : 0;
      figure = {
        head: [0, 1.68, 0.06 + near * 0.16],
        torso: [[0, 0.96, 0], [0, 1.38, 0.02 + near * 0.12]],
        arms: [
          [[0.2, 1.4, near * 0.12], [0.36, 1.22, 0.16], [0.2, 1.36 + sway * 0.07, 0.42]],
          mirror([[0.2, 1.4, near * 0.12], [0.31, 1.13, -0.04 - stride * 0.5], [0.27, 0.92, 0.1 - stride]]),
        ],
        legs: [leg(1), leg(-1)],
      };
      break;
    }
    case 'count':
      figure = {
        head: [0, 1.69, 0.02],
        torso: [[0, 0.96, 0], [0, 1.38, 0]],
        arms: [
          [[0.2, 1.4, 0], [0.29, 1.13, 0.08], [0.06 + Math.max(0, sway) * 0.1, 1.2, 0.3]],
          mirror([[0.2, 1.4, 0], [0.29, 1.13, 0.08], [0.04, 1.17, 0.29]]),
        ],
        legs: [leg(1), leg(-1)],
      };
      break;
    case 'leanBack': {
      // Side on to the phone, and way back.
      const back = 0.3 + sway * 0.05;
      figure = {
        head: [-back * 1.25, 1.6, 0],
        torso: [[0.02, 0.92, 0], [-back * 0.85, 1.32, 0]],
        arms: [
          [[-back * 0.82, 1.33, 0.18], [0.02, 1.16, 0.22], [0.2, 1.4 + sway * 0.06, 0.18]],
          [[-back * 0.82, 1.33, -0.18], [-back - 0.02, 1.05, -0.24], [0.02, 0.98, -0.2]],
        ],
        legs: [
          [[0.02, 0.88, 0.09], [0.2, 0.5, 0.1], [0.1, 0.05, 0.12]],
          [[0.02, 0.88, -0.09], [0.12, 0.47, -0.1], [-0.08, 0.05, -0.12]],
        ],
      };
      break;
    }
    case 'headDown': {
      const bob = sway * 0.04;
      figure = {
        head: [0, 1.38 + bob, 0.42],
        torso: [[0, 0.92, -0.06], [0, 1.26 + bob, 0.22]],
        arms: [
          [[0.2, 1.27 + bob, 0.2], [0.42, 1.08, 0.2], [0.34, 1.26 + sway * 0.12, 0.44]],
          mirror([[0.2, 1.27 + bob, 0.2], [0.42, 1.08, 0.2], [0.34, 1.26 - sway * 0.12, 0.44]]),
        ],
        legs: [leg(1), leg(-1)],
      };
      break;
    }
  }
  const move = ([a, b, c]: Vec): Vec => [a + x, b, c + z];
  return { head: move(figure.head), torso: [move(figure.torso[0]), move(figure.torso[1])], arms: figure.arms.map((l) => l.map(move)), legs: figure.legs.map((l) => l.map(move)) };
}

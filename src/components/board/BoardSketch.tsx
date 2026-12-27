import type { ReactNode } from 'react';
import Svg, { Circle, Ellipse, G, Line, Path, Polyline, Rect } from 'react-native-svg';

import type { Format, SetGuide } from '@/engine/types';
import { color } from '@/theme/tokens';

import { bandFigure, type Point } from '../bandFigure';
import { settingOf, type Setting } from './setting';

// A scene the way a storyboard artist would rough it in: you at the size the shot has you, in the pose
// the scene has you in, with the place sketched behind. Drawn from the scene's own set guide, so the
// close-ups are close and the low angles are low.

const SIZE: Record<Format, [number, number]> = { '9:16': [90, 160], '16:9': [160, 90], '4:5': [100, 125], '1:1': [110, 110] };

const LINE = color.chalk;
const BACK = color.ash;

interface Props {
  guide?: SetGuide;
  /** What the place is, in the plan's words: it picks what's sketched behind you. */
  place?: string;
  format?: Format;
  /** Only what the camera sees, with nobody in it: a cutaway. */
  empty?: boolean;
  /** Over a picture of the place: only the person. */
  bare?: boolean;
}

export function BoardSketch({ guide, place = '', format = '9:16', empty, bare }: Props) {
  const [w, h] = SIZE[format];
  // A cutaway's often a thing, not a place: then it's just the lens closing in on it.
  const setting = settingOf(place);
  const insert = empty && setting === 'room';
  // How much of a standing person the frame holds, floor to top, in meters. No guide: a full figure.
  const [lo, hi] = guide?.frame ?? [0, 1.8];
  const room = guide?.framing === 'wide' || !guide ? 0.16 : 0.08;
  const span = (hi - lo) * (1 + room * 2);
  const scale = h / span;
  const y = (m: number) => h - (m - lo + (hi - lo) * room) * scale;
  // A half step off center, the way the guide places the phone.
  const cx = w / 2 - Math.sign(guide?.camera.x ?? 0) * w * 0.06;
  const near = guide?.framing === 'close' ? 1.7 : guide?.framing === 'medium' ? 1.3 : 1;
  // From below, the floor drops out of the frame; from above, there's more of it.
  const horizon = guide?.angle === 'low' ? 0.86 : guide?.angle === 'high' ? 0.5 : 0.7;
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice">
      {bare ? null : (
        <>
          <Rect width={w} height={h} fill={color.flat} />
          {insert ? null : <Rect y={h * horizon} width={w} height={h * (1 - horizon)} fill={color.rig} />}
          <G opacity={empty ? 0.95 : 0.55}>
            {insert ? <Insert w={w} h={h} /> : <Behind setting={setting} w={w} h={h} floor={h * horizon} near={near} low={guide?.angle === 'low'} />}
          </G>
        </>
      )}
      {empty || !guide?.band ? null : <Players guide={guide} cx={cx} y={y} m={scale} />}
      {empty ? null : <You guide={guide} cx={cx} y={y} m={scale} />}
      {guide && !empty ? <Move guide={guide} w={w} h={h} /> : null}
    </Svg>
  );
}

/** The band behind you, smaller the further back they are, the way the phone sees them. */
function Players({ guide, cx, y, m }: { guide: SetGuide; cx: number; y: (meters: number) => number; m: number }) {
  const eye = guide.camera.height;
  const away = guide.camera.z;
  const size = (at: Point) => (m * away) / Math.max(0.5, away - at[2]);
  const spot = (at: Point): [number, number] => [cx + at[0] * size(at), y(eye) - (at[1] - eye) * size(at)];
  const path = (points: Point[]) => points.map((p) => spot(p).map((n) => n.toFixed(1)).join(',')).join(' ');
  const band = (guide.band ?? []).map((id) => ({ id, ...bandFigure(id, guide) })).sort((a, b) => a.head[2] - b.head[2]);
  return (
    <G opacity={0.8}>
      {band.map(({ id, head, body, gear, discs }) => (
        <G key={id}>
          {body.map((s, i) => (
            <Polyline key={`b${i}`} points={path(s.points)} fill="none" stroke={BACK} strokeWidth={Math.max(0.8, s.wide * size(s.points[0]))} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          <Circle cx={spot(head)[0]} cy={spot(head)[1]} r={0.115 * size(head)} fill={BACK} />
          {discs.map((d, i) => (
            <Circle key={`d${i}`} cx={spot(d.at)[0]} cy={spot(d.at)[1]} r={d.r * size(d.at)} fill={color.flat} stroke={LINE} strokeOpacity={0.6} strokeWidth={0.7} />
          ))}
          {gear.map((s, i) => (
            <Polyline key={`g${i}`} points={path(s.points)} fill="none" stroke={LINE} strokeOpacity={0.6} strokeWidth={Math.max(0.6, s.wide * size(s.points[0]))} strokeLinecap="round" />
          ))}
        </G>
      ))}
    </G>
  );
}

/** You, roughed in: a filled figure with a bright edge, so it reads small and over a picture. */
function You({ guide, cx, y, m }: { guide?: SetGuide; cx: number; y: (meters: number) => number; m: number }) {
  const pose = guide?.pose ?? 'stand';
  const kinds = new Set((guide?.props ?? []).map((p) => p.kind));
  const x = (meters: number) => cx + meters * m;
  const p = (a: number, b: number) => `${x(a).toFixed(1)} ${y(b).toFixed(1)}`;
  const edge = Math.max(0.7, m * 0.012);
  const body = { fill: color.hairline, stroke: LINE, strokeWidth: edge, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const limb = (points: [number, number][], key: string, width = 0.12) => (
    <G key={key}>
      <Polyline points={points.map(([a, b]) => `${x(a)},${y(b)}`).join(' ')} fill="none" stroke={LINE} strokeWidth={width * m + edge * 2} strokeLinecap="round" strokeLinejoin="round" />
      <Polyline points={points.map(([a, b]) => `${x(a)},${y(b)}`).join(' ')} fill="none" stroke={color.hairline} strokeWidth={width * m} strokeLinecap="round" strokeLinejoin="round" />
    </G>
  );
  // Everything hangs off where the hips are: seated is a lower person with their knees at you.
  const sit = pose === 'sit';
  const drop = sit ? 0.44 : 0;
  const shoulder = 1.42 - drop;
  const hip = 0.94 - drop;
  const torso = `M ${p(-0.21, shoulder - 0.03)} Q ${p(-0.19, shoulder + 0.05)} ${p(-0.07, shoulder + 0.06)} L ${p(0.07, shoulder + 0.06)} Q ${p(0.19, shoulder + 0.05)} ${p(0.21, shoulder - 0.03)} L ${p(0.16, hip)} L ${p(-0.16, hip)} Z`;
  const mic = kinds.has('stand') || kinds.has('mic');
  // In front of a band they're on the mic, holding it, with the cable down to the floor.
  const held = !!guide?.band && !mic && !sit;
  const arms: [number, number][][] =
    pose === 'hang'
      ? [[[-0.2, shoulder], [-0.32, shoulder + 0.3], [-0.42, 2.04]], [[0.2, shoulder], [0.32, shoulder + 0.3], [0.42, 2.04]]]
      : sit
        ? [[[-0.2, shoulder - 0.05], [-0.27, shoulder - 0.32], [-0.15, hip + 0.06]], [[0.2, shoulder - 0.05], [0.27, shoulder - 0.32], [0.15, hip + 0.06]]]
        : [[[-0.2, shoulder - 0.05], [-0.28, shoulder - 0.32], [-0.24, hip - 0.04]], mic ? [[0.2, shoulder - 0.05], [0.31, shoulder - 0.26], [0.1, shoulder + 0.02]] : held ? [[0.2, shoulder - 0.05], [0.33, shoulder - 0.27], [0.12, shoulder - 0.02]] : [[0.2, shoulder - 0.05], [0.34, shoulder - 0.27], [0.15, shoulder - 0.16]]];
  const legs: [number, number][][] = sit
    ? [[[-0.1, hip], [-0.17, hip - 0.04], [-0.16, 0.06]], [[0.1, hip], [0.17, hip - 0.04], [0.16, 0.06]]]
    : [[[-0.09, hip], [-0.12, 0.5], [-0.15, 0.05]], [[0.09, hip], [0.1, 0.5], [0.13, 0.05]]];
  const head = shoulder + 0.24;
  return (
    <G transform={pose === 'lean' ? `rotate(-6 ${x(0)} ${y(0)})` : undefined}>
      {sit ? <Rect x={x(-0.3)} y={y(hip + 0.02)} width={0.6 * m} height={0.06 * m} rx={0.02 * m} fill={BACK} /> : null}
      {legs.map((l, i) => limb(l, `l${i}`, 0.15))}
      <Path d={torso} {...body} />
      {arms.map((a, i) => limb(a, `a${i}`, 0.095))}
      <Rect x={x(-0.05)} y={y(shoulder + 0.13)} width={0.1 * m} height={0.1 * m} fill={color.hairline} />
      <Ellipse cx={x(0)} cy={y(head)} rx={0.098 * m} ry={0.128 * m} {...body} />
      {/* Hair, eyes and a mouth: enough to see which way they face. */}
      <Path d={`M ${p(-0.1, head + 0.02)} Q ${p(-0.115, head + 0.145)} ${p(0, head + 0.15)} Q ${p(0.115, head + 0.145)} ${p(0.1, head + 0.02)} Q ${p(0.07, head + 0.075)} ${p(0, head + 0.078)} Q ${p(-0.07, head + 0.075)} ${p(-0.1, head + 0.02)} Z`} {...body} fill={color.stage} />
      <Circle cx={x(-0.036)} cy={y(head + 0.004)} r={0.0085 * m} fill={LINE} />
      <Circle cx={x(0.036)} cy={y(head + 0.004)} r={0.0085 * m} fill={LINE} />
      <Path d={`M ${p(-0.03, head - 0.066)} Q ${p(0, head - 0.078)} ${p(0.03, head - 0.066)}`} stroke={LINE} strokeWidth={edge} strokeLinecap="round" fill="none" />
      {pose === 'hang' ? <Line x1={x(-0.7)} y1={y(2.08)} x2={x(0.7)} y2={y(2.08)} stroke={LINE} strokeWidth={0.05 * m} strokeLinecap="round" /> : null}
      {kinds.has('stand') ? <Line x1={x(0.05)} y1={y(0)} x2={x(0.03)} y2={y(shoulder + 0.06)} stroke={LINE} strokeWidth={edge * 1.4} /> : null}
      {kinds.has('mic') ? <Line x1={x(0.03)} y1={y(3)} x2={x(0.03)} y2={y(shoulder + 0.12)} stroke={LINE} strokeWidth={edge} /> : null}
      {mic ? <Ellipse cx={x(0.03)} cy={y(shoulder + 0.09)} rx={0.034 * m} ry={0.045 * m} fill={LINE} /> : null}
      {held ? (
        <G>
          <Path d={`M ${p(0.13, shoulder - 0.04)} C ${p(0.24, shoulder - 0.5)} ${p(0.16, 0.5)} ${p(0.3, 0.02)} S ${p(0.55, -0.04)} ${p(0.8, 0.02)}`} stroke={LINE} strokeOpacity={0.55} strokeWidth={edge} fill="none" />
          <Line x1={x(0.13)} y1={y(shoulder - 0.05)} x2={x(0.045)} y2={y(shoulder + 0.09)} stroke={LINE} strokeWidth={0.042 * m} strokeLinecap="round" />
          <Circle cx={x(0.035)} cy={y(shoulder + 0.105)} r={0.041 * m} fill={LINE} />
        </G>
      ) : null}
      {kinds.has('table') ? <Rect x={x(-0.6)} y={y(0.78)} width={1.2 * m} height={0.05 * m} fill={LINE} /> : null}
    </G>
  );
}

/** The camera's move, as the arrow a storyboard has: in, out, around, or loose with the beat. */
function Move({ guide, w, h }: { guide: SetGuide; w: number; h: number }) {
  const s = Math.min(w, h) * 0.07;
  const y0 = h - s * 1.7;
  const x0 = w - s * 2.2;
  const stroke = { stroke: LINE, strokeWidth: s * 0.24, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  let mark: ReactNode = null;
  if (guide.move === 'push') mark = <Path d={`M ${x0} ${y0 + s} L ${x0} ${y0 - s} M ${x0 - s * 0.7} ${y0 - s * 0.3} L ${x0} ${y0 - s} L ${x0 + s * 0.7} ${y0 - s * 0.3}`} {...stroke} />;
  else if (guide.move === 'pull') mark = <Path d={`M ${x0} ${y0 - s} L ${x0} ${y0 + s} M ${x0 - s * 0.7} ${y0 + s * 0.3} L ${x0} ${y0 + s} L ${x0 + s * 0.7} ${y0 + s * 0.3}`} {...stroke} />;
  else if (guide.move === 'arc') mark = <Path d={`M ${x0 - s} ${y0 + s * 0.5} Q ${x0} ${y0 + s * 1.5} ${x0 + s} ${y0 - s * 0.2} M ${x0 + s * 0.3} ${y0 - s * 0.1} L ${x0 + s} ${y0 - s * 0.2} L ${x0 + s * 1.1} ${y0 + s * 0.6}`} {...stroke} />;
  else if (guide.move === 'sway') mark = <Path d={`M ${x0 - s} ${y0} L ${x0 + s} ${y0} M ${x0 - s * 0.5} ${y0 - s * 0.5} L ${x0 - s} ${y0} L ${x0 - s * 0.5} ${y0 + s * 0.5} M ${x0 + s * 0.5} ${y0 - s * 0.5} L ${x0 + s} ${y0} L ${x0 + s * 0.5} ${y0 + s * 0.5}`} {...stroke} />;
  return mark ? <G opacity={0.75}>{mark}</G> : null;
}

/** The lens closing in on one thing: corners around it, and the light it catches. */
function Insert({ w, h }: { w: number; h: number }) {
  const r = Math.min(w, h) * 0.3;
  const [x, y] = [w / 2, h / 2];
  const arm = r * 0.45;
  const stroke = { stroke: BACK, strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const corner = (sx: number, sy: number) => `M ${x + sx * r} ${y + sy * (r - arm)} V ${y + sy * r} H ${x + sx * (r - arm)}`;
  return (
    <G>
      <Path d={[corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)].join(' ')} {...stroke} />
      <Circle cx={x} cy={y} r={r * 0.42} {...stroke} />
      <Path d={`M ${x - r * 0.2} ${y - r * 0.18} A ${r * 0.27} ${r * 0.27} 0 0 1 ${x + r * 0.05} ${y - r * 0.27}`} {...stroke} />
    </G>
  );
}

/** What's behind you, in a few lines. Everything's drawn on a 100 by 100 card and laid on the floor line. */
function Behind({ setting, w, h, floor, near, low }: { setting: Setting; w: number; h: number; floor: number; near: number; low?: boolean }) {
  const k = (Math.max(w, h * 0.75) / 100) * near;
  const stroke = { stroke: BACK, strokeWidth: 1.1 / Math.sqrt(near), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  // Closer in, the camera's at your face: the place slides down with it.
  const top = floor - 100 * k + (near > 1 ? h * 0.12 * near : 0) + (low ? h * 0.06 : 0);
  return (
    <G transform={`translate(${w / 2 - 50 * k} ${top}) scale(${k})`}>
      <Path d={DRAWN[setting]} {...stroke} />
    </G>
  );
}

/** One path per place: y 100 is the floor line. */
const DRAWN: Record<Setting, string> = {
  room: 'M -40 100 H 140 M 8 62 H 30 V 100 M 8 62 V 100 M 12 62 V 52 H 26 V 62 M 72 30 H 92 V 52 H 72 Z M 82 30 V 26',
  window: 'M -40 100 H 140 M 8 26 H 44 V 78 H 8 Z M 26 26 V 78 M 8 52 H 44 M 2 20 Q 6 52 0 88 M 50 20 Q 46 52 52 88 M 2 20 H 50 M 74 60 H 96 V 100 M 74 60 V 100',
  bedroom: 'M -40 100 H 140 M 4 100 V 66 H 40 V 100 M 4 82 H 40 M 8 82 V 76 H 20 V 82 M 24 82 V 76 H 36 V 82 M 66 28 H 94 V 66 H 66 Z M 80 28 V 66 M 66 47 H 94',
  kitchen: 'M -40 100 H 140 M -10 72 H 40 V 100 M 0 72 V 100 M 20 72 V 100 M -10 30 H 36 V 52 H -10 Z M 13 30 V 52 M 66 26 H 92 V 100 M 66 26 V 100 M 66 58 H 92 M 88 40 V 50 M 88 66 V 78',
  hallway: 'M -30 4 L 38 40 H 62 L 130 4 M 38 40 V 100 M 62 40 V 100 M -30 150 L 38 100 H 62 L 130 150 M 8 28 V 122 M 92 28 V 122 M 50 40 V 48 M 45 52 A 5 5 0 0 0 55 52 Z',
  stairs: 'M -40 100 H 20 V 90 H 32 V 80 H 44 V 70 H 56 V 60 H 68 V 50 H 80 V 40 H 140 M 14 66 L 74 16 M 20 90 V 62 M 44 70 V 42 M 68 50 V 22',
  street: 'M -40 100 H 140 M -20 100 V 44 L 0 30 L 20 44 V 100 M -8 100 V 78 H 6 V 100 M -10 54 H 2 V 64 H -10 Z M 28 100 V 52 L 46 38 L 64 52 V 100 M 36 62 H 46 V 74 H 36 Z M 86 100 V 20 Q 86 12 96 12 M 92 12 H 102 V 17 H 92 Z M 72 116 H 130',
  car: 'M -40 100 H 140 M 0 92 V 78 Q 2 72 12 70 L 24 56 Q 26 53 32 53 H 66 Q 71 53 74 57 L 84 70 Q 98 72 100 80 V 92 H 90 M 76 92 H 26 M 12 92 H 0 M 26 92 A 7 7 0 1 0 12 92 A 7 7 0 1 0 26 92 M 90 92 A 7 7 0 1 0 76 92 A 7 7 0 1 0 90 92 M 28 70 L 36 58 H 48 V 70 Z M 53 70 V 58 H 66 L 74 70 Z',
  studio: 'M -40 100 H 140 M 0 20 H 30 V 50 H 0 Z M 0 30 H 30 M 0 40 H 30 M 10 20 V 50 M 20 20 V 50 M 70 20 H 100 V 50 H 70 Z M 70 30 H 100 M 70 40 H 100 M 80 20 V 50 M 90 20 V 50 M 2 76 H 34 V 100 M 2 76 V 100 M 8 76 V 64 H 28 V 76 M 74 66 H 96 V 100 H 74 Z M 85 76 A 5 5 0 1 0 85.1 76 M 85 90 A 4 4 0 1 0 85.1 90',
  stage: 'M -40 100 H 140 M -20 8 H 120 M 6 8 V 14 L 0 24 H 12 L 6 14 M 34 8 V 14 L 28 24 H 40 L 34 14 M 66 8 V 14 L 60 24 H 72 L 66 14 M 94 8 V 14 L 88 24 H 100 L 94 14 M 3 24 L -14 96 M 31 24 L 22 96 M 69 24 L 78 96 M 97 24 L 114 96 M -20 100 V 62 H -2 V 100 M 102 100 V 62 H 120 V 100',
  crowd: 'M -40 100 H 140 M -4 100 Q -4 84 8 84 Q 20 84 20 100 M 8 82 A 6 6 0 1 0 8.1 82 M 80 100 Q 80 84 92 84 Q 104 84 104 100 M 92 82 A 6 6 0 1 0 92.1 82 M 24 96 Q 24 80 34 80 Q 44 80 44 96 M 34 78 A 5 5 0 1 0 34.1 78 M 58 96 Q 58 80 68 80 Q 78 80 78 96 M 68 78 A 5 5 0 1 0 68.1 78',
  roof: 'M -40 100 H 140 M -40 88 H 140 M -20 88 V 60 H -4 V 88 M 4 88 V 46 H 22 V 88 M 9 54 H 17 M 9 64 H 17 M 9 74 H 17 M 62 88 V 38 H 78 V 88 M 66 46 H 74 M 66 56 H 74 M 66 66 H 74 M 86 88 V 56 H 106 V 88 M 90 64 H 102 M 90 74 H 102 M 40 22 A 7 7 0 1 0 40.1 22',
  outside: 'M -40 100 H 140 M -20 100 V 66 H 120 V 100 M -20 74 H 120 M -20 90 H 120 M -6 66 V 100 M 8 66 V 100 M 22 66 V 100 M 78 66 V 100 M 92 66 V 100 M 106 66 V 100 M 12 66 V 48 M 12 48 Q -8 46 0 32 Q 2 18 16 22 Q 32 20 28 36 Q 32 48 12 48 M 82 26 A 8 8 0 1 0 82.1 26',
  garage: 'M -40 100 H 140 M 0 30 H 100 V 100 M 0 30 V 100 M 0 44 H 100 M 0 58 H 100 M 0 72 H 100 M 0 86 H 100 M 50 -6 V 10 M 42 18 L 46 10 H 54 L 58 18 Z',
  basement: 'M -40 100 H 140 M -40 10 H 140 M 50 10 V 22 M 44 28 A 6 6 0 0 0 56 28 Q 56 22 50 22 Q 44 22 44 28 M -10 40 H 14 M 0 52 H 22 M -14 64 H 8 M 82 38 H 108 M 76 50 H 100 M 86 62 H 112 M 78 100 V 74 H 100 V 100 M 78 86 H 100',
  water: 'M -40 74 H 140 M -40 82 Q -30 78 -20 82 T 0 82 T 20 82 T 40 82 T 60 82 T 80 82 T 100 82 T 120 82 M -30 92 Q -20 88 -10 92 T 10 92 T 30 92 T 50 92 T 70 92 T 90 92 T 110 92 M 76 74 A 13 13 0 0 0 50 74 M 8 74 Q 10 52 16 38 M 16 38 Q 4 34 -4 42 M 16 38 Q 14 26 2 24 M 16 38 Q 26 28 36 32 M 16 38 Q 28 38 32 48',
};

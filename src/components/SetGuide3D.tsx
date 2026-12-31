import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Polyline, Text as SvgText } from 'react-native-svg';

import { player } from '@/engine/band';
import { phoneHigh, type Filming } from '@/engine/crew';
import { feet, frameHeight, frameWidth, MOVE_NAME, shotTitle } from '@/engine/shots';
import type { SetGuide } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { money } from '@/engine/whiteRoom';

import { bandFigure } from './bandFigure';
import { bitFigure, walkAt, walked, type Figure } from './bitFigure';
import { Minus, Plus, RotateCcw, Smartphone } from './icons';
import { Press } from './Press';
import { T } from './T';

// The set guide in 3D: your mark on the floor, the wall behind you, where the phone stands, how
// high, what it sees, and you in the scene's pose: standing, seated, hanging on, leaning back.
// Flip to "A friend films" to see the person holding the phone and the move they make, or to a stand that follows
// them, and it's them who moves and the phone that turns.
// Drag to walk around the set. Drawn with SVG so it runs the same on the phone and the web.

type Vec = [number, number, number];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Props are drawn in warm light, so they read apart from you and the phone. */
const PROP = '#FFD27A';
const FONT = 'Inter, system-ui, sans-serif';

const MODES: { how: Filming; title: string }[] = [
  { how: 'stand', title: 'On a stand' },
  { how: 'follows', title: 'It follows me' },
  { how: 'friend', title: 'A friend' },
];

interface Props {
  guide: SetGuide;
  height?: number;
  /** Small, no labels or hint: for lists. */
  compact?: boolean;
  /** How the phone's held, and what to do when that changes. Left out, the switch is only a way to look. */
  how?: Filming;
  onHow?: (how: Filming) => void;
}

/** A limb and its mirror image. */
const both = (joints: Vec[]): Vec[][] => [joints, joints.map(([x, y, z]): Vec => [-x, y, z])];

/** The arm that has the mic, and the mic: from the hand to just under the mouth, its cable down to the floor. */
const ON_MIC: Vec[] = [[0.2, 1.4, 0], [0.34, 1.17, 0.1], [0.11, 1.42, 0.22]];
const MIC: Vec[] = [[0.12, 1.38, 0.21], [0.04, 1.53, 0.21]];
const CABLE: Vec[] = [[0.12, 1.37, 0.21], [0.2, 0.95, 0.2], [0.24, 0.4, 0.2], [0.36, 0.02, 0.24], [0.8, 0.02, 0.1]];

function figureFor(guide: SetGuide): Figure {
  const kinds = new Set((guide.props ?? []).map((p) => p.kind));
  const legs = both([[0.09, 0.9, 0], [0.13, 0.47, 0.03], [0.16, 0.05, 0]]);
  switch (guide.pose) {
    case 'sit':
      return {
        head: [0, 1.27, -0.14],
        torso: [[0, 0.58, -0.14], [0, 0.98, -0.16]],
        arms: both(kinds.has('table') ? [[0.2, 1.0, -0.15], [0.29, 0.84, 0.04], [0.2, 0.92, 0.26]] : [[0.2, 1.0, -0.15], [0.28, 0.76, 0], [0.17, 0.6, 0.26]]),
        legs: both([[0.1, 0.52, -0.1], [0.16, 0.5, 0.34], [0.17, 0.05, 0.4]]),
      };
    case 'lean':
      return {
        head: [0, 1.65, -0.16],
        torso: [[0, 0.96, -0.1], [0, 1.36, -0.15]],
        arms: both([[0.2, 1.38, -0.15], [0.35, 1.18, -0.3], [0.38, 1.0, -0.3]]),
        legs: both([[0.09, 0.9, -0.08], [0.12, 0.47, 0.06], [0.14, 0.05, 0.16]]),
      };
    case 'hang':
      return {
        head: [0, 1.68, 0],
        torso: [[0, 0.96, 0], [0, 1.38, 0]],
        arms: both([[0.2, 1.4, 0], [0.36, 1.7, 0.03], [0.45, 2.05, 0]]),
        legs,
      };
    default: {
      const down: Vec[] = [[0.2, 1.4, 0], [0.29, 1.14, -0.02], [0.25, 0.9, 0.08]];
      return {
        head: [0, 1.68, 0],
        torso: [[0, 0.96, 0], [0, 1.38, 0]],
        // In front of a band they're on the mic, holding it.
        arms: guide.band
          ? [ON_MIC, both(down)[1]]
          : kinds.has('stand')
          ? [[[0.2, 1.4, 0], [0.3, 1.2, 0.16], [0.07, 1.48, 0.4]], both(down)[1]]
          : kinds.has('table')
            ? both([[0.2, 1.4, 0], [0.31, 1.14, 0.06], [0.24, 0.92, 0.25]])
            : both(down),
        legs,
      };
    }
  }
}

/** Seconds since it opened, a few times a second, while there's somebody to show moving. */
function useMoving(on: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const from = Date.now();
    const timer = setInterval(() => setT((Date.now() - from) / 1000), 70);
    return () => clearInterval(timer);
  }, [on]);
  return t;
}

/** Where the set's looked at from at first. In the white room it's more from the side, so where they walk is all there. */
const FROM = { yaw: 0.75, pitch: 0.5 } as const;
const WHITE_FROM = { yaw: 1.12, pitch: 0.36 } as const;

/** The floor of the white room: a curve where the wall turns into it, and the money that's on it from the start. */
const SWEEP: [number, number][] = [[2.6, 0], [0.62, 0], [0.36, 0.05], [0.16, 0.17], [0.04, 0.36], [0, 0.62]];
const LYING = money(0, []).filter((b) => b.at === undefined);

export function SetGuide3D({ guide, height = 240, compact, how, onHow }: Props) {
  const { bit, walk } = guide;
  const white = guide.room === 'white';
  // In the white room everything's the other way around: dark on white.
  const ink = white ? color.stage : color.chalk;
  const paper = white ? color.chalk : color.curtain;
  const soft = white ? color.ash : color.smoke;
  const moving = useMoving((!!bit || !!walk) && !compact);
  const [width, setWidth] = useState(0);
  const first: { yaw: number; pitch: number } = guide.room === 'white' ? WHITE_FROM : FROM;
  const [yaw, setYaw] = useState(first.yaw);
  const [pitch, setPitch] = useState(first.pitch);
  const [zoom, setZoom] = useState(1);
  const [looking, setLooking] = useState<Filming>('stand');
  const mode = how ?? looking;
  const setMode = (m: Filming) => (onHow ? onHow(m) : setLooking(m));
  // Only to look at, there's nothing to say about a stand they'd have to own.
  const modes = onHow ? MODES : MODES.filter((m) => m.how !== 'follows');
  /** The set from outside, or what the phone itself sees from where the guide puts it. */
  const [view, setView] = useState<'set' | 'phone'>('set');
  const drag = useRef({ x: 0, y: 0, ...first, zoom: 1, pinch: 0 });
  const box = useRef<ComponentRef<typeof View>>(null);
  const clampZoom = (z: number) => Math.min(2.6, Math.max(0.55, z));
  const phoneView = view === 'phone';
  // On the web a scroll wheel or trackpad pinch over the guide zooms it.
  useEffect(() => {
    if (Platform.OS !== 'web' || compact) return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => clampZoom(z * Math.exp(-e.deltaY / 400)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [compact]);
  const cam: Vec = [guide.camera.x, guide.camera.height, guide.camera.z];
  const target: Vec = [0, 0.75, guide.camera.z * 0.48];
  const dist = Math.max(5.4, guide.camera.z * 1.8) / zoom;
  const orbit: Vec = [target[0] + Math.sin(yaw) * Math.cos(pitch) * dist, target[1] + Math.sin(pitch) * dist, target[2] + Math.cos(yaw) * Math.cos(pitch) * dist];
  // The phone's view: from the phone, aimed at the middle of what's in shot, through its lens.
  const aim: Vec = [0, (guide.frame[0] + guide.frame[1]) / 2, 0];
  const eye: Vec = phoneView ? cam : orbit;
  const f = norm(sub(phoneView ? aim : target, eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const focal = phoneView ? (height / frameHeight(1, guide.lensMm, guide.upright)) * zoom : (width || 320) * 1.15;
  const cx = (width || 320) / 2;
  const cy = phoneView ? height / 2 : height / 2 + 6;
  const P = (p: Vec): [number, number] => {
    const d = sub(p, eye);
    const z = Math.max(0.1, dot(d, f));
    return [cx + (focal * dot(d, r)) / z, cy - (focal * dot(d, u)) / z];
  };
  const pts = (list: Vec[]) => list.map((p) => P(p).join(',')).join(' ');
  /** A size in meters at a point, in pixels. */
  const px = (m: number, at: Vec) => (focal * m) / Math.max(0.1, dot(sub(at, eye), f));
  const line = (a: Vec, b: Vec, stroke: string, w: number, key: string | number, dash?: string) => {
    const [x1, y1] = P(a);
    const [x2, y2] = P(b);
    return <Line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeDasharray={dash} />;
  };

  // Floor grid, half-meter squares, from behind the wall to past the camera.
  const back = -guide.backroomM;
  const front = phoneView ? Math.max(0.5, guide.camera.z - 0.3) : guide.camera.z + 1;
  const grid: [Vec, Vec][] = [];
  for (let x = -2.5; x <= 2.51; x += 0.5) grid.push([[x, 0, back], [x, 0, front]]);
  for (let z = back; z <= front + 0.01; z += 0.5) grid.push([[-2.5, 0, z], [2.5, 0, z]]);

  const wall: Vec[] = [[-2.5, 0, back], [2.5, 0, back], [2.5, 2.6, back], [-2.5, 2.6, back]];
  const [lo, hi] = guide.frame;
  // Held upright the frame is narrow: as wide as the lens really sees at your mark.
  const halfW = guide.upright ? (frameWidth(guide.camera.z, guide.lensMm, true) / 2) * 0.92 : ((hi - lo) * 16) / 9 / 2 / 1.6;
  // On a stand that follows them, the phone's on them wherever they are.
  const at = walk && walkAt(walk, guide.camera, moving);
  const turn = at ? Math.atan2(at.x - cam[0], cam[2] - at.z) - Math.atan2(-cam[0], cam[2]) : 0;
  const turned = ([x, y, z]: Vec): Vec => {
    const [dx, dz] = [x - cam[0], z - cam[2]];
    return [cam[0] + dx * Math.cos(turn) - dz * Math.sin(turn), y, cam[2] + dz * Math.cos(turn) + dx * Math.sin(turn)];
  };
  const frame: Vec[] = ([[-halfW, lo, 0], [halfW, lo, 0], [halfW, hi, 0], [-halfW, hi, 0]] as Vec[]).map(turned);
  const lightPos: Vec =
    guide.light === 'left' ? [-1.8, 2.1, 1.2] : guide.light === 'right' ? [1.8, 2.1, 1.2] : guide.light === 'overhead' ? [0, 2.6, 0.4] : [cam[0] * 0.6, 2.0, cam[2] + 0.5];

  const you = bit ? bitFigure(bit, moving) : at ? walked(figureFor(guide), at) : figureFor(guide);
  // Where they start, and whether they go somewhere from there. Side to side or around the phone, it's their mark.
  const route = bit ?? (walk && !walk.around && walk.from[0] === walk.to[0] ? walk : undefined);
  const goes = !!route && (route.from[0] !== route.to[0] || route.from[1] !== route.to[1]);
  const start: Vec = route ? [route.from[0], 0, route.from[1]] : [0, 0, 0];
  /** The way they walk when it isn't straight at the phone, on the floor. */
  const wander: Vec[] = walk && !route ? Array.from({ length: 13 }, (_, i): Vec => {
    const u = i / 12;
    const x = walk.from[0] + (walk.to[0] - walk.from[0]) * u;
    if (!walk.around) return [x, 0.01, 0];
    const away = Math.hypot(cam[0], cam[2]);
    return [cam[0] + Math.sin(x) * away, 0.01, cam[2] - Math.cos(x) * away];
  }) : [];
  /** What's in their hand goes where they go. */
  const held = (v: Vec): Vec => (at ? [v[0] + at.x, v[1], v[2] + at.z] : v);
  const [mic0, mic1] = MIC.map(held);
  /** The stand's head, turning. */
  const swing: Vec[] = walk ? Array.from({ length: 9 }, (_, i): Vec => {
    const a = turn + ((i - 4) / 4) * 0.95;
    return [cam[0] + Math.sin(a) * 0.36, cam[1] - 0.32, cam[2] - Math.cos(a) * 0.36];
  }) : [];
  // The mic goes where your mouth is: lower and closer in when you're seated.
  const mouth: Vec = guide.pose === 'sit' ? [0, 1.2, 0.1] : [0, 1.6, 0.28];
  const [hx, hy] = P(you.head);
  const headR = Math.max(4, px(0.11, you.head));
  /** A limb of the figure, as thick as it is from here. */
  const limb = (joints: Vec[], m: number, key: string, fill: string = ink) => (
    <Polyline key={key} points={pts(joints)} fill="none" stroke={fill} strokeWidth={Math.max(2, px(m, joints[0]))} strokeLinecap="round" strokeLinejoin="round" />
  );
  const [cxp, cyp] = P(cam);
  const [cfx, cfy] = P([cam[0], 0, cam[2]]);
  const [mx, my] = P(start);
  const [m0x, m0y] = P([0, 0, 0]);
  const [dx, dy] = P([cam[0] / 2, 0, cam[2] / 2]);
  const [lx, ly] = P(lightPos);
  const camW = Math.max(6, px(0.16, cam));
  const [phoneW, phoneH] = guide.upright ? [camW * 0.6, camW] : [camW, camW * 0.6];

  // Someone filming: they stand just behind the phone, and the move is drawn on the floor.
  const toYou = norm([-cam[0], 0, -cam[2]]);
  const side: Vec = [-toYou[2], 0, toYou[0]];
  const op: Vec = [cam[0] - toYou[0] * 0.32, 0, cam[2] - toYou[2] * 0.32];
  // A low phone means they crouch for it, no lower than a person can.
  const opHead: Vec = [op[0], Math.min(1.68, Math.max(1.02, cam[1] + 0.3)), op[2]];
  const opHeadR = Math.max(4, px(0.11, opHead));
  const opAt = (right: number, y: number, ahead: number): Vec => [op[0] + side[0] * right + toYou[0] * ahead, y, op[2] + side[2] * right + toYou[2] * ahead];
  const hip = opHead[1] - 0.76;
  const knee = Math.sqrt(Math.max(0, 0.46 ** 2 - (hip / 2) ** 2));
  const shoulder = opHead[1] - 0.28;
  const theirs = [-1, 1].flatMap((s) => [
    limb([opAt(0.09 * s, hip, 0), opAt(0.15 * s, hip / 2, knee), opAt(0.15 * s, 0.05, 0)], 0.11, `opLeg${s}`, color.ash),
    limb([opAt(0.19 * s, shoulder, 0.02), opAt(0.23 * s, Math.max(shoulder - 0.24, 0.3), 0.14), cam], 0.075, `opArm${s}`, color.ash),
  ]);
  const step = Math.min(0.8, Math.hypot(cam[0], cam[2]) * 0.35);
  const C: Vec = [cam[0], 0.01, cam[2]];
  let path: Vec[] = [];
  let twoWay = false;
  if (guide.move === 'push') path = [C, [C[0] + toYou[0] * step, 0.01, C[2] + toYou[2] * step]];
  else if (guide.move === 'pull') path = [C, [C[0] - toYou[0] * step, 0.01, C[2] - toYou[2] * step]];
  else if (guide.move === 'sway') {
    path = [[C[0] - side[0] * 0.3, 0.01, C[2] - side[2] * 0.3], [C[0] + side[0] * 0.3, 0.01, C[2] + side[2] * 0.3]];
    twoWay = true;
  } else if (guide.move === 'arc') {
    const radiusM = Math.hypot(cam[0], cam[2]);
    const from = Math.atan2(cam[0], cam[2]);
    // Swing away from where you're looking from, so the whole arc stays in view.
    const span = Math.sin(yaw) > 0 ? -0.75 : 0.75;
    for (let i = 0; i <= 12; i++) {
      const a = from + (span * i) / 12;
      path.push([Math.sin(a) * radiusM, 0.01, Math.cos(a) * radiusM]);
    }
  }
  const screenPath = path.map(P);
  const head = (tip: [number, number], tail: [number, number], key: string) => {
    const a = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
    const s = 8;
    return (
      <G key={key}>
        <Line x1={tip[0]} y1={tip[1]} x2={tip[0] - s * Math.cos(a - 0.5)} y2={tip[1] - s * Math.sin(a - 0.5)} stroke={color.chalk} strokeWidth={2} strokeLinecap="round" />
        <Line x1={tip[0]} y1={tip[1]} x2={tip[0] - s * Math.cos(a + 0.5)} y2={tip[1] - s * Math.sin(a + 0.5)} stroke={color.chalk} strokeWidth={2} strokeLinecap="round" />
      </G>
    );
  };
  const end = screenPath[screenPath.length - 1];
  const film = mode === 'friend' && !bit;
  const [ohx, ohy] = P(opHead);
  /** A label with a dark halo, so it reads over lines and figures from any angle. */
  const label = (text: string, x0: number, y0: number, fill: string, opts: { bold?: boolean; size?: number; anchor?: 'start' | 'middle' | 'end' } = {}) => {
    // Kept inside the box: a rough width from the character count is enough at this size.
    const size = opts.size ?? 11;
    const w = text.length * size * 0.56;
    const left = opts.anchor === 'middle' ? x0 - w / 2 : opts.anchor === 'end' ? x0 - w : x0;
    const shift = Math.min(0, (width || 320) - 8 - (left + w)) + Math.max(0, 8 - left);
    const x = x0 + shift;
    const y = Math.min(height - 8, Math.max(size + 4, y0));
    const common = { fontFamily: FONT, x, y, fontSize: size, fontWeight: opts.bold ? '600' : '400', textAnchor: opts.anchor ?? 'start' } as const;
    return (
      <G key={`${text}-l`}>
        <SvgText {...common} fill={paper} stroke={paper} strokeWidth={4} strokeLinejoin="round">
          {text}
        </SvgText>
        <SvgText {...common} fill={fill === color.chalk ? ink : fill === color.smoke ? soft : fill}>
          {text}
        </SvgText>
      </G>
    );
  };

  /** What you hold, sit on or lean on. */
  const drawProp = (pr: NonNullable<SetGuide['props']>[number]) => {
    if (pr.kind === 'bar') {
      return (
        <G key="bar">
          {line([-0.7, 0, 0], [-0.7, 2.05, 0], PROP, 2, 'b1')}
          {line([0.7, 0, 0], [0.7, 2.05, 0], PROP, 2, 'b2')}
          {line([-0.7, 2.05, 0], [0.7, 2.05, 0], PROP, 4, 'b3')}
        </G>
      );
    }
    if (pr.kind === 'stand') {
      const top: Vec = [0.05, mouth[1] - 0.05, mouth[2] + 0.17];
      const [b1x, b1y] = P(top);
      return (
        <G key="stand">
          {line([0.05, 0, top[2]], top, PROP, 3, 's1')}
          <Circle cx={b1x} cy={b1y} r={5} fill={PROP} />
        </G>
      );
    }
    if (pr.kind === 'mic') {
      const [mx2, my2] = P(mouth);
      return (
        <G key="mic">
          {line([0, 2.6, mouth[2]], [0, mouth[1] + 0.04, mouth[2]], PROP, 1.5, 'm1')}
          <Circle cx={mx2} cy={my2} r={Math.max(3, px(0.05, mouth))} fill={PROP} />
        </G>
      );
    }
    if (pr.kind === 'seat' || pr.kind === 'table' || pr.kind === 'steps') {
      const h = pr.kind === 'table' ? 0.9 : pr.kind === 'steps' ? 0.25 : 0.45;
      const z0 = pr.kind === 'table' ? 0.38 : -0.25;
      const top: Vec[] = [[-0.3, h, z0 - 0.25], [0.3, h, z0 - 0.25], [0.3, h, z0 + 0.25], [-0.3, h, z0 + 0.25]];
      return (
        <G key={pr.kind}>
          {top.map((c, i) => line([c[0], 0, c[2]], c, PROP, 1, `${pr.kind}${i}`))}
          <Polygon points={pts(top)} fill="rgba(255,210,122,0.25)" stroke={PROP} strokeWidth={2} />
        </G>
      );
    }
    if (pr.kind === 'wall') {
      return (
        <G key="wall">
          {line([-0.6, 0, -0.32], [-0.6, 1.0, -0.32], PROP, 2, 'w1')}
          {line([0.6, 0, -0.32], [0.6, 1.0, -0.32], PROP, 2, 'w2')}
          {line([-0.6, 1.0, -0.32], [0.6, 1.0, -0.32], PROP, 4, 'w3')}
        </G>
      );
    }
    return null;
  };
  // Whoever plays behind you, furthest first, so the near ones cover the far ones.
  const band = (guide.band ?? [])
    .map((id) => ({ id, ...bandFigure(id, guide) }))
    .sort((a, b) => a.head[2] - b.head[2]);
  const drawPlayer = ({ id, head: top, body, gear, discs }: (typeof band)[number]) => {
    const [x, y] = P(top);
    return (
      <G key={`band-${id}`} opacity={0.9}>
        {body.map((s, i) => limb(s.points, s.wide, `b${i}`, color.ash))}
        <Circle cx={x} cy={y} r={Math.max(3, px(0.11, top))} fill={color.ash} />
        {discs.map((d, i) => {
          const [dx, dy] = P(d.at);
          return <Circle key={`d${i}`} cx={dx} cy={dy} r={Math.max(2, px(d.r, d.at))} fill={color.flat} stroke={color.smoke} strokeWidth={1.4} />;
        })}
        {gear.map((s, i) => (
          <Polyline key={`g${i}`} points={pts(s.points)} fill="none" stroke={color.smoke} strokeWidth={Math.max(1.2, px(s.wide, s.points[0]))} strokeLinecap="round" />
        ))}
      </G>
    );
  };
  /** Drawn over you when it's between you and whoever is looking, so a mic stand is in front of you and a seat is under you. */
  const middle: Record<string, Vec> = { stand: [0.05, 1.2, mouth[2] + 0.17], mic: mouth, table: [0, 0.9, 0.38], seat: [0, 0.45, -0.25], steps: [0, 0.25, -0.25], wall: [0, 1, -0.32] };
  const far = (at: Vec) => Math.hypot(at[0] - eye[0], at[2] - eye[2]);
  const inFront = (kind: string) => !!middle[kind] && far(middle[kind]) < far([0, 0, 0]);
  const props = guide.props ?? [];

  return (
    <View style={styles.outer}>
      {!compact && !bit ? (
        <View style={styles.modes} accessibilityRole="radiogroup" accessibilityLabel="How the phone is held">
          {modes.map(({ how: m, title }) => (
            <Press key={m} onPress={() => setMode(m)} style={[styles.mode, mode === m && styles.modeOn]} accessibilityRole="radio" accessibilityState={{ selected: mode === m }} accessibilityLabel={title}>
              <T v="micro" c={mode === m ? 'stage' : 'smoke'}>
                {title}
              </T>
            </Press>
          ))}
        </View>
      ) : null}
      <View
        ref={box}
        style={[styles.wrap, { height, backgroundColor: paper }]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !compact}
        onMoveShouldSetResponder={() => !compact}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          drag.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, yaw, pitch, zoom, pinch: 0 };
        }}
        onResponderMove={(e) => {
          const touches = e.nativeEvent.touches ?? [];
          // Two fingers pinch to zoom; one finger turns the set and tilts it.
          if (touches.length >= 2) {
            const span = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
            if (!drag.current.pinch) drag.current = { ...drag.current, pinch: span, zoom };
            else setZoom(clampZoom((drag.current.zoom * span) / drag.current.pinch));
            return;
          }
          if (phoneView || drag.current.pinch) return;
          setYaw(drag.current.yaw + (e.nativeEvent.pageX - drag.current.x) / 120);
          setPitch(Math.min(1.35, Math.max(0.08, drag.current.pitch + (e.nativeEvent.pageY - drag.current.y) / 160)));
        }}
        accessibilityLabel={`Set guide, ${shotTitle(guide)}. Stand on your mark with ${feet(guide.backroomM)} feet behind you. Phone ${feet(guide.camera.z)} feet away at ${phoneHigh(guide)}, ${guide.zoom === 1 ? 'main lens' : `${guide.zoom} times zoom`}. ${walk ? walk.say : `Someone filming: ${MOVE_NAME[guide.move].toLowerCase()}.`}`}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {white ? (
              <G>
                {/* No corner: the wall comes down and turns into the floor. */}
                {SWEEP.slice(1).map(([y, z], i) => {
                  const [y0, z0] = SWEEP[i];
                  return <Polygon key={`w${i}`} points={pts([[-2.5, y0, back + z0], [2.5, y0, back + z0], [2.5, y, back + z], [-2.5, y, back + z]])} fill={ink} fillOpacity={0.035 + i * 0.012} />;
                })}
                <Polygon points={pts([[-2.5, 0, back + 0.62], [2.5, 0, back + 0.62], [2.5, 0, front], [-2.5, 0, front]])} fill={ink} fillOpacity={0.09} />
                {LYING.map((b, i) => {
                  const [c, s] = [Math.cos(b.turn), Math.sin(b.turn)];
                  const bill = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([l, a]): Vec => [b.x + c * l * 0.089 - s * a * 0.038, 0.003, b.z + s * l * 0.089 + c * a * 0.038]);
                  return bill.every((v) => dot(sub(v, eye), f) > 0.15) ? <Polygon key={`m${i}`} points={pts(bill)} fill={color.success} fillOpacity={0.6} stroke={ink} strokeOpacity={0.5} strokeWidth={0.6} /> : null;
                })}
              </G>
            ) : (
              <>
                {grid.map(([a, b], i) => line(a, b, color.hairline, 1, `g${i}`))}
                <Polygon points={pts(wall)} fill="rgba(255,255,255,0.05)" stroke={color.hairlineStrong} strokeWidth={1} />
              </>
            )}
            {/* Distance on the floor */}
            {phoneView ? null : <Line x1={walk ? m0x : mx} y1={walk ? m0y : my} x2={cfx} y2={cfy} stroke={color.smoke} strokeDasharray="4 4" strokeWidth={1.5} />}
            {/* What the phone sees */}
            {!phoneView && frame.map((corner, i) => {
              const [x, y] = P(corner);
              return <Line key={`f${i}`} x1={cxp} y1={cyp} x2={x} y2={y} stroke={color.accent} strokeOpacity={0.55} strokeWidth={1} />;
            })}
            <Polygon points={pts(frame)} fill={phoneView ? 'none' : color.accentSoft} stroke={color.accent} strokeWidth={1.2} strokeDasharray={phoneView ? '6 4' : undefined} />
            {/* Your mark */}
            <G>
              <Line x1={mx - 10} y1={my - 5} x2={mx + 10} y2={my + 5} stroke={color.accent} strokeWidth={3} />
              <Line x1={mx - 10} y1={my + 5} x2={mx + 10} y2={my - 5} stroke={color.accent} strokeWidth={3} />
            </G>
            {goes && !phoneView ? (
              <G>
                {line(start, [route!.to[0], 0, route!.to[1]], color.accent, 2.5, 'goes', '6 5')}
                <Circle cx={P([route!.to[0], 0, route!.to[1]])[0]} cy={P([route!.to[0], 0, route!.to[1]])[1]} r={5} fill={color.accent} />
              </G>
            ) : null}
            {wander.length && !phoneView && walk!.back ? <Polyline points={pts(wander)} fill="none" stroke={color.accent} strokeWidth={2.5} strokeDasharray="6 5" strokeLinecap="round" /> : null}
            {band.map(drawPlayer)}
            {props.filter((pr) => !inFront(pr.kind)).map(drawProp)}
            {/* You */}
            {you.legs.map((l, i) => limb(l, 0.11, `leg${i}`))}
            {limb(you.torso, 0.27, 'torso')}
            {limb([you.torso[1], you.head], 0.09, 'neck')}
            {limb([you.arms[0][0], you.arms[1][0]], 0.1, 'shoulders')}
            {you.arms.map((l, i) => limb(l, 0.075, `arm${i}`))}
            <Circle cx={hx} cy={hy} r={headR} fill={ink} />
            {guide.band ? (
              <G>
                <Polyline points={pts(CABLE.map(held))} fill="none" stroke={PROP} strokeOpacity={0.7} strokeWidth={1.2} strokeLinejoin="round" />
                <Line x1={P(mic0)[0]} y1={P(mic0)[1]} x2={P(mic1)[0]} y2={P(mic1)[1]} stroke={PROP} strokeWidth={Math.max(2, px(0.045, mic0))} strokeLinecap="round" />
                <Circle cx={P(mic1)[0]} cy={P(mic1)[1]} r={Math.max(2.5, px(0.042, mic1))} fill={PROP} />
              </G>
            ) : null}
            {props.filter((pr) => inFront(pr.kind)).map(drawProp)}
            {/* The phone: on a stand, or in someone's hands with the move they make. Not drawn from its own view. */}
            {phoneView ? null : film ? (
              <G>
                {screenPath.length > 1 ? (
                  <>
                    <Polyline points={screenPath.map((p) => p.join(',')).join(' ')} fill="none" stroke={color.chalk} strokeWidth={2} strokeDasharray="5 4" />
                    {head(end, screenPath[screenPath.length - 2], 'h1')}
                    {twoWay ? head(screenPath[0], screenPath[1], 'h2') : null}
                  </>
                ) : null}
                {theirs}
                {limb([opAt(0, hip + 0.06, 0), opAt(0, shoulder - 0.02, 0.02)], 0.27, 'opBody', color.ash)}
                {limb([opAt(0, shoulder, 0.02), opHead], 0.09, 'opNeck', color.ash)}
                {limb([opAt(-0.19, shoulder, 0.02), opAt(0.19, shoulder, 0.02)], 0.1, 'opShoulders', color.ash)}
                <Circle cx={ohx} cy={ohy} r={opHeadR} fill={color.ash} />
              </G>
            ) : (
              <G>
                <Line x1={cfx} y1={cfy} x2={cxp} y2={cyp} stroke={color.smoke} strokeWidth={2} />
                {/* It turns: both ways, right under the phone. */}
                {swing.length ? (
                  <>
                    <Polyline points={pts(swing)} fill="none" stroke={color.chalk} strokeWidth={2} strokeLinecap="round" />
                    {head(P(swing[0]), P(swing[1]), 's1')}
                    {head(P(swing[8]), P(swing[7]), 's2')}
                  </>
                ) : null}
              </G>
            )}
            {phoneView ? null : (
              <>
                <Polygon
                  points={`${cxp - phoneW},${cyp - phoneH} ${cxp + phoneW},${cyp - phoneH} ${cxp + phoneW},${cyp + phoneH} ${cxp - phoneW},${cyp + phoneH}`}
                  fill={white ? color.chalk : color.flat}
                  stroke={ink}
                  strokeWidth={1.5}
                />
                <Circle cx={cxp} cy={cyp} r={camW * 0.35} fill={color.accent} />
              </>
            )}
            {/* Light */}
            <Circle cx={lx} cy={ly} r={7} fill={PROP} opacity={0.9} />
            <Circle cx={lx} cy={ly} r={13} fill={PROP} opacity={0.18} />
            {compact
              ? null
              : band.map(({ id, head: top }) => {
                  const [x, y] = P(top);
                  return label(player(id).name, x, y - Math.max(3, px(0.11, top)) - 6, color.smoke, { size: 10, anchor: 'middle' });
                })}
            {!compact && phoneView ? label('What your phone sees from its spot', 12, 20, color.chalk, { bold: true }) : null}
            {!compact && !phoneView ? (
              <>
                {/* The same words the director says on set: feet, and heights off your own body. */}
                {label(`${feet(guide.camera.z)} ft`, dx, dy + 16, color.smoke, { anchor: 'middle' })}
                {lx > (width || 320) / 2 ? label('Light', lx - 16, ly + 4, color.smoke, { size: 10, anchor: 'end' }) : label('Light', lx + 16, ly + 4, color.smoke, { size: 10 })}
                {label(goes ? 'Start here' : guide.pose === 'sit' ? 'Seat here' : 'Stand here', mx + 14, my + 4, white ? color.accent : color.accentText, { bold: true })}
                {/* On a stand: how high the phone goes. Filming: what the person holding it does. */}
                {film
                  ? label(MOVE_NAME[guide.move], ohx, ohy - opHeadR - 8, color.chalk, { bold: true, anchor: 'middle' })
                  : // Seated, your feet come toward the phone: the label keeps to its own side.
                    label(`Phone · ${phoneHigh(guide)} · ${guide.zoom}x`, guide.pose === 'sit' ? cxp + camW : cxp, cyp - camW * 0.6 - 8, color.chalk, { bold: true, anchor: guide.pose === 'sit' ? 'end' : 'middle' })}
              </>
            ) : null}
          </Svg>
        ) : null}
        {!compact ? (
          <>
          <View style={styles.hint} pointerEvents="none">
            <T v="micro" c={white ? 'ash' : 'smoke'}>
              {phoneView ? 'Pinch to zoom' : 'Drag to turn · pinch to zoom'}
            </T>
          </View>
          </>
        ) : null}
      </View>
      {!compact ? (
          <View style={styles.toolRow}>
            {[
              { key: 'out', Icon: Minus, label: 'Zoom out', on: () => setZoom((z) => clampZoom(z / 1.25)) },
              { key: 'in', Icon: Plus, label: 'Zoom in', on: () => setZoom((z) => clampZoom(z * 1.25)) },
              {
                key: 'reset',
                Icon: RotateCcw,
                label: 'Back to the start',
                on: () => {
                  setYaw(first.yaw);
                  setPitch(first.pitch);
                  setZoom(1);
                  setView('set');
                },
              },
            ].map(({ key, Icon, label: name, on }) => (
              <Press key={key} onPress={on} style={styles.tool} hitSlop={6} accessibilityLabel={name}>
                <Icon size={16} color={color.chalk} />
              </Press>
            ))}
            <Press
              onPress={() => {
                setView(phoneView ? 'set' : 'phone');
                setZoom(1);
              }}
              style={[styles.tool, styles.toolWide, phoneView && styles.modeOn]}
              accessibilityRole="switch"
              accessibilityState={{ checked: phoneView }}
              accessibilityLabel="See it from the phone">
              <Smartphone size={14} color={phoneView ? color.stage : color.chalk} />
              <T v="micro" c={phoneView ? 'stage' : 'chalk'}>
                {"Phone's view"}
              </T>
            </Press>
          </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
    gap: space.s,
  },
  wrap: {
    width: '100%',
    borderRadius: radius.l,
    overflow: 'hidden',
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  modes: {
    flexDirection: 'row',
    gap: space.xs,
  },
  mode: {
    paddingHorizontal: space.m,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  modeOn: {
    backgroundColor: color.chalk,
    borderColor: color.chalk,
  },
  toolRow: {
    flexDirection: 'row',
    gap: space.xs,
    justifyContent: 'flex-end',
  },
  tool: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: space.s,
    borderRadius: radius.pill,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolWide: {
    flexDirection: 'row',
    gap: 4,
  },
  hint: {
    position: 'absolute',
    bottom: space.s,
    right: space.m,
  },
});

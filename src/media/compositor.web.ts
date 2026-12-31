import { cameraLook, LUT_SIZE, lutTable } from '@/engine/cameraLooks';
import { NEUTRAL_GRADE, type Grade } from '@/engine/fx';
import { gameMap, type GameMap, type GameScreen } from '@/engine/game';
import { lightHit } from '@/engine/spotlight';
import type { CameraLookId, FxCue, FxEffectId, LyricLine, TakeAngle } from '@/engine/types';

import { nextSource, segmentAt, type CompSegment, type Composition, type Credit, type Sign } from './composition';
import { Bills, type Through } from './bills.web';
import { unpack } from './cutNet';
import type { Cuts } from './cutouts';
import { drawDone, drawHud, drawOpening, gameCard, hudShare, hudUp } from './gameHud';
import { keepUp } from './keepUp';
import { doneWith, playerFor } from './offstage.web';

// Draws the video: the right footage for the moment, the camera look's own LUT, and every effect on the beat.
// One WebGL pass per frame, so the preview and the export are the same pixels.

/** The LUT's slices are laid out in a square this many wide: every graphics chip can read that. */
const LUT_GRID = 6;

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uOverlay;
uniform vec2 uCover;
uniform vec2 uPan;
uniform float uHasSrc;
uniform float uOverlayOn;
uniform float uTime;
uniform float uZoom;
uniform vec2 uShake;
uniform float uRgb;
uniform float uGlitch;
uniform float uVhs;
uniform float uFlash;
uniform float uTemp;
uniform float uTint;
uniform float uContrast;
uniform float uSat;
uniform float uCrush;
uniform float uGrain;
uniform float uVignette;
uniform float uLetterbox;
uniform sampler2D uLut;
uniform float uLutOn;
uniform float uHalation;
uniform vec2 uSize;
uniform sampler2D uHud;
uniform float uHudOn;
uniform float uHudTall;
uniform sampler2D uThem;
uniform float uLight;
uniform vec3 uWash;
uniform float uHit;
uniform sampler2D uSign;
uniform vec4 uSignOn;
uniform float uWhite;
uniform sampler2D uFar;
uniform sampler2D uNear;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// One slice of the look's table: red across, green down, blue picks the slice.
vec3 slice(vec3 c, float b) {
  vec2 cell = vec2(mod(b, ${LUT_GRID}.0), floor(b / ${LUT_GRID}.0));
  return texture2D(uLut, (cell * ${LUT_SIZE}.0 + 0.5 + c.rg * ${LUT_SIZE - 1}.0) / ${LUT_GRID * LUT_SIZE}.0).rgb;
}

vec3 look(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  float b = c.b * ${LUT_SIZE - 1}.0;
  float lo = min(floor(b), ${LUT_SIZE - 2}.0);
  return mix(slice(c, lo), slice(c, lo + 1.0), b - lo);
}

// Film grain is made of clumps, not pixels, and shows most in the middle grays.
float clump(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Where in the footage this spot of the screen is.
vec2 from(vec2 uv) {
  vec2 c = (uv - 0.5) / uZoom + uShake;
  return clamp(c * uCover + 0.5 + uPan, 0.001, 0.999);
}

vec3 src(vec2 uv) {
  return texture2D(uSrc, from(uv)).rgb;
}

// How much of this spot is them, and not the room.
float them(vec2 uv) {
  return texture2D(uThem, from(uv)).r;
}

// The part of a color that's bright enough to go through the film and bounce back.
vec3 hot(vec3 c) {
  return c * smoothstep(0.8, 1.0, max(c.r, max(c.g, c.b)));
}

// Halation: a soft warm ring on the dark side of lamps, signs and headlights. What the light spreads over
// counts only past what's there already, so a white wall stays white.
vec3 halo(vec2 uv, float seed) {
  vec3 sum = vec3(0.0);
  float spin = hash(uv * 311.0 + seed) * 6.2832;
  for (int i = 0; i < 14; i++) {
    float n = float(i);
    float r = sqrt((n + 0.5) / 14.0) * 0.024;
    float a = n * 2.39996 + spin;
    sum += hot(src(uv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * r));
  }
  return max(vec3(0.0), sum / 14.0 - hot(src(uv)));
}

// How much of what's around this spot is them, and which way they are from here.
float cover;
vec2 inward;
void feel(vec2 uv) {
  vec2 lean = vec2(0.0);
  cover = 0.0;
  for (int i = 0; i < 12; i++) {
    float n = float(i);
    float a = n * 2.39996;
    vec2 off = vec2(cos(a), sin(a)) * sqrt((n + 0.5) / 12.0);
    float t = them(uv + off * vec2(uSize.y / uSize.x, 1.0) * 0.022);
    cover += t / 12.0;
    lean += off * t;
  }
  inward = lean / max(0.001, length(lean));
}

// The lights go down on the room and stay up on them. There's a light behind them, up high, with haze in it, and it
// hits on the beat. It catches the top of them the way it would, and there's a little of its color in every shadow.
vec3 lit(vec3 col, vec2 uv, float m) {
  float wide = uSize.y / uSize.x;
  float spin = hash(uv * 173.0) * 6.2832;
  float up = 0.42 + 0.58 * uHit;

  // The room, soft and far away. Only the room goes in: a hand next to the wall doesn't smear over it.
  vec3 far = vec3(0.0);
  float near = 0.0;
  for (int i = 0; i < 9; i++) {
    float n = float(i);
    float a = n * 2.39996 + spin;
    vec2 off = vec2(cos(a) * wide, sin(a)) * sqrt((n + 0.5) / 9.0) * 0.04;
    float room = 1.0 - smoothstep(0.1, 0.5, them(uv + off));
    far += src(uv + off) * (room + 0.02);
    near += room + 0.02;
  }
  far /= near;
  if (uLutOn > 0.5) far = look(far);
  float l = dot(far, vec3(0.299, 0.587, 0.114));

  vec2 p = vec2((vUv.x - 0.5) / wide, vUv.y);
  vec2 drift = p * vec2(5.0, 3.6) + vec2(uTime * 0.12, -uTime * 0.07);
  float haze = clump(drift) * 0.55 + clump(drift * 2.1 + 4.0) * 0.3 + clump(drift * 4.3 + 9.0) * 0.15;
  // Where the light is, and what it does to the air around it.
  float d = length((p - vec2(0.0, 0.74)) * vec2(1.35, 1.0));
  float glow = exp(-d * d * 9.0);
  // Beams come down from over the frame.
  vec2 o = p - vec2(0.0, 1.32);
  float angle = atan(o.x, -o.y);
  float beams = pow(0.5 + 0.5 * cos(angle * 19.0 + sin(uTime * 0.31) * 1.4), 5.0) * exp(-max(0.0, -o.y - 0.3) * 1.9) * smoothstep(0.62, 0.2, abs(angle));
  float air = (0.35 + 0.9 * haze) * (0.75 * glow + 0.5 * beams);
  vec3 hotter = mix(uWash, vec3(1.0), 0.22 * glow);
  vec3 room = far * 0.035 + uWash * (0.025 + l * (0.05 + 0.4 * glow)) + hotter * air * up;

  // The wall says the song's name, in rows that go past each other, the way a screen on a stage does. It's lit by the
  // same light, and darker right behind them, where they stand in front of it.
  if (uSignOn.x > 0.0) {
    float y = (1.0 - vUv.y) * uSignOn.y;
    float row = floor(y);
    float odd = mod(row, 2.0);
    float x = (vUv.x + (odd > 0.5 ? -uSignOn.w : uSignOn.w)) / uSignOn.z + row * 0.37;
    float s = texture2D(uSign, vec2(fract(x), 1.0 - (fract(y) + odd) * 0.5)).a * uSignOn.x;
    vec3 ink = mix(vec3(1.0), uWash, odd > 0.5 ? 0.7 : 0.3) * (0.42 + 0.75 * glow) * (0.62 + 0.38 * uHit);
    room = room * (1.0 - 0.5 * uSignOn.x) * (1.0 - s) + ink * (1.0 - 0.75 * smoothstep(0.0, 0.5, cover)) * s;
  }

  // They're lit from the front, and it falls off down their body.
  vec3 they = clamp((col - 0.5) * 1.12 + 0.52, 0.0, 1.0) * mix(0.42, 1.0, smoothstep(-0.02, 0.46, vUv.y));
  float bright = dot(they, vec3(0.299, 0.587, 0.114));
  float edge = smoothstep(0.98, 0.5, cover);
  float facing = clamp(dot(-inward, normalize(vec2(0.25 * sin(uTime * 0.4), 1.0))) * 0.75 + 0.25, 0.0, 1.0);
  they += mix(uWash, vec3(1.0), 0.18) * edge * edge * facing * (0.12 + 0.9 * bright) * (0.4 + 1.1 * uHit);
  they += uWash * (1.0 - bright) * (0.018 + 0.05 * edge) * up;
  return mix(col, mix(room, they, m), uLight);
}

// How much of this spot is them, to the hair. The cutout says about where the edge is. What's on both sides of it says
// the rest: a spot that's the color of their jacket is jacket, and one that's the color of the wall is wall. The wall's
// share of the color is taken out, so none of the old room comes along.
float mine(inout vec3 col, vec2 uv) {
  // Most of the picture isn't near an edge, and there's nothing to work out.
  if (cover > 0.985) return 1.0;
  if (cover < 0.012) return 0.0;
  float wide = uSize.y / uSize.x;
  vec3 they = vec3(0.0);
  vec3 wall = vec3(0.0);
  vec2 n = vec2(0.0);
  float near = 0.0;
  for (int i = 0; i < 16; i++) {
    float k = float(i);
    float a = k * 2.39996 + 0.6;
    float r = sqrt((k + 0.5) / 16.0);
    vec2 q = uv + vec2(cos(a) * wide, sin(a)) * r * 0.017;
    float t = them(q);
    if (i < 7) near += t / 7.0;
    vec3 c = src(q);
    vec2 w = vec2(smoothstep(0.72, 0.96, t), 1.0 - smoothstep(0.04, 0.26, t));
    they += c * w.x;
    wall += c * w.y;
    n += w;
  }
  float about = smoothstep(0.34, 0.72, near);
  // In the dark, where the colors don't say, a soft edge and the color from a step further in do better than one that
  // follows the grain. On white every speck shows, so there it always goes by the colors.
  vec3 inner = uLight > 0.0 ? src(uv + inward * vec2(wide, 1.0) * 0.011 * smoothstep(0.96, 0.5, cover)) : col;
  if (n.x < 0.5 || n.y < 0.5) {
    col = mix(col, inner, uLight);
    return about;
  }
  they /= n.x;
  wall /= n.y;
  vec3 d = they - wall;
  float apart = dot(d, d);
  float is = smoothstep(0.1, 0.86, dot(col - wall, d) / max(0.0005, apart));
  float sure = uLight > 0.0 ? smoothstep(0.05, 0.3, apart) : smoothstep(0.012, 0.09, apart);
  float a = mix(about, is, sure * 0.9);
  // Only near the edge: a white shirt in front of a white wall is still them all the way through.
  a = max(a * smoothstep(0.03, 0.3, near), smoothstep(0.8, 0.98, near));
  vec3 clean = clamp(col + (1.0 - a) * d, 0.0, 1.0);
  col = mix(col, mix(clean, mix(inner, clean, sure), step(0.001, uLight)), max(uLight, uWhite));
  return a;
}

// Nothing behind them but white. The light's everywhere, so it comes around their edges and into their blacks, the floor
// barely has a shadow on it, and there's money: on the floor and behind them, and some between them and the lens.
vec3 bare(vec3 col, vec2 uv, float m) {
  float wide = uSize.y / uSize.x;

  // A wall that turns into a floor with no corner in it. It goes gray only at the edges of the frame.
  float far_ = smoothstep(0.34, 0.86, length((vUv - vec2(0.5, 0.42)) * vec2(0.86, 1.0)));
  vec3 room = mix(vec3(0.957, 0.966, 0.955), vec3(0.912, 0.936, 0.917), far_);

  // What little shadow there is: right under them, soft, gone a step away.
  if (vUv.y < 0.62 && m < 0.99) {
    float under = 0.0;
    float spin = hash(uv * 91.0) * 0.8;
    for (int i = 0; i < 10; i++) {
      float n = (float(i) + spin) / 10.0;
      float a = n * 23.0;
      under += them(uv + vec2(cos(a) * wide * 0.02 * (0.35 + n), 0.004 + 0.034 * n * n)) * (1.0 - n * 0.7);
    }
    under = min(1.0, under / 6.5);
    room *= 1.0 - vec3(0.4, 0.33, 0.36) * under * under * smoothstep(0.62, 0.2, vUv.y);
  }

  vec4 back = texture2D(uFar, vUv);
  room = room * (1.0 - back.a) + back.rgb;

  // They're lit from everywhere: bright, rich, and their blacks never get all the way down.
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 they = mix(vec3(l), col, 1.16);
  they = clamp((they - 0.42) * 1.12 + 0.47, 0.0, 1.0);
  they = they * 0.9 + vec3(0.082, 0.1, 0.09) * (1.0 - they);
  // The white behind them spills a little over the edge of them.
  float edge = smoothstep(0.94, 0.45, cover);
  they = mix(they, vec3(0.96, 0.97, 0.96), 0.18 * edge * edge);

  vec3 all = mix(room, they, m);
  vec4 front = texture2D(uNear, vUv);
  all = all * (1.0 - front.a) + front.rgb;
  return mix(col, all, uWhite);
}

void main() {
  vec2 uv = vUv;
  float frame = floor(uTime * 24.0);
  if (uGlitch > 0.0) {
    float band = floor(uv.y * 12.0 + frame * 0.37);
    if (hash(vec2(band, frame)) > 1.0 - uGlitch * 0.5) uv.x += (hash(vec2(band, frame + 7.0)) - 0.5) * 0.16 * uGlitch;
  }
  if (uVhs > 0.0) uv.x += (hash(vec2(floor(uv.y * 220.0), frame)) - 0.5) * 0.004 * uVhs;

  bool alone = max(uLight, uWhite) > 0.0 && uHasSrc > 0.5;
  if (alone) feel(uv);

  float split = uRgb * 0.012 + uVhs * 0.002 + uGlitch * 0.006;
  vec3 col;
  if (uHasSrc < 0.5) {
    col = vec3(0.03);
  } else if (split > 0.0) {
    col = vec3(src(uv + vec2(split, 0.0)).r, src(uv).g, src(uv - vec2(split, 0.0)).b);
  } else {
    col = src(uv);
  }

  float me = 1.0;
  if (alone) me = mine(col, uv);

  // Grade: temperature, tint, saturation, contrast, crushed blacks.
  col.r += uTemp * 0.07;
  col.b -= uTemp * 0.07;
  col.g -= uTint * 0.03;
  col.rb += uTint * 0.02;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, uSat * 2.0);
  col = (col - 0.5) * (0.6 + uContrast * 0.8) + 0.5;
  col = (col - uCrush * 0.09) / (1.0 - uCrush * 0.09);

  // The camera look: the light spreads first, the way it does in film, then the color.
  if (uHalation > 0.0 && uHasSrc > 0.5) col += halo(uv, frame) * vec3(1.0, 0.36, 0.12) * uHalation;
  if (uLutOn > 0.5) col = look(col);
  if (uLight > 0.0 && uHasSrc > 0.5) col = lit(col, uv, me);
  if (uWhite > 0.0 && uHasSrc > 0.5) col = bare(col, uv, me);

  if (uVhs > 0.0) col *= 1.0 - 0.1 * uVhs * step(0.5, fract(vUv.y * 160.0));
  col *= 1.0 - uVignette * smoothstep(0.3, 0.9, distance(vUv, vec2(0.5)));
  if (uGrain > 0.0) {
    // As fine as film scanned for a phone or a TV, whatever size this is drawn at.
    vec2 p = vUv * uSize / max(1.0, min(uSize.x, uSize.y) / 720.0) + frame * vec2(17.0, 31.0);
    float mid = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
    float g = (clump(p * 0.9) + clump(p * 1.7 + 5.0) - 1.0) * (0.28 + 2.8 * mid * (1.0 - mid));
    col += g * 0.16 * uGrain;
  }
  if (uVhs > 0.0) col += (hash(vUv * vec2(913.0, 677.0) + frame) - 0.5) * 0.09 * uVhs;
  // Under a step of brightness: it keeps skies and dark walls from showing bands.
  col += (hash(vUv * 719.0 + frame) - 0.5) / 255.0;

  // The game's screen, under the words: a page of its own, only as deep as it needs to be, because it changes on every frame.
  if (uHudOn > 0.0 && vUv.y > 1.0 - uHudTall) {
    vec4 h = texture2D(uHud, vec2(vUv.x, (vUv.y - 1.0 + uHudTall) / uHudTall)) * uHudOn;
    col = col * (1.0 - h.a) + h.rgb;
  }
  if (uOverlayOn > 0.5) {
    vec4 o = texture2D(uOverlay, vUv);
    col = col * (1.0 - o.a) + o.rgb;
  }
  col += vec3(uFlash);
  if (uLetterbox > 0.0 && (vUv.y < uLetterbox || vUv.y > 1.0 - uLetterbox)) col = vec3(0.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const UNIFORMS = [
  'uSrc', 'uOverlay', 'uCover', 'uPan', 'uHasSrc', 'uOverlayOn', 'uTime', 'uZoom', 'uShake', 'uRgb', 'uGlitch', 'uVhs', 'uFlash',
  'uTemp', 'uTint', 'uContrast', 'uSat', 'uCrush', 'uGrain', 'uVignette', 'uLetterbox',
  'uLut', 'uLutOn', 'uHalation', 'uSize', 'uHud', 'uHudOn', 'uHudTall', 'uThem', 'uLight', 'uWash', 'uHit', 'uSign', 'uSignOn', 'uWhite', 'uFar', 'uNear',
] as const;

type Uniform = (typeof UNIFORMS)[number];

/** How hard an effect hits at `u` (0 to 1 through its cue): a fast attack, then it eases out. */
function hit(u: number): number {
  if (u < 0 || u > 1) return 0;
  return u < 0.08 ? u / 0.08 : Math.pow(1 - (u - 0.08) / 0.92, 2);
}

function mixGrade(a: Grade, b: Grade | undefined): Grade {
  if (!b) return a;
  // The look sets the color; the pack adds its texture on top.
  return {
    temp: b.temp + a.temp * 0.4,
    tint: b.tint + a.tint * 0.4,
    contrast: (a.contrast + b.contrast) / 2,
    saturation: (a.saturation + b.saturation) / 2,
    crush: Math.max(a.crush, b.crush),
    grain: Math.max(a.grain, b.grain),
    vignette: Math.max(a.vignette, b.vignette),
  };
}

/** How long the white takes to clear when a raw clip turns into the finished one. */
const BURST_SEC = 0.34;

/** One frame of footage, already decoded. */
export interface Picture {
  image: TexImageSource;
  width: number;
  height: number;
  /** When it starts, in seconds of its file. */
  at?: number;
}

/** How far down the picture the first row of words is in the white room, upright. */
export const WORDS_ON_WHITE = 0.148;

/** How many rows of the song's name fit on the wall. */
const SIGN_ROWS = 8;

/** How long the light takes to come up. */
const UP_SEC = 0.09;

/** Closer together than this, it's one frame. */
const SAME_FRAME = 0.012;

/** Further off the song than this, a player's sent back to it. Closer, it catches up. */
const JUMP_SEC = 0.3;
/** How many times in a row a frame that's in the wrong place isn't drawn. After that something's better than nothing. */
const PATIENCE = 30;

/** How long a jump is taken to be before there's been one, and the longest one that's planned for. */
const FIRST_TRIP = 0.08;
const LONGEST_TRIP = 0.6;

/** A second of a player's file it can be on: never past its last frame. */
const placeIn = (video: HTMLVideoElement, sec: number): number => Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration - 0.05 : Infinity, sec));

export class Compositor {
  private gl: WebGLRenderingContext;
  private loc = {} as Record<Uniform, WebGLUniformLocation | null>;
  private srcTex: WebGLTexture;
  private overlayTex: WebGLTexture;
  private lutTex: WebGLTexture;
  private hudTex: WebGLTexture;
  private themTex: WebGLTexture;
  private signTex: WebGLTexture;
  /** The money in the white room, from the first time there is any. */
  private bills?: Bills;
  private billsOf?: Composition['money'];
  /** Their face is on it. */
  private faced = false;
  /** What draws the picture, and the corners of it. */
  private readonly program: WebGLProgram;
  private readonly corners: WebGLBuffer;
  /** It's white behind the words. */
  private onWhite = false;
  /** The look that's in the LUT texture right now. */
  private lutOf?: CameraLookId;
  private comp?: Composition;
  private videos = new Map<string, HTMLVideoElement>();
  /** Footage that's one picture: a drawing that holds. */
  private stills = new Map<string, HTMLImageElement>();
  /** Which of its few drawings a second is up, for footage that moves on twos. */
  private drawnStep = -1;
  private urls = new Map<string, string>();
  private standIn = document.createElement('canvas');
  private overlay = document.createElement('canvas');
  private overlayKey = '';
  /** The game's screen, and the city on its map. */
  private hud = document.createElement('canvas');
  private hudKey = '';
  /** The name that's on the wall behind them. */
  private signKey = '';
  private signWide = 1;
  private map?: { of: GameScreen; map: GameMap };
  private lastSourceId = '';
  private holdUntilStep = -1;
  /** Who's in front, in the frames that have a light on them. */
  private cuts?: Cuts;
  /** The second of its file the footage that's up is from. */
  private srcAt?: number;
  /** The frame each player's really showing: its clock runs a little ahead of it. */
  private readonly showing = new WeakMap<HTMLVideoElement, number>();
  /** Who's listening for each player's frames. */
  private readonly watching = new WeakMap<HTMLVideoElement, object>();
  /** The cutout that's in the texture, and the room it was unpacked in. */
  private themOf?: Uint8Array;
  private themPage = new Uint8Array(0);
  private themSize = { w: 0, h: 0 };
  /** A player got to a new frame. */
  onFrame?: () => void;
  /** What's up is waiting for its cutout. */
  unlit = false;
  /** How many times in a row the frame that was there wasn't worth drawing. */
  private waited = 0;
  /** When each player was last sent somewhere, and how many seconds getting there took. */
  private readonly left = new WeakMap<HTMLVideoElement, number>();
  private readonly took = new WeakMap<HTMLVideoElement, number>();
  /** Song time the light came up, while it's playing. Undefined while it's down. */
  private upFrom?: number;
  /** Width over height of whatever was last uploaded as the source. */
  private srcAspect = 16 / 9;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false });
    if (!gl) throw new Error('This browser cannot draw the video preview.');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed');
      gl.attachShader(program, shader);
    }
    // The corners are the first ones, so whatever else gets drawn leaves them where they are.
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    gl.useProgram(program);
    this.program = program;
    const buffer = (this.corners = gl.createBuffer()!);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    for (const name of UNIFORMS) this.loc[name] = gl.getUniformLocation(program, name);
    this.srcTex = this.texture(0);
    this.overlayTex = this.texture(1);
    this.lutTex = this.texture(2);
    this.hudTex = this.texture(3);
    this.themTex = this.texture(4);
    this.signTex = this.texture(5);
    gl.uniform1i(this.loc.uSrc, 0);
    gl.uniform1i(this.loc.uOverlay, 1);
    gl.uniform1i(this.loc.uLut, 2);
    gl.uniform1i(this.loc.uHud, 3);
    gl.uniform1i(this.loc.uThem, 4);
    gl.uniform1i(this.loc.uSign, 5);
    gl.uniform1i(this.loc.uFar, 6);
    gl.uniform1i(this.loc.uNear, 7);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    this.standIn.width = 640;
    this.standIn.height = 360;
  }

  private texture(unit: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return tex;
  }

  /** Puts a look's table in the texture, one slice next to the other. */
  private loadLut(id: CameraLookId): void {
    if (this.lutOf === id) return;
    this.lutOf = id;
    const n = LUT_SIZE;
    const side = LUT_GRID * n;
    const table = lutTable(id);
    const pixels = new Uint8Array(side * side * 4);
    for (let b = 0; b < n; b++)
      for (let g = 0; g < n; g++)
        for (let r = 0; r < n; r++) {
          const from = (b * n * n + g * n + r) * 3;
          const to = ((Math.floor(b / LUT_GRID) * n + g) * side + (b % LUT_GRID) * n + r) * 4;
          pixels.set([table[from], table[from + 1], table[from + 2], 255], to);
        }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    // The first row is the first row here: a picture is the one that comes in upside down.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  }

  /** `urls` maps a source id to something a <video> can play. Sources without one are drawn as stand-ins. */
  setComposition(comp: Composition, urls: Map<string, string>): void {
    this.comp = comp;
    this.urls = urls;
    for (const [id, video] of this.videos) {
      if (urls.get(id) !== video.dataset.url) {
        this.videos.delete(id);
        this.letGo(video);
      }
    }
    for (const [id, still] of this.stills) if (urls.get(id) !== still.dataset.url) this.stills.delete(id);
    for (const src of comp.sources) {
      const url = urls.get(src.id);
      if (!url || this.videos.has(src.id) || this.stills.has(src.id)) continue;
      if (src.still) {
        const still = new Image();
        still.crossOrigin = 'anonymous';
        still.dataset.url = url;
        still.src = url;
        this.stills.set(src.id, still);
        continue;
      }
      const video = playerFor(url);
      video.dataset.url = url;
      this.watch(video);
      this.videos.set(src.id, video);
    }
    this.overlayKey = '';
    this.hudKey = '';
    this.map = comp.game && { of: comp.game, map: gameMap(comp.game) };
    if (comp.look) this.loadLut(comp.look);
  }

  /** Where the cutouts for the light come from. */
  setCuts(cuts: Cuts | undefined): void {
    this.cuts = cuts;
    this.themOf = undefined;
    this.upFrom = undefined;
  }

  private letGo(video: HTMLVideoElement): void {
    this.watching.delete(video);
    this.showing.delete(video);
    this.left.delete(video);
    this.took.delete(video);
    delete video.dataset.url;
    doneWith(video);
  }

  /** Keeps up with which frame a player's on, where the browser says. */
  private watch(video: HTMLVideoElement): void {
    video.onseeked = () => {
      const left = this.left.get(video);
      this.left.delete(video);
      if (left !== undefined) this.took.set(video, Math.min(LONGEST_TRIP, (performance.now() - left) / 1000));
      this.onFrame?.();
    };
    if (!('requestVideoFrameCallback' in video)) return;
    // A player gets used again for other clips: only the last one to ask gets to hear about it.
    const mine = {};
    this.watching.set(video, mine);
    const next = (_: number, frame: VideoFrameCallbackMetadata) => {
      if (this.watching.get(video) !== mine) return;
      this.showing.set(video, frame.mediaTime);
      video.requestVideoFrameCallback(next);
      this.onFrame?.();
    };
    video.requestVideoFrameCallback(next);
  }

  /**
   * Puts the frame a player's on in the texture that's bound, and says which second of the file it's from. `exactly`: there's
   * a cutout to lay on it, and the one from the frame next to it shows.
   */
  private draw(video: HTMLVideoElement, exactly: boolean): number {
    const { gl } = this;
    let at = this.frameAt(video, exactly);
    for (let go = 1; ; go++) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      if (!exactly) return at;
      const after = this.frameAt(video, exactly);
      // It went on to the next one while it was being drawn, and there's no telling which of the two that is. Again.
      if (Math.abs(after - at) < SAME_FRAME || go === 3) return at;
      at = after;
    }
  }

  /**
   * The second of the file the frame that's up in a player is from. `exactly`: the frame itself gets asked, and it's never
   * wrong. What the player says about it is from the last time the page had a moment: with a video being saved in the back,
   * that was three frames ago.
   */
  private frameAt(video: HTMLVideoElement, exactly: boolean): number {
    const clock = video.currentTime;
    const shown = this.showing.get(video);
    // What it said last holds while it plays. After a jump, its own clock is closer until it says something new.
    const about = shown !== undefined && Math.abs(clock - shown) < 0.15 ? shown : clock;
    if (!exactly || typeof VideoFrame === 'undefined') return about;
    try {
      const frame = new VideoFrame(video);
      const at = (frame.timestamp ?? NaN) / 1e6;
      frame.close();
      // A browser that doesn't put the time on it says zero, or something from another clock.
      return Math.abs(at - clock) < 0.3 && (at > 0 || clock < 0.05) ? at : about;
    } catch {
      return about;
    }
  }

  /**
   * Puts them in their texture, and says how much of the light's on. While it plays, it stays down until every frame
   * it's about to need is there, and then it comes up on a beat.
   */
  private lightUp(comp: Composition, seg: CompSegment, t: number, playing: boolean): number {
    const { cuts, srcAt } = this;
    const mediaId = comp.sources.find((s) => s.id === seg.source?.id)?.mediaId;
    if (!cuts || !mediaId || srcAt === undefined || !cuts.sure(mediaId)) return 0;
    const them = cuts.at(mediaId, srcAt);
    if (!them) return 0;
    if (them.packed !== this.themOf) {
      this.themOf = them.packed;
      this.themSize = { w: them.w, h: them.h };
      if (this.themPage.length !== them.w * them.h) this.themPage = new Uint8Array(them.w * them.h);
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.themTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, them.w, them.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, unpack(them.packed, this.themPage));
    }
    if (!playing) return 1;
    const opened = comp.rawUntil ?? comp.startSec;
    // Around again: it starts over too, and by now it's all there.
    if (this.upFrom !== undefined && t < this.upFrom - 0.5) this.upFrom = undefined;
    if (this.upFrom === undefined) {
      if (!cuts.ready(mediaId, srcAt)) return 0;
      const beat = 60 / comp.bpm;
      // There from the first finished frame, or on the next beat when it wasn't ready for that.
      this.upFrom = t - opened < 0.3 ? opened - 1 : comp.downbeatSec + Math.ceil((t - comp.downbeatSec) / beat - 0.05) * beat;
    }
    const up = Math.max(0, Math.min(1, (t - this.upFrom) / UP_SEC));
    // All the way up once, it's on from the first finished frame every time around.
    if (up === 1) this.upFrom = opened - 1;
    return up;
  }

  resize(width: number, height: number): void {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.overlayKey = '';
      this.hudKey = '';
    }
    this.gl.viewport(0, 0, width, height);
  }

  /** True once the footage on screen at `t` has a frame to show. */
  ready(t: number): boolean {
    const seg = this.comp && segmentAt(this.comp.segments, t);
    const video = seg?.source && this.videos.get(seg.source.id);
    const still = seg?.source && this.stills.get(seg.source.id);
    return still ? still.complete : !video || (video.readyState >= 2 && !video.seeking);
  }

  /** Keeps a player on this second of its file, or on its way there. */
  private follow(video: HTMLVideoElement, at: number, playing: boolean): void {
    if (!playing) {
      if (!video.paused) video.pause();
      if (video.seeking) return;
      // An iPhone that was never asked for a frame hasn't loaded one, even where it already is.
      const asleep = video.readyState === 1 && video.currentTime === 0;
      if (Math.abs(video.currentTime - at) > 0.03 || asleep) video.currentTime = Math.max(at, asleep ? 0.001 : 0);
      return;
    }
    const drift = video.currentTime - at;
    if (Math.abs(drift) > (video.paused ? 0.05 : JUMP_SEC)) {
      // The song doesn't wait for it, so it aims for where the song will be by the time it gets there.
      if (!video.seeking) {
        this.left.set(video, performance.now());
        video.currentTime = placeIn(video, at + (this.took.get(video) ?? FIRST_TRIP));
      }
    } else if (!video.paused) {
      const rate = keepUp(drift);
      if (video.playbackRate !== rate) video.playbackRate = rate;
    }
    if (video.paused) void video.play().catch(() => {});
  }

  /**
   * Draws the frame for song time `t`. While playing or scrubbing the footage comes from the video
   * players; an export hands over each frame itself (`picture`, or null to keep the last one up).
   */
  render(t: number, playing: boolean, picture?: Picture | null): void {
    const comp = this.comp;
    const gl = this.gl;
    if (!comp) return;
    const seg = segmentAt(comp.segments, t);
    // Before the flash it's what the camera saw: no look, no effects, no words, the whole frame.
    const raw = comp.rawUntil !== undefined && t < comp.rawUntil - 1e-6;
    const since = comp.rawUntil === undefined ? BURST_SEC : t - comp.rawUntil;
    const burst = since >= 0 && since < BURST_SEC ? (1 - since / BURST_SEC) ** 2 : 0;

    // Effects active right now.
    const fx: Record<FxEffectId, number> = { punchIn: 0, shake: 0, flash: 0, rgbSplit: 0, glitch: 0, vhs: 0, stutter: 0, kineticLyrics: 0, textBehind: 0, glowOutline: 0 };
    let stutter: FxCue | undefined;
    for (const cue of raw ? [] : comp.cues) {
      if (cue.t > t) break;
      const u = (t - cue.t) / cue.dur;
      if (u > 1) continue;
      const v = cue.fx === 'vhs' ? cue.amount : cue.fx === 'stutter' ? cue.amount : cue.amount * hit(u);
      if (v > fx[cue.fx]) fx[cue.fx] = v;
      if (cue.fx === 'stutter') stutter = cue;
    }

    // Footage: keep the file on screen in step with the song, and warm up the next one before its cut.
    const video = seg?.source && picture === undefined ? this.videos.get(seg.source.id) : undefined;
    const still = seg?.source && picture === undefined ? this.stills.get(seg.source.id) : undefined;
    const upcoming = nextSource(comp.segments, t, seg?.source?.id);
    for (const [id, v] of this.videos) {
      if (v === video) continue;
      if (upcoming?.source?.id === id && upcoming.start - t < 0.6) {
        this.follow(v, placeIn(v, upcoming.source.mediaAt - (upcoming.start - t)), playing);
      } else if (!v.paused) {
        v.pause();
      }
    }
    let hasSrc = false;
    /** The picture for this moment isn't loaded yet, so what's up is still the last one. */
    let waiting = false;
    // A stutter holds the picture and lets it jump forward four times across its beat.
    const step = stutter ? Math.floor(((t - stutter.t) / stutter.dur) * 4) : -1;
    const hold = stutter !== undefined && step === this.holdUntilStep && this.lastSourceId === (seg?.source?.id ?? '');
    this.holdUntilStep = step;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    if (picture !== undefined && seg?.source) {
      if (picture && !hold) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture.image);
        this.srcAspect = picture.width / picture.height;
        this.srcAt = picture.at;
      }
      hasSrc = !!picture || !!this.lastSourceId;
    } else if (still && seg?.source) {
      if (still.complete && still.naturalWidth > 0) {
        if (this.lastSourceId !== seg.source.id) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, still);
          this.srcAspect = still.naturalWidth / still.naturalHeight;
        }
        hasSrc = true;
      } else {
        waiting = true;
        hasSrc = !!this.lastSourceId;
      }
    } else if (video && seg?.source) {
      // On twos: between two drawings the one that's up stays up. Scrubbing always shows the frame asked for.
      const drawing = comp.stepFps && playing ? Math.floor((t - seg.start) * comp.stepFps + 1e-3) : -1;
      const held = drawing >= 0 && drawing === this.drawnStep && this.lastSourceId === seg.source.id;
      const at = placeIn(video, seg.source.mediaAt + (t - seg.start));
      // One that's nowhere near the song is about to be sent back to it, and one that's a hair ahead at the end is past
      // the part anybody was cut out of the room in. The last good frame stays up, unless that's all there's been.
      const lost = Math.abs(video.currentTime - at) > (playing ? JUMP_SEC : 0.1) || (seg.end > comp.durationSec - 0.02 && video.currentTime > placeIn(video, seg.source.mediaAt + (seg.end - seg.start)) + 0.05);
      const astray = lost && this.lastSourceId === seg.source.id && this.waited < PATIENCE;
      this.waited = astray ? this.waited + 1 : 0;
      // On its way somewhere, it already says it's there and still has the old frame up. That one's been drawn.
      if (video.readyState >= 2 && video.videoWidth > 0 && !video.seeking && !astray) {
        this.drawnStep = drawing;
        if (!hold && !held) {
          this.srcAt = this.draw(video, !!(seg.wash || seg.bare));
          this.srcAspect = video.videoWidth / video.videoHeight;
        }
        hasSrc = true;
      } else if (this.lastSourceId) {
        hasSrc = true; // keep the previous frame up while this file's first frame decodes
      }
      this.follow(video, at, playing);
    } else if (seg) {
      if (!hold) {
        const angle = seg.source ? comp.sources.find((s) => s.id === seg.source!.id)?.angle : undefined;
        this.drawStandIn(seg, angle, t, comp);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.standIn);
        this.srcAspect = this.standIn.width / this.standIn.height;
      }
      hasSrc = true;
    }
    if (!waiting) this.lastSourceId = seg?.source?.id ?? (seg ? 'stand-in' : '');

    // Cover fit: fill the frame, crop what spills over.
    const out = this.canvas.width / this.canvas.height;
    const cover: [number, number] = this.srcAspect > out ? [out / this.srcAspect, 1] : [1, this.srcAspect / out];

    const grade = raw ? NEUTRAL_GRADE : mixGrade(comp.grade, seg?.grade);
    const look = raw ? undefined : comp.look;
    const shakeAmt = fx.shake * 0.014;
    const bare = raw || !seg?.bare ? 0 : this.lightUp(comp, seg, t, playing);
    if (this.onWhite !== bare > 0.5) {
      this.onWhite = bare > 0.5;
      this.overlayKey = '';
    }
    const overlayOn = !raw && this.drawOverlay(comp, t);
    const hudOn = raw ? 0 : this.drawScreen(t);
    // A closer angle: it centers on their face, and stops at the edge of what was shot.
    const crop = raw ? undefined : seg?.crop;
    const reach = (at: number, of: number) => Math.max(-0.5 + of / 2, Math.min(0.5 - of / 2, at - 0.5));
    const pan: [number, number] = crop ? [reach(crop.x, cover[0] / crop.zoom), reach(1 - crop.y, cover[1] / crop.zoom)] : [0, 0];
    gl.uniform2f(this.loc.uPan, pan[0], pan[1]);

    gl.uniform2f(this.loc.uCover, cover[0], cover[1]);
    gl.uniform1f(this.loc.uHasSrc, hasSrc ? 1 : 0);
    gl.uniform1f(this.loc.uOverlayOn, overlayOn ? 1 : 0);
    gl.uniform1f(this.loc.uTime, t);
    const pushed = seg?.push ? (seg.push * (t - seg.start)) / Math.max(0.1, seg.end - seg.start) : 0;
    const zoom = (crop?.zoom ?? 1) * (1 + pushed + fx.punchIn * 0.12 + fx.stutter * 0.04 * (step + 1));
    const shake: [number, number] = [Math.sin(t * 91.7) * shakeAmt, Math.cos(t * 73.3) * shakeAmt];
    gl.uniform1f(this.loc.uZoom, zoom);
    gl.uniform2f(this.loc.uShake, shake[0], shake[1]);
    gl.uniform1f(this.loc.uRgb, fx.rgbSplit);
    gl.uniform1f(this.loc.uGlitch, fx.glitch);
    gl.uniform1f(this.loc.uVhs, fx.vhs);
    gl.uniform1f(this.loc.uFlash, Math.max(fx.flash * 0.6, burst));
    gl.uniform1f(this.loc.uTemp, grade.temp);
    gl.uniform1f(this.loc.uTint, grade.tint);
    gl.uniform1f(this.loc.uContrast, grade.contrast);
    gl.uniform1f(this.loc.uSat, grade.saturation);
    gl.uniform1f(this.loc.uCrush, grade.crush);
    gl.uniform1f(this.loc.uGrain, grade.grain * (1 - 0.5 * bare));
    // Dark corners and heavy grain would make a white room look dirty.
    gl.uniform1f(this.loc.uVignette, grade.vignette * (1 - 0.85 * bare));
    gl.uniform1f(this.loc.uLutOn, look ? 1 : 0);
    gl.uniform1f(this.loc.uHalation, look ? cameraLook(look).halation : 0);
    gl.uniform2f(this.loc.uSize, this.canvas.width, this.canvas.height);
    const light = raw || !seg?.wash ? 0 : this.lightUp(comp, seg, t, playing);
    this.unlit = !light && !bare && !raw && !!(seg?.wash || seg?.bare);
    gl.uniform1f(this.loc.uLight, light);
    gl.uniform1f(this.loc.uWhite, bare);
    if (light && seg?.wash) {
      gl.uniform3f(this.loc.uWash, ...(seg.wash as [number, number, number]));
      gl.uniform1f(this.loc.uHit, lightHit(comp, t));
      const { sign } = comp;
      const on = sign?.up.find((x) => t >= x.start && t < x.end);
      const up = on ? Math.min(1, (t - on.start) / 0.05, (on.end - t) / 0.1) : 0;
      gl.uniform4f(this.loc.uSignOn, up, SIGN_ROWS, sign && up ? this.drawSign(sign) : 1, t * 0.22);
    }
    gl.uniform1f(this.loc.uHudOn, hudOn);
    gl.uniform1f(this.loc.uHudTall, this.hud.height / this.canvas.height);
    gl.uniform1f(this.loc.uLetterbox, comp.letterbox && !raw ? (1 - (16 / 9) / 2.39) / 2 : 0);
    if (bare) this.drawMoney(comp, t, { cover, pan, shake, zoom, upright: this.srcAspect < 1 }, picture?.image ?? video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Their face, for the money: cut out of the frame that's up, from where it was found in the take. Undefined when nobody
   * found it, or it's too small to be anything.
   */
  private faceNow(comp: Composition, image: TexImageSource | undefined): HTMLCanvasElement | undefined {
    const { srcAt, themPage: page } = this;
    const seen = comp.money?.faces;
    if (!seen?.length || srcAt === undefined || !image || !this.themSize.w) return undefined;
    const face = seen.reduce((a, b) => (Math.abs(b.t - srcAt) < Math.abs(a.t - srcAt) ? b : a));
    const { w, h } = this.themSize;
    const x = Math.round(face.x * w);
    // Up from the middle of their face until there's nothing of them left: that's half a head.
    let top = Math.round(face.y * h);
    const from = top;
    while (top > 0 && page[top * w + x] > 90) top -= 1;
    const half = (from - top) / h;
    if (half < 0.02 || half > 0.3) return undefined;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const [iw, ih] = 'videoWidth' in image ? [image.videoWidth, image.videoHeight] : [(image as HTMLCanvasElement).width, (image as HTMLCanvasElement).height];
    const side = half * ih * 2.5;
    try {
      g.drawImage(image as CanvasImageSource, face.x * iw - side / 2, face.y * ih - side * 0.52, side, side, 0, 0, 128, 128);
      // Only them: the wall behind them isn't on the money.
      const pic = g.getImageData(0, 0, 128, 128);
      for (let i = 0; i < 128 * 128; i++) {
        const [u, v] = [face.x + ((i % 128) / 128 - 0.5) * (side / iw), face.y + (Math.floor(i / 128) / 128 - 0.52) * (side / ih)];
        const at = Math.floor(v * h) * w + Math.floor(u * w);
        pic.data[i * 4 + 3] = u < 0 || v < 0 || u >= 1 || v >= 1 ? 0 : page[at];
      }
      g.putImageData(pic, 0, 0);
    } catch {
      return undefined;
    }
    return c;
  }

  /** The money for this moment, in its two textures, and everything back the way the picture needs it. */
  private drawMoney(comp: Composition, t: number, through: Through, image: TexImageSource | undefined): void {
    const { gl } = this;
    this.bills ??= new Bills(gl, [8, 6, 7]);
    if (this.billsOf !== comp.money) {
      this.billsOf = comp.money;
      this.bills.set(comp.money ?? { start: comp.startSec, throws: [] });
      this.faced = false;
    }
    // Their face goes on every bill, as soon as there's one to put there.
    if (!this.faced) {
      const face = this.faceNow(comp, image);
      if (face) this.bills.print(face);
      this.faced = !!face || !comp.money?.faces?.length;
    }
    this.bills.draw(t, through, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Puts a page in its texture. */
  private load(unit: number, tex: WebGLTexture, page: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  }

  /** The game's screen for this moment. Returns how much of it is up. */
  private drawScreen(t: number): number {
    if (!this.map) return 0;
    const { of: game, map } = this.map;
    const up = hudUp(game, t);
    const key = `${t.toFixed(3)}`;
    if (!up || key === this.hudKey) return up;
    this.hudKey = key;
    const { width, height } = this.canvas;
    const tall = Math.ceil(height * hudShare(width, height));
    if (this.hud.width !== width || this.hud.height !== tall) Object.assign(this.hud, { width, height: tall });
    drawHud(this.hud.getContext('2d')!, game, map, t, width, height);
    this.load(3, this.hudTex, this.hud);
    return up;
  }

  /**
   * The name on the wall behind them, once around: solid letters over the outlines of them, for every other row. Returns
   * how wide it is next to the frame.
   */
  private drawSign(sign: Sign): number {
    const { width, height } = this.canvas;
    const key = `${sign.text}|${width}x${height}`;
    if (key === this.signKey) return this.signWide;
    this.signKey = key;
    const tall = Math.round(height / SIGN_ROWS);
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    const font = `800 ${Math.round(tall * 0.86)}px Sora_800ExtraBold, Sora, sans-serif`;
    g.font = font;
    const text = sign.text.toUpperCase();
    const gap = tall * 0.42;
    const once = g.measureText(text).width + gap;
    // A long name's drawn smaller than it's shown: a phone's textures only go so wide.
    const per = Math.min(1, 2048 / once);
    Object.assign(c, { width: Math.round(once * per), height: tall * 2 });
    g.font = font;
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.fillStyle = g.strokeStyle = '#FFFFFF';
    g.scale(per, 1);
    g.lineWidth = Math.max(3, tall * 0.044);
    g.strokeText(text, gap / 2, tall * 1.53);
    // The outline's what's left when the letters are taken out: their own lines cross inside some of them.
    g.globalCompositeOperation = 'destination-out';
    g.fillText(text, gap / 2, tall * 1.53);
    g.globalCompositeOperation = 'source-over';
    g.fillText(text, gap / 2, tall * 0.53);
    this.load(5, this.signTex, c);
    return (this.signWide = once / width);
  }

  /** The end of a music video: its name, and who directed it, over the last shot. */
  private drawCredit(credit: Credit, t: number): void {
    const up = Math.min(1, (t - credit.at) / (credit.quick ? 0.1 : 0.28));
    const white = this.onWhite;
    const key = `credit:${Math.round(up * 10)}:${this.canvas.width}:${white}`;
    if (key === this.overlayKey) return;
    this.overlayKey = key;
    const c = this.overlay;
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.globalAlpha = up;
    g.fillStyle = white ? 'rgba(244,247,244,0.74)' : 'rgba(0,0,0,0.62)';
    g.fillRect(0, 0, c.width, c.height);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const s = Math.min(c.width, c.height);
    const wide = c.width * 0.84;
    const font = (px: number) => `800 ${Math.round(px)}px Sora_800ExtraBold, Sora, sans-serif`;
    // Up for a blink, the title is the one thing anybody gets to read: as big as two lines let it be.
    const { rows, size } = credit.quick ? fitTitle(g, credit.title, wide, s * 0.19, s * 0.085, font) : { rows: [credit.title], size: s * 0.098 };
    g.font = font(size);
    const longest = Math.max(...rows.map((row) => g.measureText(row).width));
    if (longest > wide) g.font = font(size * Math.max(0.5, wide / longest));
    // Upright, everything sits above the middle: the apps put their own words over the bottom.
    let y = c.height * (c.height > c.width ? 0.42 : 0.46) - (rows.length - 1) * size * 0.98;
    g.fillStyle = white ? '#131110' : '#F2F0EC';
    rows.forEach((row, i) => g.fillText(row, c.width / 2, y + i * size * 0.98, wide));
    y += (rows.length - 1) * size * 0.98 + s * (credit.quick ? 0.1 : 0.09);
    g.font = `600 ${Math.round(s * (credit.quick ? 0.044 : 0.05))}px Sora_600SemiBold, Sora, sans-serif`;
    g.fillText(`Directed by ${credit.by}`, c.width / 2, y, wide);
    y += s * 0.058;
    g.font = `500 ${Math.round(s * 0.034)}px Inter_500Medium, Inter, system-ui, sans-serif`;
    g.fillStyle = white ? 'rgba(19,17,16,0.72)' : 'rgba(242,240,236,0.78)';
    g.fillText(credit.where, c.width / 2, y, wide);
    this.load(1, this.overlayTex, this.overlay);
  }

  /** Lyrics that land word by word, a game's mission, and the credit at the end. Returns false when there is nothing to draw. */
  private drawOverlay(comp: Composition, t: number): boolean {
    const { game } = comp;
    const signing = comp.credit && t >= comp.credit.at ? comp.credit : undefined;
    if (signing && !game) {
      this.drawCredit(signing, t);
      return true;
    }
    const card = game ? gameCard(game, t, comp.credit) : '';
    const words = comp.kineticLyrics && !signing ? wordsAt(comp, t) : undefined;
    if (!card && !words) {
      this.overlayKey = 'empty';
      return false;
    }
    const last = words?.line.words[words.said - 1];
    const pop = last ? Math.max(0, 1 - (t - last.t) / 0.14) : 0;
    const key = `${card}|${words ? `${words.line.words[0].t}:${words.said}:${words.whole ? 'all' : ''}:${Math.round(pop * 4)}:${words.line.words.map((w) => w.text).join(' ')}` : ''}|${this.canvas.width}`;
    if (key === this.overlayKey) return true;
    this.overlayKey = key;
    const c = this.overlay;
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    if (game && card) {
      if (t < game.openUntil) drawOpening(g, game, t, c.width, c.height);
      else drawDone(g, game, t, c.width, c.height, comp.credit);
    }
    if (words) this.drawWords(g, words, pop);
    this.load(1, this.overlayTex, c);
    return true;
  }

  /** The words sung so far in this line, in the lower third. A line that's up whole has the ones still to come in it too, fainter. */
  private drawWords(g: CanvasRenderingContext2D, { line, said, whole }: WordsUp, pop: number): void {
    const words = (whole ? line.words : line.words.slice(0, said)).map((w) => w.text.toUpperCase());
    const c = this.overlay;
    // The white room leaves all that white over their head, and that's where the words go, in black.
    const high = this.onWhite && c.width / c.height < 0.7;
    const size = Math.round(Math.min(c.width * (high ? 0.098 : 0.085), c.height * 0.11));
    g.font = `800 ${size}px Sora_800ExtraBold, Sora, sans-serif`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    // Wrap to two lines at most, centered in the lower third. Upright, it stays clear of where TikTok and
    // Reels put the caption and the buttons.
    const tall = c.width / c.height < 0.7;
    const maxWidth = c.width * (tall ? 0.78 : 0.86);
    const lines: string[][] = [[]];
    for (const w of words) {
      const row = lines[lines.length - 1];
      if (row.length && g.measureText([...row, w].join(' ')).width > maxWidth) lines.push([w]);
      else row.push(w);
    }
    // Two rows at most: the last two, or on a line that's up whole, the one they're on and the next.
    let from = Math.max(0, lines.length - 2);
    if (whole) {
      let along = 0;
      const on = lines.findIndex((row) => (along += row.length) >= Math.max(1, said));
      from = Math.min(from, Math.max(0, on));
    }
    const rows = lines.slice(from, from + 2);
    /** How many words of the line come before the row being drawn. */
    let before = lines.slice(0, from).reduce((n, row) => n + row.length, 0);
    g.lineWidth = Math.max(2, size * 0.09);
    g.lineJoin = 'round';
    rows.forEach((row, i) => {
      const x = (c.width - g.measureText(row.join(' ')).width) / 2;
      const y = high ? c.height * WORDS_ON_WHITE + i * size * 1.05 : c.height * (tall ? 0.74 : 0.82) + (i - (rows.length - 1)) * size * 1.05;
      const at = (n: number) => x + (n ? g.measureText(`${row.slice(0, n).join(' ')} `).width : 0);
      const sung = Math.max(0, Math.min(row.length, said - before));
      // Light words with a dark edge, or the other way around in front of white.
      const white = high;
      g.strokeStyle = white ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.85)';
      g.strokeText(row.join(' '), x, y);
      g.fillStyle = white ? '#131110' : '#F2F0EC';
      if (sung) g.fillText(row.slice(0, sung).join(' '), x, y);
      if (sung < row.length) {
        g.fillStyle = white ? 'rgba(19,17,16,0.42)' : 'rgba(242,240,236,0.62)';
        g.fillText(row.slice(sung).join(' '), at(sung), y);
      }
      // The newest word lands in accent and settles to white.
      if (sung && before + sung === said) {
        g.fillStyle = `rgba(253,27,85,${whole ? pop : 0.35 + 0.65 * pop})`;
        g.fillText(row[sung - 1], at(sung - 1), y);
      }
      before += row.length;
    });
  }

  /** Sample projects have no footage: a performer on a bare set, moving on the beat. */
  private drawStandIn(seg: CompSegment, angle: TakeAngle | undefined, t: number, comp: Composition): void {
    const c = this.standIn;
    const g = c.getContext('2d')!;
    const w = c.width;
    const h = c.height;
    const beat = 60 / comp.bpm;
    const phase = ((t - comp.downbeatSec) / beat) % 1;
    const bob = Math.pow(1 - (phase < 0 ? phase + 1 : phase), 3);

    if (seg.kind === 'broll' || seg.kind === 'gap') {
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#1C1A18');
      grad.addColorStop(1, '#0A0908');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      // A slow sweep of light, so the card reads as moving picture rather than a slide.
      const sweep = ((t * 0.12) % 1.4) - 0.2;
      const light = g.createLinearGradient(w * (sweep - 0.25), 0, w * (sweep + 0.25), h);
      light.addColorStop(0, 'rgba(242,240,236,0)');
      light.addColorStop(0.5, 'rgba(242,240,236,0.07)');
      light.addColorStop(1, 'rgba(242,240,236,0)');
      g.fillStyle = light;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#A9A49D';
      g.font = '600 15px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(seg.tag ?? (seg.kind === 'broll' ? 'B-ROLL' : 'NO TAKE COVERS THIS PART'), w / 2, h / 2 - 16);
      if (seg.caption) {
        g.fillStyle = '#F2F0EC';
        g.font = '500 17px system-ui, sans-serif';
        wrapText(g, seg.caption, w / 2, h / 2 + 12, w * 0.7, 22);
      }
      g.textAlign = 'start';
      return;
    }

    // A plain rehearsal room.
    const wall = g.createLinearGradient(0, 0, 0, h);
    wall.addColorStop(0, '#3A3631');
    wall.addColorStop(0.72, '#2A2723');
    wall.addColorStop(0.72, '#1B1917');
    wall.addColorStop(1, '#141210');
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(160,170,180,0.16)';
    g.fillRect(w * 0.06, h * 0.12, w * 0.13, h * 0.42);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(w * 0.78, h * 0.1, w * 0.16, h * 0.62);

    // Framing by angle.
    const frame =
      angle === 'Close-up' ? { cx: 0.5, cy: 0.52, s: 1.9 } : angle === 'Low angle' ? { cx: 0.46, cy: 0.5, s: 1.45 } : angle === 'Second outfit' ? { cx: 0.58, cy: 0.6, s: 1.1 } : { cx: 0.5, cy: 0.62, s: 1 };
    const s = frame.s * h * 0.36;
    const cx = frame.cx * w + Math.sin(t * 0.9) * w * 0.008;
    const cy = frame.cy * h - bob * s * 0.035;
    const body = angle === 'Second outfit' ? '#262B33' : '#191715';
    g.fillStyle = body;
    // Shoulders and torso.
    g.beginPath();
    g.moveTo(cx - s * 0.72, cy + s * 1.6);
    g.quadraticCurveTo(cx - s * 0.74, cy + s * 0.38, cx - s * 0.22, cy + s * 0.3);
    g.lineTo(cx + s * 0.22, cy + s * 0.3);
    g.quadraticCurveTo(cx + s * 0.74, cy + s * 0.38, cx + s * 0.72, cy + s * 1.6);
    g.closePath();
    g.fill();
    // Head.
    g.beginPath();
    g.ellipse(cx, cy - s * 0.08, s * 0.3, s * 0.36, 0, 0, Math.PI * 2);
    g.fill();
    // Arm up with the mic, pumping on the beat.
    const hx = cx + s * 0.62;
    const hy = cy - s * 0.05 - bob * s * 0.12;
    g.lineWidth = s * 0.2;
    g.lineCap = 'round';
    g.strokeStyle = body;
    g.beginPath();
    g.moveTo(cx + s * 0.5, cy + s * 0.55);
    g.lineTo(hx, hy);
    g.stroke();
    g.fillStyle = '#4A4640';
    g.beginPath();
    g.ellipse(hx - s * 0.03, hy - s * 0.14, s * 0.075, s * 0.1, 0.3, 0, Math.PI * 2);
    g.fill();
    // Rim light from the window side.
    const rim = g.createLinearGradient(cx - s * 0.8, 0, cx - s * 0.3, 0);
    rim.addColorStop(0, 'rgba(180,190,200,0.16)');
    rim.addColorStop(1, 'rgba(180,190,200,0)');
    g.fillStyle = rim;
    g.fillRect(cx - s * 0.8, cy - s * 0.5, s * 0.5, s * 2.2);
  }

  dispose(): void {
    for (const video of this.videos.values()) this.letGo(video);
    this.videos.clear();
    this.stills.clear();
    this.bills?.dispose();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** What's on the screen of the words: the line, how many of its words were sung, and whether the rest of them are up too. */
interface WordsUp {
  line: LyricLine;
  said: number;
  whole: boolean;
}

/** The words at this moment. The first line can be up whole before anybody gets to it (`leadIn`). */
function wordsAt(comp: Composition, t: number): WordsUp | undefined {
  const first = comp.leadIn === undefined ? undefined : comp.lyrics.find((l) => l.words.length);
  const line = currentLine(comp.lyrics, t) ?? (first && t < first.words[0].t ? first : undefined);
  if (!line) return undefined;
  const whole = line === first && t >= comp.leadIn!;
  const said = line.words.filter((w) => w.t <= t).length;
  return said || whole ? { line, said, whole } : undefined;
}

/** A title as big as it goes on two lines. */
function fitTitle(g: CanvasRenderingContext2D, title: string, wide: number, biggest: number, least: number, font: (px: number) => string): { rows: string[]; size: number } {
  const words = title.trim().split(/\s+/);
  for (let size = biggest; size > least; size *= 0.92) {
    g.font = font(size);
    const width = (from: number, to?: number) => g.measureText(words.slice(from, to).join(' ')).width;
    if (width(0) <= wide) return { rows: [words.join(' ')], size };
    // The split that leaves the two closest to the same length.
    let best: { rows: string[]; over: number } | undefined;
    for (let k = 1; k < words.length; k++) {
      const over = Math.max(width(0, k), width(k));
      if (over <= wide && (!best || over < best.over)) best = { rows: [words.slice(0, k).join(' '), words.slice(k).join(' ')], over };
    }
    if (best) return { rows: best.rows, size };
  }
  return { rows: [title], size: least };
}

function currentLine(lyrics: LyricLine[], t: number): LyricLine | undefined {
  let found: LyricLine | undefined;
  for (const line of lyrics) {
    if (!line.words.length) continue;
    if (line.words[0].t <= t) found = line;
    else break;
  }
  if (!found) return undefined;
  const last = found.words[found.words.length - 1].t;
  return t - last < 1.4 ? found : undefined;
}

function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): void {
  const words = text.split(' ');
  let row = '';
  let line = 0;
  for (const word of words) {
    const next = row ? `${row} ${word}` : word;
    if (g.measureText(next).width > maxWidth && row) {
      g.fillText(row, x, y + line * lineHeight);
      row = word;
      line += 1;
      if (line >= 2) break;
    } else {
      row = next;
    }
  }
  if (line < 3 && row) g.fillText(row, x, y + line * lineHeight);
}

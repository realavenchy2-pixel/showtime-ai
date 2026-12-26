import type { Grade } from './fx';
import type { CameraLookId } from './types';

// Camera looks: each one is modeled on how a camera (or a film stock) music videos are shot on sees color.
// They are looks "inspired by" those cameras, not the manufacturers' own LUTs.
// Footage is always recorded ungraded; the look is applied in the preview and on render, so the
// artist can change cameras after the shoot without reshooting.
//
// `gradeColor` is the look, whole: the player, the export (compositor.web.ts), the picker's pictures and the
// .cube files in assets/luts are all baked from it, so what's on the card is what's in the video. Only the
// live viewfinder is an approximation, because it has to be a CSS filter (`css`).

type Three = [number, number, number];

/** What a colorist would set, in the order they'd set it. */
interface Science {
  /** How much room the highlights get back before they roll off, 0 to 1. Phones flatten them. */
  open: number;
  /** White balance, per channel, in light. */
  balance: Three;
  /** How much the channels bleed into each other, the way film layers do. Below zero pulls them apart. */
  bleed: number;
  /** The tone curve, per channel: how steep, where middle gray lands, where white tops out. */
  contrast: Three;
  middle: Three;
  white: Three;
  /** Color lifted into the blacks, or below zero, blacks pulled down. */
  black: Three;
  saturation: number;
  /** Strong colors get darker instead of brighter: the thing film does and phones don't. */
  density: number;
  /** The strongest a color gets. */
  ceiling: number;
  /** How much color the brightest parts let go of. */
  bleach: number;
  /** Faces: the hue they lean to and how hard, how much color they keep, how much they're lifted, and how much of their depth they hold. */
  skin: { hue: number; pull: number; color: number; lift: number; hold: number };
  /** Single hues (degrees in OKLCh): how wide, then more or less color, a turn of the hue, lighter or darker. */
  hues: { at: number; wide: number; color: number; turn: number; lift: number }[];
  /** Black and white: how much of each channel makes the gray, and the tone of the paper. */
  mono?: { mix: Three; paper: Three };
}

export interface CameraLook {
  id: CameraLookId;
  /** What the artist sees on the card. */
  name: string;
  /** The camera it's modeled on. */
  inspiredBy: string;
  /** One line on how it feels. */
  feel: string;
  /** Who shoots on it, so the choice means something. */
  usedFor: string;
  /** Missing on "No look": the picture is left alone. */
  science?: Science;
  /** What the picture has on top of its color: grain, darker corners, and a warm glow around bright lights. */
  grain: number;
  vignette: number;
  halation: number;
  /** The nearest a CSS filter gets, for the live viewfinder. Fitted to the look on real frames. */
  css: string;
  /**
   * How the camera sees, for the backgrounds generated to match it: lens, light and texture. Not its
   * color grade, which goes on the whole video in the edit; graded backgrounds would get it twice.
   */
  prompt: string;
}

const hue = (at: number, wide: number, color: number, turn: number, lift: number) => ({ at, wide, color, turn, lift });

export const CAMERA_LOOKS: CameraLook[] = [
  {
    id: 'alexa',
    name: 'Alexa 35',
    inspiredBy: 'ARRI Alexa 35',
    feel: 'Soft highlights, natural skin, rich but quiet color',
    usedFor: 'The default for big-budget videos and films',
    science: {
      open: 0.55, balance: [1.015, 1, 0.985], bleed: 0.025,
      contrast: [1.2, 1.2, 1.17], middle: [0.183, 0.181, 0.177], white: [0.955, 0.95, 0.93], black: [0.0015, 0.0022, 0.0032],
      saturation: 1.04, density: 0.26, ceiling: 0.34, bleach: 0.7,
      skin: { hue: 54, pull: 0.3, color: 0.98, lift: 0.006, hold: 0.95 },
      hues: [hue(142, 32, -0.26, -8, -0.015), hue(255, 30, -0.04, -8, -0.025), hue(27, 18, 0, 0, -0.045)],
    },
    grain: 0.05, vignette: 0.16, halation: 0,
    css: 'contrast(1.032) saturate(0.949) sepia(0.068) hue-rotate(-1.2deg)',
    prompt: 'Shot on an ARRI Alexa 35 with cinema primes: soft highlight roll-off, wide dynamic range, shallow depth of field, gentle film-like texture.',
  },
  {
    id: 'venice',
    name: 'Venice 2',
    inspiredBy: 'Sony Venice 2',
    feel: 'Deep blacks, warm glowing skin, polished',
    usedFor: 'High-end rap and R&B videos',
    science: {
      open: 0.6, balance: [1.03, 1, 0.965], bleed: 0.012,
      contrast: [1.4, 1.38, 1.34], middle: [0.18, 0.175, 0.168], white: [0.985, 0.968, 0.925], black: [-0.0035, -0.003, -0.0012],
      saturation: 1.1, density: 0.3, ceiling: 0.33, bleach: 0.65,
      skin: { hue: 54, pull: 0.38, color: 1, lift: 0.012, hold: 0.9 },
      hues: [hue(142, 34, -0.25, 8, -0.03), hue(252, 34, 0.04, -12, -0.035), hue(28, 18, 0, -2, -0.03)],
    },
    grain: 0.04, vignette: 0.24, halation: 0.1,
    css: 'brightness(0.972) contrast(1.156) saturate(1.169) sepia(0.183) hue-rotate(-2.1deg)',
    prompt: 'Shot on a Sony Venice 2 with anamorphic glass: polished glossy light, deep clean shadows, soft background bokeh.',
  },
  {
    id: 'fx3',
    name: 'FX3',
    inspiredBy: 'Sony FX3 (S-Cinetone)',
    feel: 'Warm, punchy, made for faces',
    usedFor: 'The most popular camera for independent music videos',
    science: {
      open: 0.6, balance: [1.02, 1, 0.985], bleed: 0.01,
      contrast: [1.28, 1.28, 1.25], middle: [0.2, 0.193, 0.187], white: [0.975, 0.96, 0.935], black: [0.0028, 0.0024, 0.0028],
      saturation: 1.1, density: 0.24, ceiling: 0.35, bleach: 0.7,
      skin: { hue: 50, pull: 0.4, color: 1, lift: 0.018, hold: 0.95 },
      hues: [hue(142, 32, -0.16, 2, -0.015), hue(252, 30, 0, -6, -0.02), hue(27, 18, 0.02, 0, -0.04)],
    },
    grain: 0.03, vignette: 0.14, halation: 0,
    css: 'brightness(1.026) contrast(1.041) saturate(1.096) sepia(0.101) hue-rotate(-1.9deg)',
    prompt: 'Shot on a Sony FX3 with a fast prime: warm practical lights, punchy contrast, shallow depth of field.',
  },
  {
    id: 'red',
    name: 'V-Raptor',
    inspiredBy: 'RED V-Raptor (IPP2)',
    feel: 'Crisp, contrasty, saturated, cool shadows',
    usedFor: 'Glossy, high-energy videos',
    science: {
      open: 0.45, balance: [0.985, 1, 1.03], bleed: -0.012,
      contrast: [1.5, 1.48, 1.44], middle: [0.174, 0.176, 0.178], white: [1, 0.995, 0.985], black: [-0.0062, -0.0045, -0.0014],
      saturation: 1.18, density: 0.24, ceiling: 0.36, bleach: 0.5,
      skin: { hue: 52, pull: 0.3, color: 1.02, lift: 0.004, hold: 0.88 },
      hues: [hue(142, 30, -0.05, 6, -0.02), hue(255, 34, 0.12, -6, -0.03), hue(28, 18, 0.06, 0, -0.015)],
    },
    grain: 0.02, vignette: 0.2, halation: 0,
    css: 'brightness(0.994) contrast(1.205) saturate(1.034) sepia(0.02) hue-rotate(-0.6deg)',
    prompt: 'Shot on a RED V-Raptor: crisp high detail, hard contrasty light, sharp glossy highlights.',
  },
  {
    id: 'canon',
    name: 'C70',
    inspiredBy: 'Canon C70',
    feel: 'Clean, warm, flattering skin tones',
    usedFor: 'Performance videos and live sessions',
    science: {
      open: 0.55, balance: [1.025, 1, 0.99], bleed: 0.008,
      contrast: [1.25, 1.24, 1.22], middle: [0.197, 0.188, 0.183], white: [0.98, 0.965, 0.95], black: [0.002, 0.0018, 0.0024],
      saturation: 1.14, density: 0.18, ceiling: 0.37, bleach: 0.6,
      skin: { hue: 46, pull: 0.35, color: 1.02, lift: 0.014, hold: 0.95 },
      hues: [hue(142, 32, -0.1, -4, 0), hue(252, 30, 0, 0, -0.01), hue(26, 18, 0.06, -3, -0.03)],
    },
    grain: 0.02, vignette: 0.12, halation: 0,
    css: 'brightness(1.017) contrast(1.044) saturate(1.155) sepia(0.085) hue-rotate(-2.5deg)',
    prompt: 'Shot on a Canon C70: clean even light, soft flattering highlights, smooth detail.',
  },
  {
    id: 'pocket',
    name: 'Pocket 6K',
    inspiredBy: 'Blackmagic Pocket 6K',
    feel: 'Filmic and a little raw, cool mids, fine grain',
    usedFor: 'Gritty, indie-film videos',
    science: {
      open: 0.55, balance: [0.985, 1.005, 1], bleed: 0.045,
      contrast: [1.2, 1.2, 1.14], middle: [0.168, 0.171, 0.168], white: [0.94, 0.94, 0.9], black: [0.0045, 0.0068, 0.0082],
      saturation: 0.84, density: 0.28, ceiling: 0.27, bleach: 0.75,
      skin: { hue: 56, pull: 0.3, color: 1, lift: 0, hold: 0.92 },
      hues: [hue(142, 34, -0.35, -14, -0.02), hue(252, 34, -0.05, -16, -0.03), hue(28, 20, -0.08, 4, -0.03)],
    },
    grain: 0.2, vignette: 0.28, halation: 0,
    css: 'contrast(0.987) saturate(0.795) hue-rotate(-1deg)',
    prompt: 'Shot on a Blackmagic Pocket 6K with vintage lenses: filmic, a little raw, fine grain, indie-film light.',
  },
  {
    id: 'film500t',
    name: 'Film 500T',
    inspiredBy: 'Kodak Vision3 500T motion picture film',
    feel: 'Night film: teal shadows, warm lights, visible grain',
    usedFor: 'Night scenes and city lights',
    science: {
      open: 0.62, balance: [0.99, 1, 1.015], bleed: 0.03,
      contrast: [1.42, 1.34, 1.16], middle: [0.168, 0.167, 0.16], white: [0.975, 0.93, 0.82], black: [0.0006, 0.0042, 0.0072],
      saturation: 1.04, density: 0.4, ceiling: 0.31, bleach: 0.45,
      skin: { hue: 56, pull: 0.35, color: 1.02, lift: 0.004, hold: 0.9 },
      hues: [hue(142, 36, -0.25, 16, -0.04), hue(250, 40, -0.02, -22, -0.05), hue(28, 20, -0.04, 4, -0.045)],
    },
    grain: 0.26, vignette: 0.32, halation: 0.55,
    css: 'brightness(0.965) contrast(1.055) saturate(0.987) sepia(0.148) hue-rotate(-2.1deg)',
    prompt: 'Shot on Kodak Vision3 500T film at night: glowing practical lights, halation around highlights, visible grain.',
  },
  {
    id: 'film250d',
    name: 'Film 250D',
    inspiredBy: 'Kodak Vision3 250D motion picture film',
    feel: 'Day film: golden light, olive greens, soft blue sky',
    usedFor: 'The block in the daytime and golden hour',
    science: {
      open: 0.6, balance: [1.03, 1, 0.94], bleed: 0.028,
      contrast: [1.3, 1.26, 1.12], middle: [0.192, 0.184, 0.17], white: [0.985, 0.955, 0.86], black: [0.0048, 0.0052, 0.0064],
      saturation: 1.02, density: 0.36, ceiling: 0.31, bleach: 0.45,
      skin: { hue: 55, pull: 0.35, color: 1.04, lift: 0.01, hold: 0.94 },
      hues: [hue(142, 36, -0.28, -16, -0.03), hue(250, 36, -0.08, -20, -0.03), hue(28, 20, -0.02, 4, -0.04)],
    },
    grain: 0.2, vignette: 0.22, halation: 0.35,
    css: 'brightness(0.985) contrast(1.01) saturate(1.155) sepia(0.231) hue-rotate(-2.9deg)',
    prompt: 'Shot on Kodak Vision3 250D film in daylight: golden natural light, gentle halation, fine grain, soft skies.',
  },
  {
    id: 'doublex',
    name: 'Double-X',
    inspiredBy: 'Kodak Double-X black and white film',
    feel: 'Black and white: silver highlights, deep blacks',
    usedFor: 'Videos that need nothing but the performance',
    science: {
      open: 0.6, balance: [1, 1, 1], bleed: 0,
      contrast: [1.46, 1.46, 1.46], middle: [0.178, 0.178, 0.178], white: [0.965, 0.965, 0.965], black: [0.0012, 0.0012, 0.0012],
      saturation: 1, density: 0, ceiling: 0.4, bleach: 0,
      skin: { hue: 54, pull: 0, color: 1, lift: 0, hold: 0 },
      hues: [],
      mono: { mix: [0.38, 0.52, 0.1], paper: [1, 0.995, 0.982] },
    },
    grain: 0.24, vignette: 0.26, halation: 0.3,
    css: 'grayscale(1) brightness(1.042) contrast(1.099)',
    prompt: 'Shot on Kodak Double-X black and white film: hard side light, silvery highlights, deep shadows, visible grain.',
  },
  {
    id: 'natural',
    name: 'No look',
    inspiredBy: 'Your phone, as shot',
    feel: 'Exactly what the camera saw',
    usedFor: 'When you want to grade it yourself',
    grain: 0, vignette: 0, halation: 0,
    css: 'none',
    prompt: '',
  },
];

export const DEFAULT_CAMERA_LOOK: CameraLookId = 'fx3';

export function cameraLook(id: CameraLookId | undefined): CameraLook {
  return CAMERA_LOOKS.find((l) => l.id === (id ?? DEFAULT_CAMERA_LOOK)) ?? CAMERA_LOOKS[0];
}

/** The look as a CSS filter, for the live viewfinder on the web. */
export const cssFilter = (id: CameraLookId | undefined): string => cameraLook(id).css;

/** How much of an effects pack's own color comes through under a camera look. */
const PUSH = 0.45;

/**
 * What goes with the look's table: its grain and dark corners, and the push the effects pack gives the color
 * before the look gets it, so "cold grade" still means cold on any camera. "No look" is left alone.
 */
export function lookGrade(id: CameraLookId | undefined, pack?: Grade): Grade {
  const { grain, vignette, science } = cameraLook(id);
  const as = { temp: 0, tint: 0, contrast: 0.5, saturation: 0.5, crush: 0, grain, vignette };
  if (!pack || !science) return as;
  return {
    temp: pack.temp * PUSH,
    tint: pack.tint * PUSH,
    contrast: 0.5 + (pack.contrast - 0.5) * PUSH,
    saturation: 0.5 + (pack.saturation - 0.5) * PUSH,
    crush: pack.crush * PUSH,
    grain: Math.max(grain, pack.grain * 0.6),
    vignette: Math.max(vignette, pack.vignette * 0.7),
  };
}

// ---------- The look, one color at a time ----------

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Degrees from one hue to another, the short way around. */
const turn = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;
const near = (h: number, at: number, wide: number) => Math.exp(-((turn(at, h) / wide) ** 2));

const toLight = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);

/** Middle gray, in light. */
const GRAY = 0.18;

/** Straight through the middle, an easy toe and a long shoulder: `x` is light, `top` the brightest it gets. */
function tone(x: number, top: number, contrast: number, middle: number, white: number): number {
  const m = GRAY ** contrast;
  const t = top ** contrast;
  const k = (m * t * (white - middle)) / (middle * t - white * m);
  const w = (middle * (m + k)) / m;
  const v = Math.max(0, x) ** contrast;
  return (w * v) / (v + k);
}

/** OKLab: lightness, and color as an angle and a strength, close to how an eye would sort them. */
function toLab(r: number, g: number, b: number): Three {
  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b));
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b));
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b));
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromLab(L: number, a: number, b: number): Three {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** Where skin sits, in degrees: everyone's, deep to fair, is within a few of this. */
const SKIN = 50;

/**
 * How much a color, as it was shot, is somebody's face: 0 to 1. It goes by how strong the color is for its
 * brightness, so deep skin and skin in the shade count the same as fair skin in the light.
 */
function faceOf(L: number, C: number, h: number): number {
  return (1 - smooth(8, 50, Math.abs(turn(SKIN, h)))) * smooth(0.04, 0.12, C / (L + 0.02)) * (1 - smooth(0.13, 0.25, C)) * smooth(0.06, 0.26, L);
}

/** Never under `floor`, without a corner where the two meet. */
const atLeast = (x: number, floor: number) => x + 0.5 * (floor - x + Math.sqrt((floor - x) ** 2 + 0.0002));

/**
 * The look applied to one color, 0 to 1 per channel. Faces are found in the shot first, before anything's
 * done to it. Then it goes back to the light the phone saw, gives the highlights their room back, sets the
 * balance and the curves the way a camera's own color does, and works on hues: strong colors get deeper
 * instead of brighter, and single hues move to where that camera puts them. Faces come out the color they
 * went in, leaned toward healthy, and nobody's skin is crushed or tinted by what the look does to shadows.
 */
export function gradeColor(id: CameraLookId | undefined, rgb: Three): Three {
  const look = cameraLook(id).science;
  if (!look) return rgb;
  const shot = rgb.map((v) => toLight(clamp01(v))) as Three;
  const [L0, A0, B0] = toLab(...shot);
  const h0 = (Math.atan2(B0, A0) * 180) / Math.PI;
  const face = look.mono ? 0 : faceOf(L0, Math.hypot(A0, B0), h0);
  // 1. Light, with the highlights the phone flattened opened back up around the same middle gray.
  const open = (x: number) => (x / (1 - look.open * x)) * (1 - look.open * GRAY);
  const top = open(1);
  const lit = shot.map((x, i) => open(x) * look.balance[i]);
  // 2. What one layer picks up from the others.
  const k = look.bleed;
  const sum = lit[0] + lit[1] + lit[2];
  // 3. A curve for each channel, then the color that lives in the blacks. It's for the room, not for faces.
  const even = (look.black[0] + look.black[1] + look.black[2]) / 3;
  const [r, g, b] = lit.map((x, i) => {
    const y = tone(Math.max(0, x * (1 - 3 * k) + sum * k), top, look.contrast[i], look.middle[i], look.white[i]);
    const lift = look.black[i] + (even - look.black[i]) * face;
    // Down eases into black and never cuts it off, so there's still something in the shadows.
    return lift >= 0 ? y + lift * (1 - y) ** 4 : (y * y) / (y - lift);
  }) as Three;
  if (look.mono) {
    const { mix, paper } = look.mono;
    const y = r * mix[0] + g * mix[1] + b * mix[2];
    return paper.map((t) => clamp01(toScreen(y * t))) as Three;
  }
  // 4. Hue by hue.
  const [L, A, B] = toLab(r, g, b);
  const C = Math.hypot(A, B);
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  let color = look.saturation;
  let shift = 0;
  let lift = 0;
  for (const x of look.hues) {
    const w = near(h, x.at, x.wide);
    color *= 1 + w * x.color;
    shift += w * x.turn;
    lift += w * x.lift * Math.min(1, C / 0.15);
  }
  // A face leans from the hue it was shot at, wherever the curves have taken it since.
  const healthy = h0 + turn(h0, look.skin.hue) * look.skin.pull;
  color += (look.skin.color * (0.5 * look.saturation + 0.5) - color) * face;
  shift += (turn(h, healthy) * 0.85 - shift) * face;
  lift += (look.skin.lift - lift) * face;
  // 5. Colors ease into their ceiling, and the darkest and brightest parts let go of theirs.
  let strong = look.ceiling * Math.tanh((C * color) / look.ceiling);
  strong *= (0.45 + 0.55 * smooth(0.04, 0.28, L)) * (1 - look.bleach * smooth(0.82, 1, L));
  // Skin keeps its color for how deep it is: gray is what makes it look ashy.
  const rich = (Math.hypot(A0, B0) / Math.max(L0, 1e-6)) * 0.9;
  strong += (Math.max(strong, rich * L) - strong) * face;
  let deep = L + lift - look.density * Math.max(0, strong - 0.06) * (1 - face);
  // And it keeps its place: a hard look can bring it down some, never into the background.
  deep += (atLeast(deep, L0 * look.skin.hold) - deep) * face;
  const at = ((h + shift) * Math.PI) / 180;
  const out = fromLab(deep, strong * Math.cos(at), strong * Math.sin(at));
  // 6. Past what a screen can show, it fades toward gray at the same brightness instead of clipping a channel.
  const gray = clamp01(0.2126 * Math.max(0, out[0]) + 0.7152 * Math.max(0, out[1]) + 0.0722 * Math.max(0, out[2]));
  const high = Math.max(...out);
  const low = Math.min(...out);
  const fit = Math.max(0, Math.min(1, high > 1 ? (1 - gray) / Math.max(high - gray, 1e-6) : 1, low < 0 ? gray / Math.max(gray - low, 1e-6) : 1));
  return out.map((x) => clamp01(toScreen(gray + (x - gray) * fit))) as Three;
}

// ---------- The look as a table ----------

/** Steps along each side of the table. */
export const LUT_SIZE = 33;

const baked = new Map<CameraLookId, Uint8Array<ArrayBuffer>>();

/** Bakes a look's table a slice at a time, for a page that can't stop for all of it. Nothing to do when it's baked. */
export function* warmLut(id: CameraLookId): Generator<void> {
  if (baked.has(id)) return;
  const n = LUT_SIZE;
  const table = new Uint8Array(n * n * n * 3);
  let i = 0;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) for (const v of gradeColor(id, [r / (n - 1), g / (n - 1), b / (n - 1)])) table[i++] = Math.round(v * 255);
    yield;
  }
  baked.set(id, table);
}

/** The look as a 3D table, red fastest, three bytes a color. Baked once, the first time it's needed. */
export function lutTable(id: CameraLookId): Uint8Array<ArrayBuffer> {
  Array.from(warmLut(id));
  return baked.get(id)!;
}

/** Puts pixels (four bytes each) through a look, in place: for a still, where there's no compositor. */
export function gradePixels(id: CameraLookId, pixels: Uint8ClampedArray): void {
  if (!cameraLook(id).science) return;
  const table = lutTable(id);
  const n = LUT_SIZE;
  const step = [3, 3 * n, 3 * n * n];
  for (let p = 0; p < pixels.length; p += 4) {
    let at = 0;
    const f = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const x = (pixels[p + c] / 255) * (n - 1);
      const i = Math.min(n - 2, Math.floor(x));
      at += i * step[c];
      f[c] = x - i;
    }
    for (let c = 0; c < 3; c++) {
      let v = 0;
      for (let corner = 0; corner < 8; corner++) {
        const [r, g, b] = [corner & 1, (corner >> 1) & 1, corner >> 2];
        const w = (r ? f[0] : 1 - f[0]) * (g ? f[1] : 1 - f[1]) * (b ? f[2] : 1 - f[2]);
        v += w * table[at + r * step[0] + g * step[1] + b * step[2] + c];
      }
      pixels[p + c] = v;
    }
  }
}

/** A 3D LUT in the .cube format, for ffmpeg's lut3d, DaVinci Resolve, Premiere or Final Cut. */
export function cubeLut(id: CameraLookId, size = LUT_SIZE): string {
  const look = cameraLook(id);
  const lines = [`TITLE "Showtime ${look.name} (inspired by ${look.inspiredBy})"`, `LUT_3D_SIZE ${size}`, 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1'];
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const out = gradeColor(id, [ri / (size - 1), gi / (size - 1), bi / (size - 1)]);
        lines.push(out.map((v) => v.toFixed(6)).join(' '));
      }
    }
  }
  return lines.join('\n') + '\n';
}

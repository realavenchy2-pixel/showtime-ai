import { describe, expect, it } from 'vitest';

import { buildComposition } from '@/media/composition';

import { createProject, setFxPack } from '../actions';
import { CAMERA_LOOKS, cssFilter, gradeColor, gradePixels, lookGrade, lutTable, LUT_SIZE } from '../cameraLooks';
import { FX_PACKS } from '../fx';
import { setCameraLook } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';

// A look has to flatter every face, keep a white wall white, and be the same thing on the card, in the
// player and in the export.

type RGB = [number, number, number];
const LOOKS = CAMERA_LOOKS.filter((l) => l.science);
const COLOR = LOOKS.filter((l) => !l.science!.mono);
const luma = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** The hue of a color in degrees, red at 0. */
const hueOf = ([r, g, b]: RGB) => {
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  return ((mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
};

/** Skin as a phone sees it: deep to fair in even light, then deep skin in the shade, under a lamp and catching the light. */
const FACES: Record<string, RGB> = {
  'very deep': [0.22, 0.14, 0.11],
  deep: [0.33, 0.21, 0.16],
  brown: [0.5, 0.34, 0.26],
  tan: [0.73, 0.54, 0.43],
  fair: [0.9, 0.74, 0.65],
  'deep, in the shade': [0.16, 0.1, 0.08],
  'deep, under a lamp': [0.42, 0.23, 0.12],
  'deep, in the light': [0.62, 0.46, 0.38],
};

describe('every look', () => {
  it.each(LOOKS.map((l) => l.id))('%s goes from dark to light without a step back, and never leaves the screen', (id) => {
    let last = -1;
    for (let i = 0; i <= 64; i++) {
      const out = gradeColor(id, [i / 64, i / 64, i / 64]);
      for (const v of out) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(luma(out)).toBeGreaterThanOrEqual(last - 1e-4);
      last = luma(out);
    }
  });

  it.each(LOOKS.map((l) => l.id))('%s keeps blacks dark, whites bright and gray close to gray', (id) => {
    expect(luma(gradeColor(id, [0.02, 0.02, 0.02]))).toBeLessThan(0.12);
    expect(luma(gradeColor(id, [1, 1, 1]))).toBeGreaterThan(0.9);
    const gray = gradeColor(id, [0.5, 0.5, 0.5]);
    expect(Math.max(...gray) - Math.min(...gray)).toBeLessThan(0.09);
    expect(luma(gray)).toBeGreaterThan(0.4);
    expect(luma(gray)).toBeLessThan(0.58);
  });

  it.each(COLOR.map((l) => l.id))('%s is good to every face', (id) => {
    for (const [who, face] of Object.entries(FACES)) {
      const out = gradeColor(id, face);
      // It comes out the color it went in, give or take: a look that turns shadows blue or pulls the reds must not
      // turn dark skin pink, gray or purple.
      expect(Math.abs(hueOf(out) - hueOf(face)), `${who} on ${id}`).toBeLessThan(7);
      const color = (c: RGB) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
      expect(color(out) / color(face), `${who} on ${id}`).toBeGreaterThan(0.75);
      // And as deep as it went in: a hard look can bring it down some, never into the background, and none bleaches it.
      expect(luma(out) / luma(face), `${who} on ${id}`).toBeGreaterThan(0.68);
      expect(luma(out) / luma(face), `${who} on ${id}`).toBeLessThan(1.14);
    }
  });

  it('keeps something in the shadows: near black is dark, not gone', () => {
    for (const l of LOOKS) expect(luma(gradeColor(l.id, [0.12, 0.12, 0.12])), l.id).toBeGreaterThan(0.02);
  });

  it('has a quick version for the viewfinder', () => {
    for (const l of LOOKS) expect(cssFilter(l.id)).toMatch(/^(grayscale|brightness|contrast)\(/);
    expect(cssFilter('natural')).toBe('none');
  });
});

describe('black and white', () => {
  it('has no color in it, whatever goes in', () => {
    for (const c of [[0.9, 0.1, 0.1], [0.1, 0.2, 0.9], [0.5, 0.34, 0.26]] as RGB[]) {
      const out = gradeColor('doublex', c);
      expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.02);
    }
  });
});

describe('one look everywhere', () => {
  it("a still goes through the table the same as the color it's baked from", () => {
    const colors: RGB[] = [...Object.values(FACES), [0.8, 0.12, 0.1], [0.1, 0.4, 0.25], [0.95, 0.94, 0.9]];
    const pixels = new Uint8ClampedArray(colors.flatMap((c) => [...c.map((v) => Math.round(v * 255)), 255]));
    gradePixels('venice', pixels);
    colors.forEach((c, i) => {
      const want = gradeColor('venice', c.map((v) => Math.round(v * 255) / 255) as RGB);
      want.forEach((v, k) => expect(Math.abs(pixels[i * 4 + k] - v * 255), `color ${i}`).toBeLessThan(5));
      expect(pixels[i * 4 + 3]).toBe(255);
    });
    expect(lutTable('venice')).toHaveLength(LUT_SIZE ** 3 * 3);
    expect(lutTable('venice')).toBe(lutTable('venice'));
  });

  const project = () => createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'] });

  it('a new video starts on the camera the picker shows, and the video gets that look', () => {
    const p = project();
    expect(p.cameraLook).toBe('fx3');
    expect(buildComposition(p, { effects: true })!.look).toBe('fx3');
    expect(buildComposition(setCameraLook(p, 'film500t'), { effects: true })!.look).toBe('film500t');
    // Looking at the raw footage, there's no look on it.
    expect(buildComposition(p, { effects: false })!.look).toBeUndefined();
  });

  it('"No look" is the phone\'s own picture, even with an effects pack on', () => {
    const comp = buildComposition(setFxPack(setCameraLook(project(), 'natural'), 'dark'), { effects: true })!;
    expect(comp.look).toBeUndefined();
    expect(comp.grade).toEqual({ temp: 0, tint: 0, contrast: 0.5, saturation: 0.5, crush: 0, grain: 0, vignette: 0 });
  });

  it("a pack still pushes the color its way, under the camera's look", () => {
    const drill = FX_PACKS.find((x) => x.id === 'drill')!.grade;
    const cold = lookGrade('alexa', drill);
    expect(cold.temp).toBeLessThan(0);
    expect(cold.temp).toBeGreaterThan(drill.temp);
    expect(cold.grain).toBeGreaterThan(lookGrade('alexa').grain);
  });

  it('a video from before camera looks keeps the color it had', () => {
    const old = setFxPack({ ...project(), cameraLook: undefined }, 'drill');
    const comp = buildComposition(old, { effects: true })!;
    expect(comp.look).toBeUndefined();
    expect(comp.grade).toEqual(FX_PACKS.find((x) => x.id === 'drill')!.grade);
  });
});

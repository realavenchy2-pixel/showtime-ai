import { describe, expect, it } from 'vitest';

import { readLight } from '../light';

const picture = (face: number, edges: number, rest = (face + edges) / 2) =>
  Array.from({ length: 24 * 32 }, (_, i) => {
    const [u, v] = [((i % 24) + 0.5) / 24, (Math.floor(i / 24) + 0.5) / 32];
    return Math.abs(u - 0.5) < 0.2 && v > 0.22 && v < 0.62 ? face : u < 0.2 || u > 0.8 || v < 0.16 ? edges : rest;
  });

describe('the light in the picture', () => {
  it('knows a dark room, a window behind them, a lamp in their face, and when it is right', () => {
    expect(readLight(picture(0.08, 0.05), 24)).toBe('dark');
    expect(readLight(picture(0.15, 0.85), 24)).toBe('behind');
    expect(readLight(picture(0.95, 0.4), 24)).toBe('hot');
    expect(readLight(picture(0.5, 0.35), 24)).toBe('good');
  });
  it('never mistakes the person for the light', () => {
    // Dark skin, well lit: in a normal room, against a white wall, and in a moody one.
    expect(readLight(picture(0.24, 0.35), 24)).toBe('good');
    expect(readLight(picture(0.26, 0.7), 24)).toBe('good');
    expect(readLight(picture(0.18, 0.05), 24)).toBe('good');
    expect(readLight(picture(0.62, 0.9), 24)).toBe('good');
  });
  it('says nothing about a picture that is not there yet', () => {
    expect(readLight([], 24)).toBeUndefined();
  });
});

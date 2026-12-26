import { describe, expect, it } from 'vitest';

import { setCameraLook } from '@/engine/production';
import { buildSampleProjects } from '@/engine/sampleProjects';
import type { Project } from '@/engine/types';

import { samePicture } from '../composition';

describe('when the picture is drawn again', () => {
  const [mud, , windy] = buildSampleProjects();

  it('is for anything they can see: the camera, a new part, another length', () => {
    expect(samePicture(windy, setCameraLook({ ...windy, final: { ...windy.final, locked: false } }, 'venice'))).toBe(false);
    expect(samePicture(windy, { ...windy, fills: [] })).toBe(false);
    expect(samePicture(windy, { ...windy, range: { start: 4, end: 20 } })).toBe(false);
    expect(samePicture(windy, { ...windy, skipped: ['broll'] })).toBe(false);
  });

  it("isn't for a message, or a shot that's still on its way", () => {
    const quiet: Project = { ...mud, messages: [] };
    expect(samePicture(mud, quiet)).toBe(true);
    expect(samePicture(mud, { ...mud, shots: mud.shots.map((s) => ({ ...s, progress: 0.5 })) })).toBe(true);
    expect(samePicture(mud, { ...mud, shots: mud.shots.map((s) => ({ ...s, renderUrl: 'https://files.test/shot.mp4' })) })).toBe(false);
  });
});

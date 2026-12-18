import { describe, expect, it } from 'vitest';

import { locationAspect, locationsToMake, retryLocation, setLocationFailed, setLocationImage } from '../production';
import type { Project } from '../types';

function withOption(): Project {
  const ref = { id: 'r1', label: 'Rooftop', source: 'generated' as const, location: true, prompt: 'A rooftop at night' };
  return { formats: ['9:16', '16:9'], looks: { s1: { location: 'custom', prompt: 'x', refs: [ref], options: [ref] } }, library: [] } as unknown as Project;
}

describe('backgrounds', () => {
  it('are made in the video’s main frame', () => {
    expect(locationAspect({ formats: ['9:16', '16:9'] })).toBe('9:16');
    expect(locationAspect({ formats: ['16:9'] })).toBe('16:9');
  });

  it('say when one fails, offer a retry, and never let a late answer replace an image', () => {
    let p = withOption();
    expect(locationsToMake(p)).toHaveLength(1);
    p = setLocationFailed(p, 'r1', 'The image model was busy.');
    expect(p.looks.s1.options?.[0].failed).toBe('The image model was busy.');
    expect(locationsToMake(p)).toHaveLength(0);
    p = retryLocation(p, 'r1');
    expect(locationsToMake(p)).toHaveLength(1);
    p = setLocationImage(p, 'r1', { mediaId: 'm1', remoteUri: 'https://x/1.png' });
    expect(p.looks.s1.refs[0].mediaId).toBe('m1');
    const late = setLocationImage(p, 'r1', { mediaId: 'm2' });
    expect(late.looks.s1.refs[0].mediaId).toBe('m1');
    expect(setLocationFailed(p, 'r1', 'late error').looks.s1.refs[0].failed).toBeUndefined();
  });
});

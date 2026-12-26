import { describe, expect, it } from 'vitest';

import { exportTotal, exportWords, finishedSeconds, sizeCredits } from '../pricing';
import type { Project, Resolution, UpscaleLook } from '../types';

const price = (x: Partial<Parameters<typeof exportWords>[0]>) => ({ video: 0, extras: 0, free: false, paid: false, ...x });

describe("an export's price in words", () => {
  it('never says free next to something due', () => {
    // The free first video at 4K with max detail: the video is free, the export is two credits.
    const words = exportWords(price({ free: true, extras: 2 }), { picked: '4K with max detail' });
    expect(words).toEqual({ button: 'Export, 2 credits', due: '2 credits due', note: 'Your first video is on us. 4K with max detail adds 2 credits.' });
    expect(exportWords(price({ free: true }))).toEqual({ button: 'Export, free', due: 'nothing due', note: 'Your first video is on us.' });
  });

  it('adds the video and the extras into one number', () => {
    const both = price({ video: 0.5, extras: 1 });
    expect(exportTotal(both)).toBe(1.5);
    expect(exportWords(both, { picked: '4K' })).toMatchObject({ button: 'Export, 1½ credits', due: '1½ credits due', note: '4K adds 1 credit.' });
  });

  it('knows a touch-up from the first export, and why one can still cost', () => {
    expect(exportWords(price({ paid: true }), { version: 2 })).toEqual({ button: 'Export v2, free', due: 'nothing due', note: 'Touch-ups are free.' });
    expect(exportWords(price({ paid: true, extras: 1 }), { version: 3, picked: '4K' })).toMatchObject({ button: 'Export v3, 1 credit', note: 'Touch-ups are free. 4K adds 1 credit.' });
    expect(exportWords(price({ paid: true, video: 1 }), { version: 2 })).toMatchObject({ button: 'Export v2, 1 credit', note: '1 credit for the new minutes this version switches.' });
    expect(exportWords(price({ paid: true }))).toMatchObject({ button: 'Export, free', note: 'This video is paid for.' });
  });
});

describe('the bigger sizes, by the finished minute', () => {
  const range = (seconds: number) => ({ start: 0, end: seconds });
  const video = (seconds: number, shapes: number, made: { seconds: number; shapes: number; resolution: Resolution; upscaler?: UpscaleLook }[] = []) =>
    ({
      range: range(seconds),
      exportState: { formats: Array(shapes).fill('9:16') },
      versions: made.map((v) => ({ range: range(v.seconds), formats: Array(v.shapes).fill('9:16'), resolution: v.resolution, upscaler: v.upscaler })),
    }) as unknown as Project;

  it('counts how long it runs, once for every shape', () => {
    expect(finishedSeconds(video(180, 1))).toBe(180);
    expect(finishedSeconds(video(180, 4))).toBe(720);
  });

  it('covers ten minutes with a credit, and three with max detail', () => {
    expect(sizeCredits(video(180, 1))).toEqual({ size: 1, detail: 1 });
    // A snippet in every shape is one credit, a full song in every shape is two.
    expect(sizeCredits(video(30, 4))).toEqual({ size: 1, detail: 1 });
    expect(sizeCredits(video(180, 4))).toEqual({ size: 2, detail: 4 });
    expect(sizeCredits(video(180, 4), 'Premium').size).toBe(0);
  });

  it('remembers what the video has made, and only what was made big', () => {
    const once = { seconds: 180, shapes: 1, resolution: '4K' as const, upscaler: 'detail' as const };
    expect(sizeCredits(video(180, 1, [once]))).toEqual({ size: 0, detail: 1 });
    expect(sizeCredits(video(180, 1, [once, { ...once, upscaler: 'clean' }, { ...once, upscaler: 'clean' }]))).toEqual({ size: 1, detail: 1 });
    expect(sizeCredits(video(180, 1, Array(5).fill({ seconds: 180, shapes: 4, resolution: '1080p' })))).toEqual({ size: 1, detail: 1 });
  });
});

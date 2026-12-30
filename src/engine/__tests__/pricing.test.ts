import { describe, expect, it } from 'vitest';

import { buys, exportTotal, exportWords, finishedSeconds, LOADS, minutesOf, sizePrice, usd } from '../pricing';
import type { Project, Resolution, UpscaleLook } from '../types';

const price = (x: Partial<Parameters<typeof exportWords>[0]>) => ({ video: 0, extras: 0, free: false, paid: false, ...x });

describe("an export's price in words", () => {
  it('never says free next to something due', () => {
    // The free first hook at 4K with max detail: the hook is free, the export isn't.
    const words = exportWords(price({ free: true, extras: 15 }), { picked: '4K with max detail' });
    expect(words).toEqual({ button: 'Export, $15', due: '$15 due', note: 'Your first hook is on us. 4K with max detail adds $15.' });
    expect(exportWords(price({ free: true }))).toEqual({ button: 'Export, free', due: 'nothing due', note: 'Your first hook is on us.' });
  });

  it('adds the video and the extras into one number', () => {
    const both = price({ video: 9, extras: 5 });
    expect(exportTotal(both)).toBe(14);
    expect(exportWords(both, { picked: '4K' })).toMatchObject({ button: 'Export, $14', due: '$14 due', note: '4K adds $5.' });
  });

  it('knows a touch-up from the first export, and why one can still cost', () => {
    expect(exportWords(price({ paid: true }), { version: 2 })).toEqual({ button: 'Export v2, free', due: 'nothing due', note: 'Touch-ups are free.' });
    expect(exportWords(price({ paid: true, extras: 5 }), { version: 3, picked: '4K' })).toMatchObject({ button: 'Export v3, $5', note: 'Touch-ups are free. 4K adds $5.' });
    expect(exportWords(price({ paid: true, video: 10 }), { version: 2 })).toMatchObject({ button: 'Export v2, $10', note: '$10 for what this version adds.' });
    expect(exportWords(price({ paid: true }))).toMatchObject({ button: 'Export, free', note: 'This video is paid for.' });
  });

  it('writes dollars the way a price tag does', () => {
    expect([0, 9, 97.5, 0.1 + 0.2].map(usd)).toEqual(['$0', '$9', '$97.50', '$0.30']);
    expect(LOADS.map((l) => buys(l.gives))).toEqual(['3 hooks, or 1 full video', '6 hooks, or 3 full videos', '13 hooks, or 7 full videos']);
    expect(buys(9)).toBe('1 hook');
  });
});

describe('the bigger sizes, by the finished half minute', () => {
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

  it('is $5 for each, and $10 more with max detail', () => {
    // Half a minute of a song is whole bars, so 32 seconds is still half a minute.
    expect(sizePrice(video(32, 1))).toEqual({ size: 5, detail: 10 });
    expect(sizePrice(video(32, 2))).toEqual({ size: 10, detail: 20 });
    expect(sizePrice(video(180, 1))).toEqual({ size: 30, detail: 60 });
  });

  it('remembers what the video has made, and only what was made big', () => {
    const once = { seconds: 20, shapes: 1, resolution: '4K' as const, upscaler: 'detail' as const };
    expect(sizePrice(video(15, 1, [once]))).toEqual({ size: 0, detail: 0 });
    expect(sizePrice(video(15, 1, [{ ...once, upscaler: 'clean' }]))).toEqual({ size: 0, detail: 10 });
    expect(sizePrice(video(30, 1, [once]))).toEqual({ size: 5, detail: 10 });
    expect(sizePrice(video(30, 1, Array(5).fill({ seconds: 180, shapes: 4, resolution: '1080p' })))).toEqual({ size: 5, detail: 10 });
  });
});

describe('minutes in new places', () => {
  it('gives a part cut to whole bars a few seconds to spare, and never less than one', () => {
    expect([0, 30, 60, 63, 66, 180, 194, 200].map(minutesOf)).toEqual([1, 1, 1, 1, 2, 3, 3, 4]);
  });
});

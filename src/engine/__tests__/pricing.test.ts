import { describe, expect, it } from 'vitest';

import { exportTotal, exportWords } from '../pricing';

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

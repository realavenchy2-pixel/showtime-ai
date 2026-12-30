import { describe, expect, it } from 'vitest';

import { packCuts, unpackCuts, type CutOut } from '../cutPack';

const cuts: CutOut = { from: 0.2, to: 14.6, w: 90, h: 160, t: [0.2, 0.2417, 0.2833], packed: [new Uint8Array([1, 2, 3]), new Uint8Array([]), new Uint8Array([255, 0, 7, 9])], unsure: 0.12, speed: 2.4 };

describe('keeping cutouts next to their take', () => {
  it('comes back the way it went in', () => {
    expect(unpackCuts(packCuts(cuts))).toEqual(cuts);
  });

  it('is nothing when it was cut short, or was never one', () => {
    const whole = packCuts(cuts);
    expect(unpackCuts(whole.slice(0, -2))).toBeUndefined();
    expect(unpackCuts(new Uint8Array([0, 0, 0, 9, 1, 2]))).toBeUndefined();
    expect(unpackCuts(new Uint8Array())).toBeUndefined();
  });
});

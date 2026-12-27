import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cameFromGoogle, leaveForGoogle } from '../googleWay';

describe('to Google and back in one tab', () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    vi.useFakeTimers();
    kept = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes one sign-in for each time this phone left', () => {
    expect(cameFromGoogle()).toBe(false);
    leaveForGoogle();
    vi.advanceTimersByTime(3 * 60 * 1000);
    expect(cameFromGoogle()).toBe(true);
    expect(cameFromGoogle()).toBe(false);
  });

  it("doesn't take one that comes back an hour later, or with nowhere to keep it", () => {
    leaveForGoogle();
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(cameFromGoogle()).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    leaveForGoogle();
    expect(cameFromGoogle()).toBe(false);
  });
});

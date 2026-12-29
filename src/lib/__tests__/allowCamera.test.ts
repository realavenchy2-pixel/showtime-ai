import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fresh = async (state: string | undefined) => {
  vi.resetModules();
  vi.stubGlobal('navigator', state ? { permissions: { query: async () => ({ state }) } } : {});
  return import('../allowCamera');
};

describe('asking for the camera', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says why first, long enough to read, when the browser is about to ask', async () => {
    const { sayWhy, WHY_MS } = await fresh('prompt');
    const said = vi.fn();
    let asked = false;
    void sayWhy(said).then(() => (asked = true));
    await vi.advanceTimersByTimeAsync(WHY_MS - 100);
    expect(said).toHaveBeenCalledTimes(1);
    expect(asked).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(asked).toBe(true);
  });

  it('says nothing and waits for nothing once they have said yes, or no', async () => {
    for (const state of ['granted', 'denied']) {
      const { sayWhy } = await fresh(state);
      const said = vi.fn();
      await sayWhy(said);
      expect(said).not.toHaveBeenCalled();
    }
    // A browser that won't say gets the line, until it's been allowed once on this page.
    const { cameraAllowed, willAsk } = await fresh(undefined);
    expect(await willAsk()).toBe(true);
    cameraAllowed();
    expect(await willAsk()).toBe(false);
  });

  it('knows where every phone hides the switch', async () => {
    const { howToAllow } = await fresh('denied');
    const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    expect(howToAllow(`${ios} Version/26.1 Mobile/15E148 Safari/604.1`)).toMatch(/left of the address.*allow Camera and Microphone/);
    expect(howToAllow(`${ios} CriOS/143.0 Mobile/15E148 Safari/604.1`)).toMatch(/iPhone's Settings, tap Chrome/);
    expect(howToAllow('Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/143.0 Mobile Safari/537.36')).toMatch(/Permissions/);
    expect(howToAllow('Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/143.0 Safari/537.36')).toMatch(/^Click/);
  });
});

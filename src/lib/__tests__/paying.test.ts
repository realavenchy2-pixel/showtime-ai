import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));

const { inApp, keepWayBack, keptWayBack, paywallPath, readWayBack, wayBackLabel } = await import('../paying');

afterEach(() => vi.unstubAllGlobals());

describe('going off to pay and coming back', () => {
  it('lands on what they were doing, and says so', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    const way = { back: '/project/p1/export', doing: 'export' as const };
    expect(paywallPath(way)).toBe('/paywall?back=%2Fproject%2Fp1%2Fexport&doing=export');
    keepWayBack(way);
    expect(keptWayBack()).toEqual(way);
    expect(wayBackLabel(keptWayBack())).toBe('Continue export');
    expect(wayBackLabel({ back: '/project/p1?go=1', doing: 'plan' })).toBe('Continue plan');
    expect(wayBackLabel({ back: '/project/p1' })).toBe('Back to your video');
    keepWayBack({});
    expect(wayBackLabel(keptWayBack())).toBe('Make a video');
  });

  it('only ever goes to a page of this app', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '', undefined, 4]) expect(inApp(bad)).toBeUndefined();
    expect(inApp('/project/p1?go=1')).toBe('/project/p1?go=1');
    expect(readWayBack({ back: '//evil.example', doing: 'export' })).toEqual({});
    expect(readWayBack({ back: '/x', doing: 'nonsense' })).toEqual({ back: '/x' });
  });

  it('is fine with a browser that keeps nothing', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } });
    keepWayBack({ back: '/project/p1' });
    expect(keptWayBack()).toEqual({});
  });
});

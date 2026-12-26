import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));

const { amountToPay, inApp, keepWayBack, keptWayBack, paywallPath, readWayBack, wayBackLabel } = await import('../paying');

afterEach(() => vi.unstubAllGlobals());

describe('going off to pay and coming back', () => {
  it('lands on what they were doing, and says so', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    const way = { back: '/project/p1/export', doing: 'export' as const, due: 9 };
    expect(paywallPath(way)).toBe('/paywall?back=%2Fproject%2Fp1%2Fexport&doing=export&due=9');
    // It comes back off the address as words.
    expect(readWayBack({ back: way.back, doing: 'export', due: '9' })).toEqual(way);
    expect(readWayBack({ back: way.back, due: 'free' })).toEqual({ back: way.back });
    keepWayBack(way);
    expect(keptWayBack()).toEqual(way);
    expect(wayBackLabel(keptWayBack())).toBe('Save my video');
    expect(wayBackLabel({ back: '/project/p1?go=1', doing: 'plan' })).toBe('Back to my plan');
    expect(wayBackLabel({ back: '/project/p1' })).toBe('Back to your video');
    keepWayBack({});
    expect(wayBackLabel(keptWayBack())).toBe('Make a video');
  });

  it('asks for what they are short of, in whole dollars, and never under the least there is', () => {
    expect(amountToPay(9, 0)).toBe(9);
    expect(amountToPay(19, 6)).toBe(13);
    expect(amountToPay(19, 0.5)).toBe(19);
    expect(amountToPay(9, 7)).toBe(5);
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

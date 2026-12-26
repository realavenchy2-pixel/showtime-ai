import { describe, expect, it } from 'vitest';

import { chromeLink, insideApp, onAndroid } from '../insideApp';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe("another app's browser", () => {
  it('knows the ones music gets shared in, and leaves real browsers alone', () => {
    expect(insideApp(`${IPHONE} Mobile/15E148 musical_ly_37.8.0 BytedanceWebview/d8a21c6`)).toBe('TikTok');
    expect(insideApp(`${IPHONE} Mobile/22C152 Instagram 361.0.0.35.82`)).toBe('Instagram');
    expect(insideApp(`${IPHONE} Snapchat/13.18.0.39`)).toBe('Snapchat');
    expect(insideApp(`${IPHONE} [FBAN/FBIOS;FBAV/490.0.0]`)).toBe('Facebook');
    expect(insideApp(`${IPHONE} Version/18.2 Mobile/15E148 Safari/604.1`)).toBeUndefined();
    expect(insideApp('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBeUndefined();
    expect(onAndroid('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe(true);
    expect(onAndroid(IPHONE)).toBe(false);
  });

  it('hands Android the same page in Chrome, with the page itself to fall back on', () => {
    const link = chromeLink('https://www.showtimeai.app/welcome?from=tiktok');
    expect(link).toMatch(/^intent:\/\/www\.showtimeai\.app\/welcome\?from=tiktok#Intent;scheme=https;package=com\.android\.chrome;/);
    expect(link).toContain(encodeURIComponent('https://www.showtimeai.app/welcome?from=tiktok'));
  });
});

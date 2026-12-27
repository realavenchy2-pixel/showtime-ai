// A link tapped in TikTok or Instagram opens in that app's own browser, not in Safari or Chrome. In there
// Google won't sign anyone in, and a song or a take kept in it isn't there when they come back in Safari.
// So the way out is offered on the first screen, before there's anything to lose.
//
// iPhone gives a page no way to open Safari itself (checked December 2026: the old links are blocked), so
// it's a copied link or the app's own menu. Android can hand the page to Chrome.

const agent = () => (typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? ''));

/** The app whose built-in browser this is, if any. */
export function insideApp(ua = agent()): string | undefined {
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) return 'TikTok';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  return undefined;
}

export const onAndroid = (ua = agent()): boolean => /Android/i.test(ua);

/** This page, as a link Android opens in Chrome from anywhere. */
export function chromeLink(href: string): string {
  const url = new URL(href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/** Puts a link, or any words, on the clipboard, the old way too: some of these browsers don't have the new one. */
export async function copyLink(href: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(href);
    return true;
  } catch {
    try {
      const box = document.createElement('textarea');
      box.value = href;
      box.style.position = 'fixed';
      box.style.opacity = '0';
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand('copy');
      box.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

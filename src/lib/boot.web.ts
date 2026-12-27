/** How long the words get to land in their own typeface before the page shows without it. */
const FONTS_MS = 500;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Takes down what the page shows while the app loads (scripts/postbuild-web.mjs): the logo, or the first screen's
 * picture for somebody new. The fonts came with the page, so it's only ever waiting on the drawing.
 */
export function bootOver(): void {
  const show = () => requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.setAttribute('data-on', '')));
  const fonts = wait(0).then(() => document.fonts?.ready);
  void Promise.race([fonts, wait(FONTS_MS)]).then(show, show);
}

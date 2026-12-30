// Players nobody sees: a clip plays in one, and its picture is drawn from there. Phones are picky about those:
//
// - The picture Safari hands over is black unless the player's in the page and inside the screen. So they all
//   are, in a corner, two pixels of nothing.
// - An iPhone that's saving its battery, or that got hot, only lets a player go by itself once a tap has started
//   it. So the taps people make anyway get a few ready, and those get used again and again.

/** How many are kept ready for the next clip. */
const SPARE = 3;

/** Every one there is, and the ones with nothing on them. */
const players = new Set<HTMLVideoElement>();
const spare: HTMLVideoElement[] = [];
/** The ones a tap has started. */
const started = new WeakSet<HTMLVideoElement>();

/** Puts one in the page and on the screen, where nobody sees it. */
export function offstage<T extends HTMLMediaElement>(el: T): T {
  el.setAttribute('playsinline', '');
  Object.assign(el.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' });
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  return el;
}

function make(): HTMLVideoElement {
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  // Older iPhones read this as an attribute, not a property.
  el.setAttribute('muted', '');
  el.preload = 'auto';
  el.crossOrigin = 'anonymous';
  el.tabIndex = -1;
  players.add(el);
  return offstage(el);
}

/** A silent player with this file on it. It goes back with `doneWith`. */
export function playerFor(url: string): HTMLVideoElement {
  const el = spare.pop() ?? make();
  el.playbackRate = 1;
  el.src = url;
  return el;
}

/** Takes the file off a player and keeps it for the next one. */
export function doneWith(el: HTMLVideoElement): void {
  el.pause();
  el.onloadeddata = el.onloadedmetadata = el.onseeked = el.onerror = null;
  el.removeAttribute('src');
  el.load();
  if (!players.has(el) || spare.includes(el)) return;
  if (spare.length < SPARE) {
    spare.push(el);
    return;
  }
  players.delete(el);
  el.remove();
}

function start(el: HTMLVideoElement): void {
  if (started.has(el) || !el.paused) return;
  started.add(el);
  const going = el.play();
  el.pause();
  // Stopped right away is how it's meant to end. Told no is the only thing that means it isn't ready.
  going?.catch((err: DOMException) => {
    if (err?.name === 'NotAllowedError') started.delete(el);
  });
}

/** Has every tap from now on get the players ready. Returns how to stop. */
export function readyOnTaps(): () => void {
  const tapped = () => {
    while (spare.length < SPARE && players.size < SPARE) spare.push(make());
    players.forEach(start);
  };
  const on = ['click', 'touchend'] as const;
  on.forEach((type) => document.addEventListener(type, tapped, { capture: true, passive: true }));
  return () => on.forEach((type) => document.removeEventListener(type, tapped, { capture: true }));
}

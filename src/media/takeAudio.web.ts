import { primeElement } from './audio.web';

// The player the recorder plays the song on. One for the whole visit: phones only let a player start by
// itself if it was first touched by a tap, and when the director starts a take by voice there's no tap.
// Calling the director is one, so the player is readied then.

let player: HTMLAudioElement | undefined;

export function takePlayer(): HTMLAudioElement {
  if (!player) {
    player = new Audio();
    player.preload = 'auto';
  }
  return player;
}

let turn = 0;

/**
 * The player, for one screen to use. `release` takes the song off it, unless another screen has picked it up since:
 * the recorder is still going away when the finished video starts playing on it.
 */
export function holdTakePlayer(): { el: HTMLAudioElement; release: () => void } {
  const mine = (turn += 1);
  const el = takePlayer();
  return {
    el,
    release: () => {
      if (mine !== turn) return;
      el.pause();
      el.removeAttribute('src');
      el.load();
    },
  };
}

/** Call from a tap. Leaves a player that's already in use alone. */
export function readyTakePlayer(): void {
  const el = takePlayer();
  if (el.getAttribute('src')) return;
  primeElement(el);
  // There's no song on it yet, and it shouldn't start by itself once there is.
  el.pause();
}

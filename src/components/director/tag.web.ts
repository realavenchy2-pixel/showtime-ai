import { Asset } from 'expo-asset';

import { stopSample } from './sample';

// Pick Cody and his tag plays. Nothing on screen says so.

const TAGS: Record<string, number> = {
  cody: require('../../../assets/sounds/cody.mp3'),
};

let player: HTMLAudioElement | undefined;

/** Call from the tap that picked them, by name. Most don't have one. */
export function playTag(who: string): void {
  const tag = TAGS[who.trim().toLowerCase()];
  player?.pause();
  player = undefined;
  if (!tag) return;
  stopSample();
  try {
    player = new Audio(Asset.fromModule(tag).uri);
    void player.play().catch(() => {});
  } catch {
    // Sound is a nicety; never block the pick.
  }
}

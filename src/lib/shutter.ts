import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

const players: Partial<Record<'dial' | 'shutter', AudioPlayer>> = {};

function play(name: 'dial' | 'shutter', source: number): void {
  try {
    const player = (players[name] ??= createAudioPlayer(source));
    void player.seekTo(0);
    player.play();
  } catch {
    // Sound is a nicety; never block the pick.
  }
}

/** Gets them ready while the picker's opening. The players load themselves here. */
export function warmCameraSounds(): void {}

/** One stop on the dial: a camera going by. */
export const playDial = (): void => play('dial', require('../../assets/sounds/dial.wav'));

/** The shutter: this is the camera. */
export const playShutter = (): void => play('shutter', require('../../assets/sounds/shutter.wav'));

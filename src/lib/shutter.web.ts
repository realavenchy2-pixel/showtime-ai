import { Asset } from 'expo-asset';

import { audioContext } from '@/media/audio.web';

// The camera picker's sounds. They're decoded ahead of time and played on the audio clock, so a click lands
// when its camera does however fast they scroll, and one can start while the last is still ringing.

const FILES = { dial: require('../../assets/sounds/dial.wav'), shutter: require('../../assets/sounds/shutter.wav') };
type Sound = keyof typeof FILES;

const ready = new Map<Sound, Promise<AudioBuffer | undefined>>();

function load(name: Sound): Promise<AudioBuffer | undefined> {
  const has = ready.get(name);
  if (has) return has;
  const got = fetch(Asset.fromModule(FILES[name]).uri)
    .then((r) => r.arrayBuffer())
    .then((data) => audioContext().decodeAudioData(data))
    .catch(() => {
      // Another go next time.
      ready.delete(name);
      return undefined;
    });
  ready.set(name, got);
  return got;
}

async function play(name: Sound, loud: number, wander = 0): Promise<void> {
  try {
    const ac = audioContext();
    const buffer = await load(name);
    // The browser wants a tap before it plays anything. Until then it's quiet, not late.
    if (!buffer || ac.state !== 'running') return;
    const node = ac.createBufferSource();
    node.buffer = buffer;
    // No two stops on a real dial sound quite the same.
    node.playbackRate.value = 1 + (Math.random() - 0.5) * wander;
    const level = ac.createGain();
    level.gain.value = loud;
    node.connect(level).connect(ac.destination);
    node.start();
  } catch {
    // Sound is a nicety; never block the pick.
  }
}

/** Phones only let sound start from a touch, and turning the dial isn't one: the first touch anywhere does it. */
function wake(): void {
  if (audioContext().state === 'running') for (const e of TOUCHES) document.removeEventListener(e, wake, true);
}
const TOUCHES = ['pointerdown', 'touchend', 'click'] as const;

/** Gets them ready while the picker's opening. */
export function warmCameraSounds(): void {
  void load('dial');
  void load('shutter');
  if (audioContext().state !== 'running') for (const e of TOUCHES) document.addEventListener(e, wake, true);
}

/** One stop on the dial: a camera going by. */
export const playDial = (): void => void play('dial', 0.5, 0.16);

/** The shutter: this is the camera. */
export const playShutter = (): void => void play('shutter', 0.7, 0.04);

import { audioContext } from '@/media/audio.web';

/** Two soft notes, a fifth apart: clear over a room, gone in a second. Made here, so there's no file to load. */
export function chime(): void {
  try {
    const ac = audioContext();
    if (ac.state !== 'running') return;
    const at = ac.currentTime + 0.02;
    [
      { hz: 783.99, when: 0 },
      { hz: 1174.66, when: 0.14 },
    ].forEach(({ hz, when }) => {
      for (const [k, level] of [
        [1, 0.22],
        [2, 0.05],
      ]) {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.frequency.value = hz * k;
        gain.gain.setValueAtTime(0.0001, at + when);
        gain.gain.exponentialRampToValueAtTime(level, at + when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + when + 0.9);
        osc.connect(gain).connect(ac.destination);
        osc.start(at + when);
        osc.stop(at + when + 1);
      }
    });
  } catch {
    // The banner says it too.
  }
}

const supported = () => typeof window !== 'undefined' && 'Notification' in window;

/** This browser can also notify them outside the page, and hasn't been asked yet. */
export function canAskToNotify(): boolean {
  return supported() && Notification.permission === 'default';
}

/** Call from a tap. */
export async function askToNotify(): Promise<boolean> {
  if (!supported()) return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Tells them outside the page, when they said that's okay and they're not looking at it. */
export function notifyOutside(title: string, onOpen: () => void): void {
  if (!supported() || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    const note = new Notification(title, { tag: 'showtime' });
    note.onclick = () => {
      window.focus();
      onOpen();
      note.close();
    };
  } catch {
    // Some phones only take these from an installed app. The banner's waiting when they come back.
  }
}

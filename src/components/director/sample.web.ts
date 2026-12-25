import { create } from 'zustand';

// A few seconds of a director's voice. One plays at a time, whichever button started it.

export const canHear = true;

const usePlaying = create<{ url?: string }>(() => ({}));
let audio: HTMLAudioElement | undefined;

export function stopSample(): void {
  const el = audio;
  audio = undefined;
  el?.pause();
  if (usePlaying.getState().url) usePlaying.setState({ url: undefined });
}

/** Plays it from the top, or stops it if it's the one playing. Call it from a tap. */
export function toggleSample(url: string): void {
  const was = usePlaying.getState().url;
  stopSample();
  if (was === url) return;
  const el = new Audio(url);
  audio = el;
  const over = () => {
    if (audio === el) stopSample();
  };
  el.onended = over;
  el.onerror = over;
  usePlaying.setState({ url });
  void el.play().catch(over);
}

export function useSample(): string | undefined {
  return usePlaying((s) => s.url);
}

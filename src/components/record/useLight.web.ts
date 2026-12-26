import { useEffect, useState, type RefObject } from 'react';

import { readLight, type Light } from '@/engine/light';

const [COLUMNS, ROWS] = [24, 32];
const EVERY_MS = 700;

/** What the light on the artist is doing, a few looks a second, on this device. It changes its mind only when it's seen the same thing twice. */
export function useLight(video: RefObject<HTMLVideoElement | null>, on: boolean): Light | undefined {
  const [light, setLight] = useState<Light>();
  useEffect(() => {
    if (!on) return;
    const canvas = document.createElement('canvas');
    canvas.width = COLUMNS;
    canvas.height = ROWS;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    let last: Light | undefined;
    const look = () => {
      const el = video.current;
      if (!el?.videoWidth || document.hidden) return;
      try {
        g.drawImage(el, 0, 0, COLUMNS, ROWS);
        const { data } = g.getImageData(0, 0, COLUMNS, ROWS);
        const luma = Array.from({ length: COLUMNS * ROWS }, (_, i) => (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255);
        const now = readLight(luma, COLUMNS);
        if (now && now === last) setLight(now);
        last = now;
      } catch {
        // The picture isn't there to read right now.
      }
    };
    const timer = setInterval(look, EVERY_MS);
    return () => clearInterval(timer);
  }, [on, video]);
  return light;
}

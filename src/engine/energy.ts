import type { Song } from './types';

/** How hard the song hits in a stretch, 0 to 1, next to the loudest part of it. */
export function energyIn(song: Song, start: number, end: number): number {
  const peaks = song.peaks ?? [];
  if (!peaks.length) return 0.6;
  const per = song.durationSec / peaks.length;
  const mean = (from: number, to: number) => {
    const part = peaks.slice(Math.max(0, Math.floor(from / per)), Math.max(1, Math.ceil(to / per)));
    return part.length ? part.reduce((a, b) => a + b, 0) / part.length : 0;
  };
  let top = 1e-6;
  for (let t = 0; t + 2 <= song.durationSec; t += 2) top = Math.max(top, mean(t, t + 2));
  return Math.round(Math.min(1, mean(start, end) / top) * 100) / 100;
}

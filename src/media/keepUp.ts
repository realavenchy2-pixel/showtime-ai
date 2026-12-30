/**
 * The speed that gets a picture that's this many seconds ahead of the song, or behind it, back on it. Jumping drops
 * frames, and nobody sees a face go a fifth faster for half a second. It goes in steps, and within a frame it's left
 * alone: an iPhone can hiccup every time it's told a new speed.
 */
export const keepUp = (drift: number): number => (Math.abs(drift) < 0.03 ? 1 : Math.max(0.82, Math.min(1.2, 1 - Math.round(drift * 30) * 0.06)));

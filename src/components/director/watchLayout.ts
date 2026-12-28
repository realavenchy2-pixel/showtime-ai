export interface WatchLayout {
  video: { width: number; height: number };
  face: { width: number; height: number };
  /** The director goes next to the video instead of under it. */
  beside: boolean;
  /** So little room that the video's name goes, and what the director says takes its place. */
  tight: boolean;
}

/** The least of the director that still reads as somebody watching with you. */
const LEAST_FACE = 64;
const WIDE = 16 / 9;
const TALL = 9 / 16;

/**
 * Where the video and the director go in the room between the name at the top of the call and the plan at the
 * bottom of it. A wide video takes the whole width with the director under it. An upright one stands on the
 * left with the director next to it. On a computer they're always side by side. `edge` is what's kept clear at
 * the sides, and `gap` what's between the two.
 */
export function watchLayout(room: { width: number; height: number }, { desk, tall, edge, gap }: { desk: boolean; tall: boolean; edge: number; gap: number }): WatchLayout {
  const inside = room.width - edge * 2 - gap;
  if (desk) {
    const face = { width: 240, height: Math.min(300, room.height * 0.62) };
    const width = tall ? Math.min(room.height * TALL, inside * 0.4) : Math.min(inside * 0.7, room.height * WIDE);
    return { video: { width, height: tall ? width / TALL : width / WIDE }, face, beside: true, tight: false };
  }
  if (tall) {
    const height = Math.min(room.height, (inside * 0.56) / TALL);
    const width = inside - height * TALL;
    // Under the face: the video's name, and two lines of what's being said.
    return { video: { width: height * TALL, height }, face: { width, height: Math.max(LEAST_FACE, Math.min(width * 1.3, height - 124)) }, beside: true, tight: false };
  }
  // The black bars of a player that's short on height are better than no director.
  const height = Math.min(room.width / WIDE, Math.max(120, room.height - LEAST_FACE - gap));
  const left = Math.max(LEAST_FACE, room.height - height - gap);
  const width = Math.min(left * 0.8, room.width * 0.48);
  return { video: { width: room.width, height }, face: { width, height: Math.min(left, width * 1.4) }, beside: false, tight: left < 96 };
}

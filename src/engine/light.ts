// What the light in the picture is doing, from how bright each part of it is. It runs on the device while the
// artist gets set, so there's somebody to say "turn toward the window" even before the director's on the line.

export type Light = 'dark' | 'behind' | 'hot' | 'good';

// It reads the room, not the person: skin runs from very dark to very light, and all of it is well lit when the
// light is right. So a room is only dark when everything in it is, and light is only behind somebody when it's
// blown out around them. When it isn't sure it says nothing's wrong.
const DARK_ROOM = 0.16;
const BLOWN = 0.72;
const LOST = 0.22;
const HOT = 0.88;

/**
 * `luma`: brightness from 0 to 1, row by row, `columns` across. The person is taken to be in the middle of the
 * picture, a little above center, which is where anybody filming themselves ends up.
 */
export function readLight(luma: ArrayLike<number>, columns: number): Light | undefined {
  const rows = Math.floor(luma.length / columns);
  if (columns < 6 || rows < 6) return undefined;
  let [inside, n, around, m] = [0, 0, 0, 0];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const [u, v] = [(x + 0.5) / columns, (y + 0.5) / rows];
      const value = luma[y * columns + x];
      if (Math.abs(u - 0.5) < 0.2 && v > 0.22 && v < 0.62) {
        inside += value;
        n++;
      } else if (u < 0.2 || u > 0.8 || v < 0.16) {
        around += value;
        m++;
      }
    }
  }
  const [face, edges] = [inside / n, around / m];
  if (edges > BLOWN && face < LOST) return 'behind';
  if (face < DARK_ROOM && edges < DARK_ROOM * 1.25) return 'dark';
  return face > HOT ? 'hot' : 'good';
}

/** The one thing to do about it, the way a director says it. */
export const LIGHT_LINE: Record<Light, string> = {
  dark: "It's dark in there. Find a window or a lamp and turn so it lands on your face.",
  behind: "The light's behind you. Turn around and put it on your face.",
  hot: "That light's too strong. Take a step back from it.",
  good: "Light's good. One take, all the way through. Hit it when you're ready.",
};

/** The same as the end of a sentence: the one mark to hit before a hook. */
export const LIGHT_MARK: Record<Light, string> = {
  dark: 'turn until a window or a lamp lands on your face.',
  behind: "turn around, the light's behind you.",
  hot: 'take one step back from that light.',
  good: 'phone at eye level, light on your face.',
};

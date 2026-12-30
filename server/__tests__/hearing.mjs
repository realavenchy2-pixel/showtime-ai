// A made-up hearing: nothing at every moment, except the sounds named, at the steps named (25 of them a second).

const LETTERS = [..." 'abcdefghijklmnopqrstuvwxyz"];

/** @param {Record<string, number[]>} at A sound (" run", with the space a word starts with) and the steps it's heard at. */
export function hearing(steps, at) {
  const sounds = ['', ...new Set([...Object.keys(at), ...LETTERS]), ''];
  const kinds = sounds.length;
  const heard = new Float32Array(steps * kinds).fill(-9);
  for (let t = 0; t < steps; t++) heard[(t + 1) * kinds - 1] = -0.05;
  for (const [sound, when] of Object.entries(at))
    for (const t of when) {
      heard[t * kinds + sounds.indexOf(sound)] = -0.05;
      heard[(t + 1) * kinds - 1] = -5;
    }
  return { heard, steps, sounds };
}

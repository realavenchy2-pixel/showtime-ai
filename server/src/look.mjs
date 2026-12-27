// The finished frame, for switching a take by hand: one frame of the artist's own take, with the new place, the
// band and the light already in it. The switch follows it for everything around them, and every piece of the
// take gets the same one, so the room and the band never change between two pieces.

const text = (x, max) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const HOLDS = {
  mic: 'The microphone in their hand stays exactly as it is: the same mic, the same grip.',
  standIn: 'What they hold in their hand becomes a real handheld wired vocal microphone with a black metal grille and a plain white square mic flag with nothing printed on it, in the same hand, at the same angle, its cable hanging down.',
  nothing: 'Their hands stay exactly as they are, holding nothing.',
};

/** @param {{ words: string, held?: string, aspect?: string }} input */
export function lookPrompt(input) {
  return [
    `Edit this photo. It is one frame of a phone video of an artist performing, ${input.aspect === '16:9' ? 'wide 16:9' : 'tall 9:16'}, and it stays a real photograph.`,
    'The artist does not change at all: the same face, skin tone, hair, build, clothes, jewelry, tattoos, expression, pose, hands and feet, at exactly the same size and place in the picture.',
    HOLDS[input.held] ?? HOLDS.mic,
    `Everything around them is replaced: ${text(input.words, 1600)}`,
    'Anyone else in the photo is gone unless the new place says so. The light on the artist comes from the new place, with a real shadow under their feet.',
    'The same camera: the same height, lens, distance and level horizon. The floor meets their shoes. Nobody stands between them and the camera, and nothing covers them.',
    'Real people, real skin, real instruments with the right number of strings and keys. Everybody is a grown adult. No drawing, no illustration, no text, no logos, no watermark.',
  ].join('\n');
}

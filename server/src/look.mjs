// The finished frame, for switching a take by hand: one frame of the artist's own take, with the new place, the
// band and the light already in it. The switch follows it for everything around them, and every piece of the
// take gets the same one, so the room and the band never change between two pieces.

const text = (x, max) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const HOLDS = {
  mic: 'The microphone in their hand stays exactly as it is: the same mic, the same grip.',
  standIn: 'What they hold in their hand becomes a real handheld wired vocal microphone with a black metal grille and a plain white square mic flag with nothing printed on it, in the same hand, at the same angle, its cable hanging down.',
  nothing: 'Their hands stay exactly as they are, holding nothing.',
};

/**
 * @param {{ words: string, held?: string, aspect?: string }} input
 * @param {boolean} [room] There's a second picture: the place with the band in it, the same one for every take.
 */
export function lookPrompt(input, room = false) {
  return [
    `${room ? 'You get two pictures. Edit the first one. It' : 'Edit this photo. It'} is one frame of a phone video of an artist performing, ${input.aspect === '16:9' ? 'wide 16:9' : 'tall 9:16'}, and it stays a real photograph.`,
    'The artist does not change at all: the same face, skin tone, hair, build, clothes, jewelry, tattoos, expression, pose, hands and feet, at exactly the same size and place in the picture.',
    HOLDS[input.held] ?? HOLDS.mic,
    room
      ? `Everything around them is replaced with the place in the second picture: the same room, the same lamps, the same players in the same clothes on the same instruments, each in the same spot in that room. Seen from where the first photo was taken: closer to the artist, less of the room shows and it is softer; further back, more of it does. In words, the place is: ${text(input.words, 1600)}`
      : `Everything around them is replaced: ${text(input.words, 1600)}`,
    `Anyone else in the ${room ? 'first photo' : 'photo'} is gone unless the new place says so. The light on the artist comes from the new place, with a real shadow under their feet.`,
    'The same camera: the same height, lens, distance and level horizon. The floor meets their shoes. Nobody stands between them and the camera, and nothing covers them.',
    'Real people, real skin, real instruments with the right number of strings and keys. Everybody is a grown adult. No drawing, no illustration, no text, no logos, no watermark.',
  ].join('\n');
}

/**
 * The room with the band in it and nobody at the mic. It's the one picture every finished frame and every close-up of
 * the band is made from, so the room and the players are the same in all of them.
 * @param {{ words: string, aspect?: string }} input
 */
export function roomPrompt(input) {
  return [
    `One real photograph, ${input.aspect === '16:9' ? 'wide 16:9' : 'tall 9:16'}: a live session, a second before the artist steps up. The band is playing already.`,
    `The place: ${text(input.words, 1600)}`,
    'Nobody is at the front. Where the artist will stand, in the middle and closest to the camera, there is a clear patch of empty floor: no person, no mic stand, no chair.',
    'The camera is at chest height, a few steps back, with a 35mm look: you see the players around that empty spot from head to toe, the floor under them and what is on the walls.',
    'The empty spot is lit, soft and warm, from beside the camera. The players behind it are about two stops darker and a little soft, with the lamps of the room catching metal and wood on their instruments.',
    'The players look at each other or at their hands, mid-song, never at the camera. Each one is a different grown adult with their own face, build and everyday clothes. Real hands on real instruments with the right number of strings, keys and drums.',
    'A photograph of a real place, a bit of grain, true colors. No drawing, no illustration, no text, no logos, no signs, no watermark.',
  ].join('\n');
}

/**
 * A close-up of one of the players, playing the artist's own song: the words that go with the room (the first picture)
 * and that part of the song (the first sound).
 * @param {{ prompt: string, seconds: number, bpm?: number, beats?: { t: number, one?: boolean }[] }} input
 */
export function handsPrompt(input) {
  const beats = (Array.isArray(input.beats) ? input.beats : []).filter((b) => Number(b?.t) >= 0).slice(0, 80);
  const at = (list) => list.map((b) => Number(b.t).toFixed(2)).join(', ');
  const ones = beats.filter((b) => b.one);
  const bpm = Number(input.bpm) > 0 ? Math.round(Number(input.bpm) * 10) / 10 : undefined;
  return [
    'Image 1 is a room with a live band in it. Audio 1 is the song they are playing right now.',
    `One continuous shot, ${input.seconds} seconds, no cuts. ${text(input.prompt, 900).replace(/([^.!?])$/, '$1.')} It is the player from Image 1: the same arms, sleeves, skin and instrument, in the same room under the same light, the rest of it out of focus behind.`,
    `They play Audio 1 live, from its first moment to its last, at its own speed. Every hit, pluck and chord you see lands at the moment it is heard in Audio 1.${bpm ? ` It is ${bpm} beats a minute.` : ''}${beats.length ? ` The beat falls at ${at(beats)} seconds${ones.length ? `, and the first beat of each bar, the hardest one, at ${at(ones)}` : ''}.` : ''}`,
    'Handheld and close, shallow focus, the camera drifting a little with the beat. Real speed the whole way: no slow motion, no speeding up, no freeze.',
    'Real hands with five fingers each. A real instrument that stays the same from start to finish. No faces, nobody looks at the camera, no text, no logos.',
    'Sound: Audio 1 as the soundtrack from the first frame, unchanged, and nothing else.',
  ].join('\n');
}

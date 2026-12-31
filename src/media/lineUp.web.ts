import type { PartName } from '@/engine/parts';
import type { Song } from '@/engine/types';

import { ENV_RATE, envelopes } from './analyze';
import { decodeMono, songOnsets } from './audio.web';
import { partSound } from './parts.web';
import { alignTake } from './sync';

// A close-up of the band is made with a part of the song playing in it, and comes back with that sound on it. What
// it plays says where it really starts: the same ear that lines a take up with the song lines this up too.

/** How far off it can be and still be that part: any more, and it's playing something else. */
const RADIUS_SEC = 0.8;

/** What one part of the song does, laid where it is in it. Undefined when it wasn't taken apart. */
async function hitsOf(song: Song, part: PartName): Promise<Float32Array | undefined> {
  const { parts } = song;
  const sound = parts && (await partSound(song, part, parts.from, parts.to));
  if (!sound) return undefined;
  const { onset } = envelopes(sound.mono, sound.sampleRate);
  const all = new Float32Array(Math.ceil(song.durationSec * ENV_RATE) + 1);
  all.set(onset.subarray(0, Math.max(0, all.length - Math.round(parts.from * ENV_RATE))), Math.round(parts.from * ENV_RATE));
  return all;
}

const partOnsets = (song: Song, part: PartName): Promise<Float32Array> | undefined => (song.parts ? hitsOf(song, part).then((env) => env ?? songOnsets(song)) : undefined);

/** The second of the song its first frame is on, near `around`. Nothing when it isn't playing the song. */
export async function lineUp(clip: Blob, song: Song, around: number, part?: PartName): Promise<number | undefined> {
  try {
    const [songEnv, heard] = await Promise.all([(part && partOnsets(song, part)) ?? songOnsets(song), clip.arrayBuffer().then(decodeMono)]);
    if (!songEnv.length) return undefined;
    const found = alignTake(songEnv, envelopes(heard.mono, heard.sampleRate).onset, ENV_RATE, { centerSec: around, radiusSec: RADIUS_SEC });
    return found.locked ? found.offsetSec : undefined;
  } catch {
    // It came back without a sound, or with one this browser can't read.
    return undefined;
  }
}

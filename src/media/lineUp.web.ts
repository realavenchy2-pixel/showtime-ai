import type { Song } from '@/engine/types';

import { envelopes } from './analyze';
import { decodeMono, songOnsets } from './audio.web';
import { alignTake } from './sync';

// A close-up of the band is made with a part of the song playing in it, and comes back with that sound on it. What
// it plays says where it really starts: the same ear that lines a take up with the song lines this up too.

/** How far off it can be and still be that part: any more, and it's playing something else. */
const RADIUS_SEC = 0.8;

/** The second of the song its first frame is on, near `around`. Nothing when it isn't playing the song. */
export async function lineUp(clip: Blob, song: Song, around: number): Promise<number | undefined> {
  try {
    const [songEnv, heard] = await Promise.all([songOnsets(song), clip.arrayBuffer().then(decodeMono)]);
    if (!songEnv.length) return undefined;
    const found = alignTake(songEnv, envelopes(heard.mono, heard.sampleRate).onset, 100, { centerSec: around, radiusSec: RADIUS_SEC });
    return found.locked ? found.offsetSec : undefined;
  } catch {
    // It came back without a sound, or with one this browser can't read.
    return undefined;
  }
}

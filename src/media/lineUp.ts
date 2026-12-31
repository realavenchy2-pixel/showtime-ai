import type { PartName } from '@/engine/parts';
import type { Song } from '@/engine/types';

// Where in the song a clip that was played to it begins, by its own sound. The web app listens (lineUp.web.ts); the
// phone app doesn't yet, so there it's taken at its word.

export async function lineUp(_clip: Blob, _song: Song, _around: number, _part?: PartName): Promise<number | undefined> {
  return undefined;
}

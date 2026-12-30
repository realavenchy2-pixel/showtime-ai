import type { Song } from '@/engine/types';

import { demoAudioUrl, mediaUrl } from './library';

// Phone build: songs play from their file. Mapping the beat from audio runs in the web app
// (and later on the studio server); here the artist taps the tempo in.

export async function songUrl(song: Song): Promise<string | undefined> {
  if (!song.audioId) return undefined;
  return song.source === 'demo' ? demoAudioUrl(song.audioId) : mediaUrl(song.audioId);
}

/** Finding the beat again runs in the web app too. */
export async function mapAgain(_song: Song): Promise<Pick<Song, 'bpm' | 'downbeatSec'> | undefined> {
  return undefined;
}

/** So does making one small enough to send. */
export async function songToSend(_song: Song): Promise<Blob | undefined> {
  return undefined;
}

/** So does cutting a part out of one. */
export async function cutPart(_song: Song, _from: number, _to: number): Promise<Blob | undefined> {
  return undefined;
}

export async function songPeaks(song: Song): Promise<number[]> {
  return song.peaks ?? [];
}

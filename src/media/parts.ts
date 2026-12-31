import type { PartName } from '@/engine/parts';
import type { Project, Song } from '@/engine/types';

// One part of a song that was taken apart. See parts.web.ts.

export interface PartSound {
  mono: Float32Array;
  sampleRate: number;
}

export async function partSound(_song: Song, _which: PartName, _from: number, _to: number): Promise<PartSound | undefined> {
  return undefined;
}

export async function cutOf(_song: Song, _which: PartName, _from: number, _to: number): Promise<Blob | undefined> {
  return undefined;
}

export async function toTakeApart(_p: Pick<Project, 'song'>, _from: number, _to: number): Promise<Blob | undefined> {
  return undefined;
}

export async function beatUnder(_song: Song, _start: number, _seconds: number, _opts?: { any?: boolean }): Promise<AudioBuffer | undefined> {
  return undefined;
}

export async function beatWav(_song: Song, _from: number, _to: number): Promise<Blob | undefined> {
  return undefined;
}

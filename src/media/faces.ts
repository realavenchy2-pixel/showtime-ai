import type { FaceSeen } from '@/engine/types';

/** A small picture of one moment of a take, to look for their face in after. */
export interface Glance {
  /** Seconds into the file. */
  t: number;
  w: number;
  h: number;
  pixels: Uint8ClampedArray;
}

// Finding a face in footage is on the web for now: a phone app would use the phone's own.

export function readyToLook(): void {}

export async function facesFrom(_glances: Glance[]): Promise<FaceSeen[] | undefined> {
  return undefined;
}

export async function facesIn(_blob: Blob, _from: number, _to: number): Promise<FaceSeen[] | undefined> {
  return undefined;
}

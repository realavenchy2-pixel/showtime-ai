import type { FaceSeen } from '@/engine/types';

/** Finding a face in footage is on the web for now: a phone app would use the phone's own. */
export async function facesIn(_blob: Blob, _from: number, _to: number): Promise<FaceSeen[] | undefined> {
  return undefined;
}

export function readyToLook(): void {}

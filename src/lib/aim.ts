import { create } from 'zustand';

import { setFaces } from '@/engine/angles';
import { useApp } from '@/engine/store';
import type { FaceSeen } from '@/engine/types';
import { facesIn } from '@/media/faces';
import { mediaBlob } from '@/media/library';

// Close-ups on a take land on their face, wherever they move to. It's found on this device, before anybody's signed
// in, and no picture of them goes anywhere for it.

/** Takes being looked through right now. */
const useLooking = create<{ takes: Record<string, true> }>(() => ({ takes: {} }));

/** Looks through a take, once. `found`: a recorder that kept its own small pictures is already on it. */
export async function aimTake(projectId: string, takeId: string, found?: Promise<FaceSeen[] | undefined>): Promise<void> {
  const take = useApp.getState().projects[projectId]?.takes.find((t) => t.id === takeId);
  if (!take?.mediaId || take.faces || useLooking.getState().takes[takeId]) return;
  useLooking.setState((s) => ({ takes: { ...s.takes, [takeId]: true } }));
  const inFile = async (mediaId: string) => {
    const blob = await mediaBlob(mediaId);
    return blob && facesIn(blob, take.mediaOffsetSec, take.mediaOffsetSec + (take.end - take.start));
  };
  try {
    const faces = (await found) ?? (await inFile(take.mediaId));
    if (faces) useApp.getState().apply(projectId, (p) => setFaces(p, takeId, faces));
  } catch {
    // The close-ups go to where people usually stand.
  } finally {
    useLooking.setState((s) => {
      const { [takeId]: _, ...takes } = s.takes;
      return { takes };
    });
  }
}

/** Every take nobody's looked through yet, one after the other: clips from the camera roll, or one a crash gave back. */
export async function aimAll(projectId: string): Promise<void> {
  for (const t of useApp.getState().projects[projectId]?.takes ?? []) await aimTake(projectId, t.id);
}

/** Whether any of these takes is still being looked through. */
export const useAiming = (takeIds: string[]): boolean => useLooking((s) => takeIds.some((id) => s.takes[id]));

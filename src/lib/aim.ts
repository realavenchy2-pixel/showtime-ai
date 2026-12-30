import { create } from 'zustand';

import { setFaces } from '@/engine/angles';
import { useApp } from '@/engine/store';
import { facesIn } from '@/media/faces';
import { mediaBlob } from '@/media/library';

// Close-ups on a take land on their face, wherever they move to. It's found on this device as the take lands, before
// anybody's signed in, and no picture of them goes anywhere for it.

/** Takes being looked through right now. */
const useLooking = create<{ takes: Record<string, true> }>(() => ({ takes: {} }));

/** Looks through a take, once. */
export async function aimTake(projectId: string, takeId: string): Promise<void> {
  const take = useApp.getState().projects[projectId]?.takes.find((t) => t.id === takeId);
  if (!take?.mediaId || take.faces || useLooking.getState().takes[takeId]) return;
  useLooking.setState((s) => ({ takes: { ...s.takes, [takeId]: true } }));
  try {
    const blob = await mediaBlob(take.mediaId);
    const faces = blob && (await facesIn(blob, take.mediaOffsetSec, take.mediaOffsetSec + (take.end - take.start)));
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

/** Whether any of these takes is still being looked through. */
export const useAiming = (takeIds: string[]): boolean => useLooking((s) => takeIds.some((id) => s.takes[id]));

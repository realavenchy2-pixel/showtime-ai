import { handLook, heldOf, piecesOf, placeWords, roomShot, setHandLook } from '@/engine/byHand';
import { useApp } from '@/engine/store';
import type { Take } from '@/engine/types';
import { drawLook } from '@/live/client';
import { makeRoomShot, roomPicture } from '@/live/room';
import { studioFor } from '@/live/session';
import { frameAt } from '@/media/frames';
import { mediaBlob, removeMedia } from '@/media/library';
import { keepPicture } from '@/media/pictures';

/** Big enough to see a chain and a mic grille in, small enough to send. */
const FRAME_SIDE = 1600;

const host = { project: (id: string) => useApp.getState().projects[id], apply: (id: string, fn: Parameters<ReturnType<typeof useApp.getState>['apply']>[1]) => useApp.getState().apply(id, fn) };

function studio(projectId: string) {
  const cfg = studioFor(projectId);
  if (!cfg) throw new Error('Sign in on your studio first.');
  return cfg;
}

/** The room with the band in it, or another go at it. */
export const makeRoom = async (projectId: string): Promise<void> => makeRoomShot(host, studio(projectId), projectId);

/** One frame of the take, where the first piece starts, with the whole new place around them already. With a picture of the room, it's that room. */
export async function makeHandLook(projectId: string, take: Take): Promise<void> {
  const p = host.project(projectId);
  const cfg = studio(projectId);
  const file = take.mediaId ? await mediaBlob(take.mediaId) : undefined;
  const first = p && piecesOf(p, take)[0];
  if (!p || !file || !first) throw new Error("That take isn't on this device anymore.");
  // A beat in: the first frame of a take is somebody getting set.
  const photo = await frameAt(file, take.mediaOffsetSec + (first.start - take.start) + Math.min(1, (first.end - first.start) / 3), FRAME_SIDE);
  if (!photo) throw new Error('That take could not be read.');
  const tries = handLook(p, take.id)?.tries ?? 0;
  const words = placeWords(p);
  const held = heldOf(p);
  const room = await roomPicture(p);
  const { dataUrl } = await drawLook(cfg, { photo, room, words, held, aspect: take.width > take.height ? '16:9' : '9:16', redo: tries % 2 === 1, jobId: `${take.id}:${held}:${p.byHand?.room ?? ''}:${roomShot(p)?.mediaId ?? ''}:${tries}:${words.length}` });
  const { mediaId } = await keepPicture(dataUrl);
  const now = host.project(projectId);
  const before = now && handLook(now, take.id)?.mediaId;
  host.apply(projectId, (x) => setHandLook(x, mediaId, take.id));
  if (before) void removeMedia(before);
}

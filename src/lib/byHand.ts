import { heldOf, piecesOf, placeWords, setHandLook } from '@/engine/byHand';
import { useApp } from '@/engine/store';
import type { Take } from '@/engine/types';
import { drawLook } from '@/live/client';
import { studioFor } from '@/live/session';
import { mediaBlob, removeMedia, saveMedia } from '@/media/library';
import { frameAt } from '@/media/frames';

/** Big enough to see a chain and a mic grille in, small enough to send. */
const FRAME_SIDE = 1600;

/** One frame of the take, where the first piece starts, with the whole new place around them already. */
export async function makeHandLook(projectId: string, take: Take): Promise<void> {
  const { projects, apply } = useApp.getState();
  const p = projects[projectId];
  const cfg = studioFor(projectId);
  if (!cfg) throw new Error('Sign in on your studio first.');
  const file = take.mediaId ? await mediaBlob(take.mediaId) : undefined;
  const first = p && piecesOf(p, take)[0];
  if (!p || !file || !first) throw new Error("That take isn't on this device anymore.");
  // A beat in: the first frame of a take is somebody getting set.
  const photo = await frameAt(file, take.mediaOffsetSec + (first.start - take.start) + Math.min(1, (first.end - first.start) / 3), FRAME_SIDE);
  if (!photo) throw new Error('That take could not be read.');
  const tries = p.byHand?.look?.tries ?? 0;
  const words = placeWords(p);
  const held = heldOf(p);
  const { dataUrl } = await drawLook(cfg, { photo, words, held, aspect: take.width > take.height ? '16:9' : '9:16', redo: tries % 2 === 1, jobId: `${take.id}:${held}:${p.byHand?.room ?? ''}:${tries}:${words.length}` });
  const mediaId = await saveMedia(await fetch(dataUrl).then((r) => r.blob()), 'ref');
  const before = useApp.getState().projects[projectId]?.byHand?.look?.mediaId;
  apply(projectId, (x) => setHandLook(x, mediaId));
  if (before) void removeMedia(before);
}

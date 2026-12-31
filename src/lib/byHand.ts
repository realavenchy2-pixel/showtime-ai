import { videoRange } from '@/engine/actions';
import { handLook, heldOf, piecesOf, placeWords, roomShot, setHandLook } from '@/engine/byHand';
import type { Take } from '@/engine/types';
import { drawLook } from '@/live/client';
import { takeApart } from '@/live/parts';
import { makeRoomShot, roomPicture } from '@/live/room';
import { canSplit, host, studioFor } from '@/live/session';
import { frameAt } from '@/media/frames';
import { mediaBlob, removeMedia } from '@/media/library';
import { beatUnder, beatWav } from '@/media/parts';
import { keepPicture } from '@/media/pictures';
import { makePiece } from '@/media/pieces';
import { makeRawTake } from '@/media/rawTake';
import type { RawTake } from '@/media/types';

/** Big enough to see a chain and a mic grille in, small enough to send. */
const FRAME_SIDE = 1600;

function studio(projectId: string) {
  const cfg = studioFor(projectId);
  if (!cfg) throw new Error('Sign in on your studio first.');
  return cfg;
}

/** The room with the band in it, or another go at it. */
export const makeRoom = async (projectId: string): Promise<void> => makeRoomShot(host, studio(projectId), projectId);

/** Takes their voice out of the song, so what goes along with a piece, or this take, is the beat. Whether it is by now. */
export async function takeVoiceOut(projectId: string, take?: Take): Promise<boolean> {
  if (!canSplit()) return false;
  return takeApart(host, studio(projectId), projectId, { take }).catch(() => false);
}

/**
 * A take the way the camera saw it, with the beat under it and no voice: what the switch gets, so nobody it puts behind
 * them starts saying the words. When the video's part of it fits one pass, that's what's in it and nothing else, so it goes straight in.
 */
export async function takeOnBeat(projectId: string, take: Take, opts: { signal?: AbortSignal; onProgress?: (fraction: number) => void }): Promise<RawTake> {
  const out = await takeVoiceOut(projectId, take);
  const p = host.project(projectId);
  if (!out || !p?.song) throw new Error("The vocals didn't come out this time. Try it again.");
  const { song } = p;
  const pieces = piecesOf(p, take);
  if (pieces.length === 1) return makePiece(p, pieces[0], opts);
  return makeRawTake(p, take, 'beat', { ...opts, beat: (start, seconds) => beatUnder(song, start, seconds, { any: true }) });
}

/** The beat under the video with nobody on it, as a file. */
export async function beatFile(projectId: string): Promise<Blob | undefined> {
  const p = host.project(projectId);
  if (!p?.song || !(await takeVoiceOut(projectId))) return undefined;
  const { start, end } = videoRange(p);
  return beatWav(host.project(projectId)!.song!, start, end);
}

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

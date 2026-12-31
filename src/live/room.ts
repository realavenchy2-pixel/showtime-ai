import { handsOf } from '@/engine/bandShots';
import { placeWords, roomShot, setRoomShot } from '@/engine/byHand';
import { modeOf } from '@/engine/formats';
import { locationAspect } from '@/engine/production';
import type { Project } from '@/engine/types';
import { mediaBlob, removeMedia } from '@/media/library';
import { keepPicture, pictureData } from '@/media/pictures';

import { drawLook, type ServerConfig } from './client';
import type { RunnerHost } from './runner';

// The room with the band in it and nobody at the mic, as one picture. Every finished frame and every close-up of the
// band is made from it, so the drummer in the back is the drummer in the close-up.

/** Big enough to see who's playing what, small enough to go along with a frame of the take. */
const SENT = 1280;

const making = new Map<string, Promise<void>>();

/** Makes the picture of the room, or another one. Asked twice at once, it's the same one. */
export function makeRoomShot(host: RunnerHost, cfg: ServerConfig, projectId: string): Promise<void> {
  const busy = making.get(projectId);
  if (busy) return busy;
  const work = (async () => {
    const p = host.project(projectId);
    const words = p && placeWords(p);
    if (!p || !words) throw new Error('Pick where it goes first.');
    const tries = p.room?.tries ?? 0;
    const { dataUrl } = await drawLook(cfg, { what: 'room', words, aspect: locationAspect(p), redo: !!roomShot(p) && tries % 2 === 1, jobId: `room:${tries}:${words.length}` });
    const { mediaId } = await keepPicture(dataUrl);
    const old = [host.project(projectId)?.room?.mediaId, ...looksOf(host.project(projectId))];
    host.apply(projectId, (x) => setRoomShot(x, mediaId));
    const kept = new Set([host.project(projectId)?.room?.mediaId, ...looksOf(host.project(projectId))]);
    for (const id of old) if (id && !kept.has(id)) void removeMedia(id);
  })();
  making.set(projectId, work);
  return work.finally(() => making.delete(projectId));
}

const looksOf = (p: Project | undefined): string[] => [p?.byHand?.look, ...Object.values(p?.byHand?.more ?? {})].flatMap((x) => (x ? [x.mediaId] : []));

/** The band's close-ups are about to be made and there's no picture of the room for them to come from. */
export const needsRoom = (p: Project): boolean => !!p.live?.room && modeOf(p) === 'band' && !roomShot(p) && p.broll.ideas.some((i) => i.keep && i.status === 'idea' && !i.remoteId && i.at !== undefined && handsOf(i));

/** The picture, ready to send along. */
export async function roomPicture(p: Project): Promise<string | undefined> {
  const shot = roomShot(p);
  const file = shot && (await mediaBlob(shot.mediaId));
  return file ? pictureData(file, SENT) : undefined;
}

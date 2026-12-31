import { hasParts, partsElsewhere, partsOver, setParts } from '@/engine/parts';
import type { Project, SongParts } from '@/engine/types';
import { saveMedia } from '@/media/library';
import { toTakeApart } from '@/media/parts';

import { fetchRender, putFile, songUpload, splitSong, splitStatus, type ServerConfig } from './client';
import { jobName, startOnce } from './jobs';
import { waitFor, type RunnerHost } from './runner';

// Takes the part of the song this video's made of apart on the studio, and keeps what comes back on this device.

const POLL_MS = 1500;
/** It's usually back in half a minute. Past this, everybody gets the whole song. */
const PATIENCE_MS = 150_000;
const NAMES = ['drums', 'bass', 'other', 'vocals'] as const;

const working = new Map<string, Promise<boolean>>();

/** Whether the song's apart now. Asked twice at once, it's the same one; the same song for another video is never done twice. */
export function takeApart(host: RunnerHost, cfg: ServerConfig, projectId: string, others: Project[] = [], pollMs = POLL_MS): Promise<boolean> {
  const busy = working.get(projectId);
  if (busy) return busy;
  const work = (async () => {
    const p = host.project(projectId);
    const over = p && partsOver(p);
    if (!p?.song || !over) return false;
    if (hasParts(p.song, over)) return true;
    const had = partsElsewhere(p, others);
    if (had) {
      host.apply(projectId, (x) => setParts(x, had));
      return true;
    }
    const seconds = over.to - over.from;
    const part = await toTakeApart(p, over.from, over.to);
    if (!part) return false;
    const slot = await songUpload(cfg, { filename: 'part.wav', contentType: 'audio/wav' });
    await putFile(cfg, slot.uploadUrl, part, 'audio/wav');
    const until = Date.now() + PATIENCE_MS;
    const alive = () => !!host.project(projectId) && Date.now() < until;
    let job = await startOnce(() => splitSong(cfg, { audioUrl: slot.fileUrl, seconds, jobId: jobName(`split:${p.song!.audioId}`, { from: over.from, to: over.to }) }), alive, pollMs);
    if (!job.parts) {
      const { id } = job;
      const done = await waitFor(() => splitStatus(cfg, id), alive, () => undefined, pollMs);
      if (!done?.parts) return false;
      job = done;
    }
    const files = await Promise.all(NAMES.map(async (name) => [name, await saveMedia(await fetchRender(cfg, job.parts![name]), 'song')] as const));
    host.apply(projectId, (x) => setParts(x, { ...over, ...(Object.fromEntries(files) as Omit<SongParts, 'from' | 'to'>) }));
    return true;
  })();
  working.set(projectId, work);
  return work.finally(() => working.delete(projectId));
}

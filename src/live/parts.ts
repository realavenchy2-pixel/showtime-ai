import { hasParts, partsElsewhere, partsOver, setParts } from '@/engine/parts';
import type { SongParts } from '@/engine/types';
import { removeMedia, saveMedia } from '@/media/library';
import { toTakeApart } from '@/media/parts';

import { fetchRender, putFile, songUpload, splitSong, splitStatus, type ServerConfig } from './client';
import { jobName, startOnce } from './jobs';
import { waitFor, type RunnerHost } from './runner';

// Takes the part of the song this video's made of apart on the studio, and keeps what comes back on this device.

const POLL_MS = 1500;
/** It's usually back in half a minute. Past this, everybody gets the whole song. */
const PATIENCE_MS = 150_000;
/** Everything but the voice: nothing here plays to that. */
const NAMES = ['drums', 'bass', 'other'] as const;

const working = new Map<string, Promise<boolean>>();

/** Whether the song's apart now. Asked twice at once, it's the same one; the same song for another video is never done twice. */
export function takeApart(host: RunnerHost, cfg: ServerConfig, projectId: string, opts: { take?: { start: number; end: number }; pollMs?: number } = {}): Promise<boolean> {
  const { pollMs = POLL_MS } = opts;
  const busy = working.get(projectId);
  if (busy) return busy;
  const work = (async () => {
    const p = host.project(projectId);
    const over = p && partsOver(p, opts.take);
    if (!p?.song || !over) return false;
    if (hasParts(p.song, over)) return true;
    const had = partsElsewhere(p, host.all?.() ?? [], over);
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
    const old = host.project(projectId)?.song?.parts;
    host.apply(projectId, (x) => setParts(x, { ...over, ...(Object.fromEntries(files) as Omit<SongParts, 'from' | 'to'>) }));
    // Another part of the song: what was here before goes, unless another video still plays it.
    const used = new Set([host.project(projectId), ...(host.all?.() ?? [])].flatMap((x) => (x?.song?.parts ? NAMES.map((name) => x.song!.parts![name]) : [])));
    if (old) for (const name of NAMES) if (!used.has(old[name])) void removeMedia(old[name]);
    return true;
  })();
  working.set(projectId, work);
  return work.finally(() => working.delete(projectId));
}

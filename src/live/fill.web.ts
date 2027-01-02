import { setFillResult, startFillOn, waitsOn } from '@/engine/fill';
import { useApp } from '@/engine/store';
import type { Fill, Project } from '@/engine/types';
import { songUrl } from '@/media/audio.web';
import { buildComposition, segmentAt } from '@/media/composition';
import { exportComposition, type ExportAudio } from '@/media/exporter.web';
import { frameFrom } from '@/media/frames.web';
import { mediaBlob, saveMedia } from '@/media/library';

import { fetchRender, fillStatus, putFile, startFill, StudioError, upscaleUpload } from './client';
import { jobName, startOnce } from './jobs';
import { studioFor, useServer } from './session';
import { uploadType } from './upscale';

// Change any part, on the web: the stretch is rendered here without effects (they go on once, in the
// export), uploaded, redrawn inside the box on the studio server, and saved back on this device.

/** Change any part runs on this device for this video. */
export function fillSupported(p: Project | undefined): boolean {
  return !!p && !!studioFor(p.id) && !!useServer.getState().caps?.fill;
}

/** What a change is made from: with no cutaways over it, when it goes in before them. */
const pictureFor = (p: Project, under: boolean): Project => (under ? { ...p, skipped: [...p.skipped, 'broll'] } : p);

/** The ones being made right here, right now. */
const making = new Set<string>();

/** One that was being made when the page closed isn't anymore: it says so, and it can be made again. */
export function dropStalled(projectId: string): void {
  for (const f of useApp.getState().projects[projectId]?.fills ?? [])
    if (f.state === 'making' && !making.has(f.id)) useApp.getState().apply(projectId, (p) => setFillResult(p, f.id, { error: 'the page closed while it was being made' }));
}

/** A still of what's on screen at song time `t`, for marking the box. Undefined for stand-ins. */
export async function stillAt(p: Project, t: number): Promise<string | undefined> {
  const comp = buildComposition(pictureFor(p, !p.broll.approved), { effects: false });
  const seg = comp ? segmentAt(comp.segments, t) : undefined;
  const src = seg?.source ? comp!.sources.find((s) => s.id === seg.source!.id) : undefined;
  if (!src) return undefined;
  const blob = src.mediaId ? await mediaBlob(src.mediaId) : undefined;
  const url = blob ? URL.createObjectURL(blob) : src.url;
  if (!url) return undefined;
  try {
    return await frameFrom(url, seg!.source!.mediaAt + (t - seg!.start), 960, 0.8);
  } finally {
    if (blob) URL.revokeObjectURL(url);
  }
}

/** White box on black, the frame's shape. */
function maskFor(box: Fill['box'], width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#fff';
  g.fillRect(Math.round(box.x * width), Math.round(box.y * height), Math.round(box.w * width), Math.round(box.h * height));
  return canvas.toDataURL('image/png');
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One change, in all its passes, one after another: the song's player can only be in one place. */
export async function makeFills(projectId: string, ids: string[], audio?: ExportAudio): Promise<void> {
  for (const id of ids) making.add(id);
  try {
    for (const id of ids) {
      // An older one over the same seconds comes back first, so this one's made from it.
      for (let i = 0; i < 400 && waitsOn(useApp.getState().projects[projectId], id); i++) await wait(3000);
      await makeFill(projectId, id, audio).finally(() => making.delete(id));
    }
  } finally {
    for (const id of ids) making.delete(id);
  }
}

/**
 * Makes one change end to end. `audio` is a song player started inside the tap (phones won't play it later).
 * The result lands on the project; the director says when it's in.
 */
async function makeFill(projectId: string, fillId: string, audio?: ExportAudio): Promise<void> {
  const apply = useApp.getState().apply;
  const get = () => useApp.getState().projects[projectId];
  const fail = (error: string) => apply(projectId, (p) => setFillResult(p, fillId, { error }));
  try {
    apply(projectId, (x) => startFillOn(x, fillId));
    const p = get();
    const fill = p?.fills?.find((f) => f.id === fillId);
    const cfg = studioFor(projectId);
    if (!p?.song || !fill || !cfg) return fail("the studio server isn't connected");
    const comp = buildComposition(pictureFor(p, !!fill.under), { effects: false, fills: fill.on ?? false });
    const url = await songUrl(p.song);
    if (!comp || !url) return fail('the song is missing on this device');
    // Just the stretch, clean: no grade, effects, lyrics or sound effects. Those go on in the export.
    const stretch = { ...comp, startSec: fill.start, durationSec: fill.end, cues: [], kineticLyrics: false, letterbox: false, sfx: [] };
    const rendered = await exportComposition(stretch, url, { size: 1280, audio });
    const contentType = uploadType(rendered.blob);
    const slot = await upscaleUpload(cfg, { filename: `change-${fill.id}.${rendered.extension}`, contentType });
    await putFile(cfg, slot.uploadUrl, rendered.blob, contentType);
    const mask = maskFor(fill.box, Math.max(64, Math.round(rendered.width / 2)), Math.max(64, Math.round(rendered.height / 2)));
    const wanted = () => !!get()?.fills?.some((f) => f.id === fillId && f.state === 'making');
    let job = await startOnce(() => startFill(cfg, { videoUrl: slot.fileUrl, mask, prompt: fill.prompt, seconds: fill.end - fill.start, jobId: jobName(fill.id, slot.fileUrl) }), wanted);
    const began = Date.now();
    let misses = 0;
    while (job.status !== 'ready') {
      if (job.status === 'failed') return fail(job.error || 'the change failed');
      if (Date.now() - began > 20 * 60 * 1000) return fail('it took too long');
      if (!wanted()) return;
      await wait(5000);
      try {
        job = await fillStatus(cfg, job.id);
        misses = 0;
      } catch (err) {
        misses += 1;
        if (misses >= 5 || !(err instanceof StudioError)) throw err;
      }
    }
    if (!job.url) return fail('it came back empty');
    const mediaId = await saveMedia(await fetchRender(cfg, job.url), 'clip');
    apply(projectId, (x) => setFillResult(x, fillId, { mediaId, url: job.url }));
  } catch (err) {
    fail(err instanceof Error ? err.message.replace(/\.$/, '') : 'something went wrong');
  }
}

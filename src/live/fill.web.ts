import { setFillResult } from '@/engine/fill';
import { useApp } from '@/engine/store';
import type { Fill, Project } from '@/engine/types';
import { songUrl } from '@/media/audio.web';
import { buildComposition, segmentAt } from '@/media/composition';
import { exportComposition, type ExportAudio } from '@/media/exporter.web';
import { frameOf } from '@/media/frames.web';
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

/** A still of what's on screen at song time `t`, for marking the box. Undefined for stand-ins. */
export async function stillAt(p: Project, t: number): Promise<string | undefined> {
  const comp = buildComposition(p, { effects: false, fills: false });
  const seg = comp ? segmentAt(comp.segments, t) : undefined;
  const src = seg?.source ? comp!.sources.find((s) => s.id === seg.source!.id) : undefined;
  if (!src) return undefined;
  const blob = src.mediaId ? await mediaBlob(src.mediaId) : undefined;
  const url = blob ? URL.createObjectURL(blob) : src.url;
  if (!url) return undefined;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  try {
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('no frame'));
      setTimeout(() => reject(new Error('no frame')), 8000);
    });
    video.currentTime = Math.max(0, seg!.source!.mediaAt + (t - seg!.start));
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      setTimeout(resolve, 3000);
    });
    return frameOf(video, 960, 0.8);
  } catch {
    return undefined;
  } finally {
    video.removeAttribute('src');
    video.load();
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

/**
 * Makes one change end to end. `audio` is a song player started inside the tap (phones won't play it later).
 * The result lands on the project; the director says when it's in.
 */
export async function makeFill(projectId: string, fillId: string, audio?: ExportAudio): Promise<void> {
  const apply = useApp.getState().apply;
  const get = () => useApp.getState().projects[projectId];
  const fail = (error: string) => apply(projectId, (p) => setFillResult(p, fillId, { error }));
  try {
    const p = get();
    const fill = p?.fills?.find((f) => f.id === fillId);
    const cfg = studioFor(projectId);
    if (!p?.song || !fill || !cfg) return fail("the studio server isn't connected");
    const comp = buildComposition(p, { effects: false, fills: false });
    const url = await songUrl(p.song);
    if (!comp || !url) return fail('the song is missing on this device');
    // Just the stretch, clean: no grade, effects, lyrics or sound effects. Those go on in the export.
    const stretch = { ...comp, startSec: fill.start, durationSec: fill.end, cues: [], kineticLyrics: false, letterbox: false, sfx: [] };
    const rendered = await exportComposition(stretch, url, { size: 1280, audio });
    const contentType = uploadType(rendered.blob);
    const slot = await upscaleUpload(cfg, { filename: `change-${fill.id}.${rendered.extension}`, contentType });
    await putFile(cfg, slot.uploadUrl, rendered.blob, contentType);
    const mask = maskFor(fill.box, Math.max(64, Math.round(rendered.width / 2)), Math.max(64, Math.round(rendered.height / 2)));
    const making = () => !!get()?.fills?.some((f) => f.id === fillId && f.state === 'making');
    let job = await startOnce(() => startFill(cfg, { videoUrl: slot.fileUrl, mask, prompt: fill.prompt, seconds: fill.end - fill.start, jobId: jobName(fill.id, slot.fileUrl) }), making);
    const began = Date.now();
    let misses = 0;
    while (job.status !== 'ready') {
      if (job.status === 'failed') return fail(job.error || 'the change failed');
      if (Date.now() - began > 20 * 60 * 1000) return fail('it took too long');
      if (!making()) return;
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

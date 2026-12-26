import type { Post } from '@/engine/posts';
import { RECORD_FPS } from '@/engine/switchx';
import type { Project } from '@/engine/types';
import { deviceExportSize } from '@/lib/exportRun';

import { songUrl } from './audio';
import { makeBehind } from './behind';
import { buildComposition, type CompositionOptions } from './composition';
import { exportFrames } from './frameExport.web';
import { makeReveal } from './reveal';

export interface MadePost {
  blob: Blob;
  extension: 'mp4';
  seconds: number;
}

interface MakeOptions {
  /** Who directed it, to say so on it. */
  by: string;
  /** The credit at the end of a reel. */
  credit?: CompositionOptions['credit'];
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Makes one of the director's picks, on this device, out of what's already shot. */
export async function makePost(p: Project, post: Post, opts: MakeOptions): Promise<MadePost> {
  if (post.kind === 'behind') return makeBehind(p, post.plan, opts);
  if (post.kind === 'reveal') return makeReveal(p, post.plan, { ...opts, labels: true });
  if (post.kind === 'again') {
    const { takes, note, verdict } = post.plan;
    return makeReveal(p, post.plan, { ...opts, labels: { before: `Take ${takes[0]}`, after: `Take ${takes[1]}`, says: { by: opts.by, note, verdict } } });
  }
  // A reel is that part of the finished video, upright, with everything on it.
  const song = p.song && (await songUrl(p.song));
  if (!song) throw new Error("The song isn't on this device anymore.");
  const comp = buildComposition({ ...p, range: { start: post.plan.start, end: post.plan.end } }, { format: '9:16', effects: true, credit: opts.credit });
  if (!comp) throw new Error('There is nothing to show yet.');
  const made = await exportFrames(comp, song, { size: deviceExportSize(), fps: RECORD_FPS, onProgress: opts.onProgress, signal: opts.signal });
  if (!made) throw new Error("This browser can't make it. Try Chrome or Safari on a newer phone.");
  return { blob: made.blob, extension: 'mp4', seconds: Math.round(post.plan.end - post.plan.start) };
}

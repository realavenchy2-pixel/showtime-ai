import type { RevealPlan } from '@/engine/edits';
import { RECORD_FPS } from '@/engine/switchx';
import type { Project } from '@/engine/types';
import { deviceExportSize } from '@/lib/exportRun';

import { songUrl } from './audio';
import { aspectOf, buildComposition } from './composition';
import { canWriteFrames, exportFrames } from './frameExport.web';
import { frameSize } from './player.web';

// Makes "Raw to finished": the take as the camera saw it, a flash on the beat, then the finished video of that
// same moment, under the song the whole way. In the shape the video was shot for, made on this device.

/** Whether this browser can make clips at all. Nothing that needs it shows when it can't. */
export function canMakeClips(): Promise<boolean> {
  const { width, height } = frameSize(9 / 16, deviceExportSize());
  return canWriteFrames(width, height);
}

/** "Raw" and then the app's name in the corner, so whoever's scrolling gets it with the sound off. */
function labels(plan: RevealPlan) {
  return (g: CanvasRenderingContext2D, width: number, height: number, at: number): void => {
    const s = Math.min(width, height) / 720;
    const raw = plan.raw.some((r) => at >= r.start - 1e-6 && at < r.end - 1e-6);
    g.save();
    g.scale(s, s);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = '700 30px Sora_700Bold, Sora, system-ui, sans-serif';
    const words = raw ? 'Raw' : 'Showtime AI';
    const w = g.measureText(words).width + 44;
    g.fillStyle = raw ? 'rgba(0,0,0,0.6)' : '#fff';
    g.beginPath();
    g.roundRect(28, 32, w, 58, 29);
    g.fill();
    g.fillStyle = raw ? '#fff' : '#000';
    g.fillText(words, 50, 62);
    g.textAlign = 'right';
    g.font = '700 24px Sora_700Bold, Sora, system-ui, sans-serif';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 8 * s;
    g.fillStyle = '#fff';
    g.fillText('showtimeai.app', width / s - 32, height / s - 44);
    g.restore();
  };
}

export async function makeReveal(p: Project, plan: RevealPlan, opts: { labels: boolean; onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; extension: 'mp4'; seconds: number }> {
  const song = p.song && (await songUrl(p.song));
  if (!song) throw new Error("The song isn't on this device anymore.");
  const format = p.formats[0];
  const finished = buildComposition(p, { format, effects: true });
  const raw = buildComposition(
    { ...p, shots: [], fills: undefined, skipped: [...p.skipped, 'broll'], cut: { ...p.cut, segments: plan.raw.map((r, i) => ({ id: `raw-${i}`, sectionId: '', ...r })) } },
    { format, effects: false },
  );
  if (!finished || !raw) throw new Error('There is nothing to show yet.');
  const span = { startSec: plan.start, durationSec: plan.end };
  const made = await exportFrames({ ...finished, ...span }, song, {
    size: deviceExportSize(),
    fps: RECORD_FPS,
    onProgress: opts.onProgress,
    signal: opts.signal,
    before: { comp: { ...raw, ...span }, parts: plan.raw },
    stamp: opts.labels ? labels(plan) : undefined,
  });
  if (!made) throw new Error("This browser can't make it. Try Chrome or Safari on a newer phone.");
  return { blob: made.blob, extension: 'mp4', seconds: Math.round(plan.end - plan.start) };
}

/** The shape it comes out in, for its player. */
export const revealAspect = (p: Project): number => aspectOf(p.formats[0] ?? '9:16');

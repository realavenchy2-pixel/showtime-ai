import type { BehindPlan } from '@/engine/behind';
import { RECORD_FPS } from '@/engine/switchx';
import type { Project } from '@/engine/types';
import { deviceExportSize } from '@/lib/exportRun';

import { songUrl } from './audio';
import { buildComposition } from './composition';
import { exportFrames } from './frameExport.web';
import { mediaBlob } from './library';

// Makes "How we shot it": the director calling the take, a hard cut on the bar, and that moment in the
// finished video with the song. Upright, about fifteen seconds, made on this device. It says the
// director is an AI in both halves, wherever it ends up.

export function canShowBehind(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof AudioEncoder !== 'undefined';
}

/** Who called it, and where it was made, on the finished half. The call's half has the same on it already. */
function credit(name: string) {
  return (g: CanvasRenderingContext2D, width: number, height: number): void => {
    const s = width / 720;
    g.save();
    g.scale(s, s);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = '600 24px Inter_600SemiBold, Inter, system-ui, sans-serif';
    const words = `Directed by ${name} \u00b7 AI director`;
    const w = g.measureText(words).width + 36;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.beginPath();
    g.roundRect(28, 32, w, 48, 24);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(words, 46, 57);
    g.textAlign = 'right';
    g.font = '700 24px Sora_700Bold, Sora, system-ui, sans-serif';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 8 * s;
    g.fillText('showtimeai.app', 720 - 32, height / s - 44);
    g.restore();
  };
}

export async function makeBehind(p: Project, plan: BehindPlan, opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}): Promise<{ blob: Blob; extension: 'mp4'; seconds: number }> {
  const [call, song] = await Promise.all([mediaBlob(plan.call.mediaId), p.song ? songUrl(p.song) : undefined]);
  if (!call || !song) throw new Error("The call isn't on this device anymore.");
  const whole = buildComposition(p, { format: '9:16', effects: true });
  if (!whole) throw new Error('There is nothing to show yet.');
  const comp = { ...whole, startSec: plan.start, durationSec: plan.end };
  const made = await exportFrames(comp, song, { ...opts, size: deviceExportSize(), fps: RECORD_FPS, opener: { blob: call, seconds: plan.call.seconds }, stamp: credit(plan.call.name) });
  if (!made) throw new Error("This browser can't make it. Try Chrome or Safari on a newer phone.");
  return { blob: made.blob, extension: 'mp4', seconds: Math.round(plan.call.seconds + plan.end - plan.start) };
}

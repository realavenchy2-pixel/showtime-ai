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

/** What's written on it: a word in the corner for each half, and what the director said, if that's what it's about. */
export interface RevealWords {
  before: string;
  after: string;
  /** The director's note over the first half, and what they said about the one that made it. */
  says?: { by: string; note: string; verdict?: string };
}

const PLAIN: RevealWords = { before: 'Raw', after: 'Showtime AI' };

/** Words in a box, broken into lines that fit. The bottom of it sits at `bottom`. */
function says(g: CanvasRenderingContext2D, by: string, text: string, width: number, bottom: number): void {
  const [side, inner] = [28, 28];
  const room = width - side * 2 - inner * 2;
  g.font = '600 34px Inter_600SemiBold, Inter, system-ui, sans-serif';
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const next = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && g.measureText(next).width <= room) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const shown = lines.slice(0, 4);
  if (lines.length > 4) shown[3] = `${shown[3].replace(/[.,;:!?]?$/, '')}...`;
  const height = inner * 2 + 34 + shown.length * 44;
  g.fillStyle = 'rgba(7,7,10,0.82)';
  g.beginPath();
  g.roundRect(side, bottom - height, width - side * 2, height, 24);
  g.fill();
  g.textAlign = 'left';
  g.fillStyle = 'rgba(242,240,236,0.72)';
  g.font = '600 22px Inter_600SemiBold, Inter, system-ui, sans-serif';
  g.fillText(`${by} \u00b7 AI director`, side + inner, bottom - height + inner + 10);
  g.fillStyle = '#F2F0EC';
  g.font = '600 34px Inter_600SemiBold, Inter, system-ui, sans-serif';
  shown.forEach((l, i) => g.fillText(l, side + inner, bottom - height + inner + 56 + i * 44));
}

/** So whoever's scrolling gets it with the sound off. */
function labels(plan: RevealPlan, words: RevealWords) {
  return (g: CanvasRenderingContext2D, width: number, height: number, at: number): void => {
    const s = Math.min(width, height) / 720;
    const raw = plan.raw.find((r) => at >= r.start - 1e-6 && at < r.end - 1e-6);
    g.save();
    g.scale(s, s);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = '700 30px Sora_700Bold, Sora, system-ui, sans-serif';
    const word = raw ? words.before : words.after;
    const w = g.measureText(word).width + 44;
    g.fillStyle = raw ? 'rgba(0,0,0,0.6)' : '#fff';
    g.beginPath();
    g.roundRect(28, 32, w, 58, 29);
    g.fill();
    g.fillStyle = raw ? '#fff' : '#000';
    g.fillText(word, 50, 62);
    if (words.says) {
      const { by, note, verdict } = words.says;
      // Upright, it stays clear of the words every app puts over the bottom.
      const bottom = (height / s) * (height > width ? 0.76 : 0.86);
      const done = plan.raw[plan.raw.length - 1].end;
      if (raw && at > raw.start + 0.7) says(g, by, note, width / s, bottom);
      else if (!raw && verdict && at > done + 0.5 && at < done + 4) says(g, by, verdict, width / s, bottom);
    }
    g.textAlign = 'right';
    g.font = '700 24px Sora_700Bold, Sora, system-ui, sans-serif';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 8 * s;
    g.fillStyle = '#fff';
    g.fillText('showtimeai.app', width / s - 32, height / s - 44);
    g.restore();
  };
}

export async function makeReveal(p: Project, plan: RevealPlan, opts: { labels: boolean | RevealWords; onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; extension: 'mp4'; seconds: number }> {
  const song = p.song && (await songUrl(p.song));
  if (!song) throw new Error("The song isn't on this device anymore.");
  const format = p.formats[0];
  const finished = buildComposition(p, { format, effects: true });
  const raw = buildComposition(
    { ...p, shots: [], handSwitches: undefined, fills: undefined, skipped: [...p.skipped, 'broll'], cut: { ...p.cut, segments: plan.raw.map((r, i) => ({ id: `raw-${i}`, sectionId: '', ...r })) } },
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
    stamp: opts.labels ? labels(plan, opts.labels === true ? PLAIN : opts.labels) : undefined,
  });
  if (!made) throw new Error("This browser can't make it. Try Chrome or Safari on a newer phone.");
  return { blob: made.blob, extension: 'mp4', seconds: Math.round(plan.end - plan.start) };
}

/** The shape it comes out in, for its player. */
export const revealAspect = (p: Project): number => aspectOf(p.formats[0] ?? '9:16');

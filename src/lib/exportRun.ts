import { Platform } from 'react-native';

import { deliverAt, exportCost, exportNotSettled, exportVideo, failJob, finishJob, needsUpscale, setAhead, setExportFiles, setJobProgress, upscaleFailed } from '@/engine/actions';
import { usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { Format, MadeAhead, Project, Resolution, Version } from '@/engine/types';
import { versionSlug } from '@/engine/versions';
import { refreshAccount } from '@/live/account';
import { loadCast } from '@/live/cast';
import { chargeVideoNow, StudioError } from '@/live/client';
import { catchUp } from '@/live/memory';
import { forProject, paidOnServer, upscaleServer, useServer } from '@/live/session';
import { upscaleVideo, type UpscalePhase } from '@/live/upscale';
import { songUrl } from '@/media/audio';
import { aspectOf, buildComposition, type Composition } from '@/media/composition';
import { canExport, canWriteAt, exportComposition, type ExportAudio } from '@/media/exporter';
import { keepAudio } from '@/media/keepAudio';
import { mediaBlob, removeMedia, saveMedia } from '@/media/library';

import { stayAwake } from './awake';
import { finishing } from './credit';

// Renders the finished video on this device, one format at a time, then for 1440p and 4K has Topaz
// upscale each one on the studio server. It lives outside any screen, so the render keeps going if
// the artist looks at something else in the app.

const running = new Map<string, AbortController>();
/** Called off by the app, to start over with something changed: nobody needs to hear about it. */
const quietly = new WeakSet<AbortController>();

const FORMAT_FILE: Record<Format, string> = { '16:9': 'youtube', '9:16': 'reels', '1:1': 'square', '4:5': 'feed' };

/** A phone that writes the file frame by frame can do it at 1080p, as long as it isn't too much for its memory. */
let phoneWritesFrames = false;
const PHONE_FULL_SEC = 90;
if (Platform.OS === 'web' && typeof window !== 'undefined') void canWriteAt(1080, 1920).then((yes) => (phoneWritesFrames = yes), () => undefined);

/**
 * Longest side this device renders at. Phones do 1080p up to a minute and a half where they can write every
 * frame. Longer than that, or recording it as it plays, it's 720p, so it gets through and stays smooth.
 */
export function deviceExportSize(seconds = 0): number {
  const phone = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
  return phone && !(phoneWritesFrames && seconds <= PHONE_FULL_SEC) ? 1280 : 1920;
}

/** How long a video runs, for what a phone can render. */
export const runs = (p: Pick<Project, 'range' | 'song'>): number => (p.range ? p.range.end - p.range.start : (p.song?.durationSec ?? 0));

/** Longest side for each resolution (its short side is the name: 1080p is 1080 on the short side). */
const LONG_SIDE: Record<Resolution, number> = { '720p': 1280, '1080p': 1920, '1440p': 2560, '4K': 3840 };

/** The size a long side renders as on this device. */
function renderedResolution(longSide: number): Resolution {
  return longSide >= LONG_SIDE['1080p'] ? '1080p' : '720p';
}

/** True when the picked size is bigger than this device renders, so Topaz finishes it on the studio server. */
export function upscalesOnServer(resolution: Resolution): boolean {
  return needsUpscale(resolution);
}

/** How much bigger the studio makes this device's render to reach the size picked. */
export function upscaleFactor(resolution: Resolution, seconds = 0): number {
  return LONG_SIDE[resolution] / Math.min(LONG_SIDE[resolution], deviceExportSize(seconds));
}

export function exportDimensions(format: Format, resolution: Resolution = '1080p', seconds = 0): { width: number; height: number } {
  const aspect = aspectOf(format);
  // What this device renders: up to its own limit. 1440p and 4K are upscaled from it on the studio server.
  const longest = Math.min(LONG_SIDE[resolution], deviceExportSize(seconds));
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return aspect >= 1 ? { width: even(longest), height: even(longest / aspect) } : { width: even(longest * aspect), height: even(longest) };
}

/** The size the file comes out at: the size picked when Topaz upscales it, otherwise what this device renders. */
export function deliveredDimensions(format: Format, resolution: Resolution, seconds = 0): { width: number; height: number } {
  return upscalesOnServer(resolution) ? targetDimensions(format, resolution) : exportDimensions(format, resolution, seconds);
}

/** The size the artist picked, before any device limit. */
export function targetDimensions(format: Format, resolution: Resolution): { width: number; height: number } {
  const aspect = aspectOf(format);
  const longest = LONG_SIDE[resolution];
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return aspect >= 1 ? { width: even(longest), height: even(longest / aspect) } : { width: even(longest * aspect), height: even(longest) };
}

/** "keef-v2-full-song-reels.mp4": the version is in every file name, so files sort in order and never overwrite. */
export function exportFileName(title: string, format: Format, extension: string, version?: Pick<Version, 'n' | 'part' | 'title'>): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'showtime';
  return `${version ? versionSlug(title, version) : slug}-${FORMAT_FILE[format]}.${extension}`;
}

/** `quiet`: it's about to run again, so the artist isn't told it stopped. */
export function cancelExport(projectId: string, opts: { quiet?: boolean } = {}): void {
  const now = running.get(projectId);
  if (now && opts.quiet) quietly.add(now);
  now?.abort();
}

/** What's waiting for one to let go. */
const waiting = new Map<string, (() => void)[]>();
/** One that hasn't let go by now isn't going to. */
const LETS_GO_MS = 10_000;

function letGo(projectId: string): void {
  running.delete(projectId);
  const then = waiting.get(projectId) ?? [];
  waiting.delete(projectId);
  for (const run of then) run();
}

/**
 * Stops the one that's running, if there is one, and does this the moment it has let go. The next one starts by
 * itself as soon as it can, so anything that changes what's on it has to get in before that.
 */
export async function exportOver(projectId: string, then: () => void = () => {}): Promise<void> {
  if (!running.has(projectId)) return then();
  await new Promise<void>((done) => {
    let ran = false;
    const go = () => {
      if (ran) return;
      ran = true;
      then();
      done();
    };
    waiting.set(projectId, [...(waiting.get(projectId) ?? []), go]);
    setTimeout(go, LETS_GO_MS);
    cancelExport(projectId, { quiet: true });
  });
}

// ---------- Made ahead of time ----------

interface Making {
  of: string;
  controller: AbortController;
  /** How far along it is, for whoever's waiting on it by then. */
  at: number;
  tell?: (fraction: number) => void;
  done: Promise<void>;
}
const aheads = new Map<string, Making>();

/** What a hook's video is, and everything that's on it, boiled down to a few letters: the same letters, the same video. */
export function markOf(comp: Composition): string {
  // What else a line could be saying isn't on the video.
  const drawn = JSON.stringify({ ...comp, lyrics: comp.lyrics.map((l) => l.words) });
  let [a, b] = [5381, 52711];
  for (let i = 0; i < drawn.length; i++) {
    const c = drawn.charCodeAt(i);
    a = (Math.imul(a, 33) ^ c) >>> 0;
    b = (Math.imul(b, 31) + c) >>> 0;
  }
  return `${a.toString(36)}${b.toString(36)}`;
}

/** A lineup that takes longer than this isn't worth holding a video up for. */
const LINEUP_MS = 4000;

/**
 * The end of the video says who directed it, and right after a page opens nobody has said who that is yet. Without this
 * it went out with the wrong name on it, and one that was made ahead looked like a different video.
 */
async function knowDirector(): Promise<void> {
  let late: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([loadCast(), new Promise<void>((r) => (late = setTimeout(r, LINEUP_MS)))]);
  clearTimeout(late);
}

function hookToMake(project: Project): { comp: Composition; of: string; size: number } | undefined {
  const { formats, resolution } = project.exportState;
  if (!project.hook || !project.song || formats.length !== 1 || upscalesOnServer(resolution)) return undefined;
  const comp = buildComposition(project, { format: formats[0], effects: true, ...finishing(project) });
  return comp ? { comp, of: markOf(comp), size: Math.min(LONG_SIDE[resolution], deviceExportSize(runs(project))) } : undefined;
}

/**
 * Makes a hook's file while they're looking at it, before there's anybody to save it for. Signing in takes them off this
 * page and back, and then it's there. It's kept on this device like everything else they shoot. When it can't be made
 * now, it's made the usual way after.
 */
export async function makeAhead(projectId: string): Promise<void> {
  await knowDirector();
  const project = useApp.getState().projects[projectId];
  if (!project || project.job || project.exportState.done || running.has(projectId) || !canExport()) return;
  const want = hookToMake(project);
  if (!want) return;
  const now = aheads.get(projectId);
  if (now?.of === want.of) return now.done;
  if (now) {
    // Something on it changed. By the time that one has let go it may have changed again.
    now.controller.abort();
    await now.done;
    return makeAhead(projectId);
  }
  const before = project.exportState.ahead;
  const controller = new AbortController();
  const making: Making = { of: want.of, controller, at: 0, done: Promise.resolve() };
  aheads.set(projectId, making);
  const onProgress = (f: number) => {
    making.at = f;
    making.tell?.(f);
  };
  making.done = (async () => {
    try {
      if (before?.of === want.of && (await mediaBlob(before.mediaId))) return;
      const url = await songUrl(project.song!);
      if (!url) return;
      const made = await exportComposition(want.comp, url, { size: want.size, signal: controller.signal, behind: true, onProgress });
      const mediaId = await saveMedia(made.blob, 'export');
      useApp.getState().apply(projectId, (p) => setAhead(p, { of: want.of, size: want.size, mediaId, extension: made.extension }));
      if (before) void removeMedia(before.mediaId);
    } catch (err) {
      if (!controller.signal.aborted) console.warn('export: not made ahead', err);
    } finally {
      aheads.delete(projectId);
    }
  })();
  return making.done;
}

/** The one that was made ahead, when it's still this video. One that's nearly there is worth waiting for. */
async function madeAhead(project: Project, tell: (fraction: number) => void): Promise<MadeAhead | undefined> {
  const want = hookToMake(project);
  const now = aheads.get(project.id);
  if (now && now.of === want?.of) {
    now.tell = tell;
    tell(now.at);
  } else now?.controller.abort();
  await now?.done;
  const ahead = useApp.getState().projects[project.id]?.exportState.ahead;
  return want && ahead?.of === want.of && ahead.size >= want.size && (await mediaBlob(ahead.mediaId)) ? ahead : undefined;
}

export type ExportOutcome = 'done' | 'unpaid' | 'needServer' | 'failed' | 'cancelled' | 'busy';

/**
 * A signed-in artist's video is settled on the studio server before it renders: the free first one, its own
 * price, or the difference for one that grew. Charged once per video, so an export again, or a touch-up,
 * settles nothing new. A second try covers a dropped connection.
 */
async function settleOnServer(project: Project): Promise<'ok' | 'unpaid' | 'unreachable'> {
  const cfg = forProject(useServer.getState().config, project);
  if (!cfg) return 'unreachable';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await chargeVideoNow(cfg);
      return 'ok';
    } catch (err) {
      if (err instanceof StudioError && err.status === 402) return 'unpaid';
      if (err instanceof StudioError && err.status < 500) return 'unreachable';
    }
  }
  return 'unreachable';
}

/**
 * `audio` is the song player woken up inside the tap; one player carries every format. `behind`: something's playing on
 * the screen while it runs, so it makes room for that.
 */
export async function runExport(projectId: string, audio?: ExportAudio, opts: { behind?: boolean } = {}): Promise<ExportOutcome> {
  const app = useApp.getState();
  const project = app.projects[projectId];
  if (!project || !project.song || project.job || running.has(projectId)) return 'busy';

  if (!canExport()) {
    // No renderer on this device: the simulated export stands in until the studio server renders it.
    if (paidOnServer(project)) {
      app.apply(projectId, (p) => exportVideo(p, 0));
      return 'done';
    }
    return app.exportVideo(projectId) === 'started' ? 'done' : 'unpaid';
  }

  const resolution = project.exportState.resolution;
  const look = project.exportState.upscaler ?? 'clean';
  const renderLong = Math.min(LONG_SIDE[resolution] ?? LONG_SIDE['1080p'], deviceExportSize(runs(project)));
  const upscale = upscalesOnServer(resolution);
  const server = upscale ? upscaleServer(look, project) : undefined;
  // 1440p and 4K are only promised when a server can upscale them; nothing is charged without one.
  if (upscale && !server) return 'needServer';

  // A signed-in artist's video is paid on the server (when its live work started, or here before it
  // renders); the server charges any bigger size or max detail as the upscale starts.
  const onServer = paidOnServer(project);
  const controller = new AbortController();
  if (onServer) {
    running.set(projectId, controller);
    const settled = await settleOnServer(project).finally(() => letGo(projectId));
    if (settled === 'unpaid') return 'unpaid';
    // Called off while the studio was being asked: it's settled, and the next go settles nothing new.
    if (controller.signal.aborted) return 'cancelled';
    if (settled === 'unreachable') {
      app.apply(projectId, exportNotSettled);
      return 'failed';
    }
  }
  const cost = onServer ? 0 : app.chargeExport(projectId);
  if (cost === null) return 'unpaid';
  const exportId = `${projectId}-${Date.now()}`;
  const formats = project.exportState.formats;
  running.set(projectId, controller);
  const sleep = stayAwake('export');
  app.apply(projectId, (p) => exportVideo(p, cost, { external: true }));

  let lastReport = 0;
  let lastLabel = '';
  const report = (fraction: number, label: string) => {
    const now = Date.now();
    // A new step always shows; within a step, a few updates a second is plenty.
    if (now - lastReport < 250 && fraction < 1 && label === lastLabel) return;
    lastReport = now;
    lastLabel = label;
    // Full means done: the last of it is putting the file together.
    const last = fraction >= 0.99;
    useApp.getState().apply(projectId, (p) => setJobProgress(p, last ? 0.99 : fraction, last ? 'Last touches. Keep this tab open.' : label));
  };
  // Rendering is the first part of the bar; with an upscale, Topaz takes the rest.
  const renderShare = upscale ? 0.4 : 1;

  try {
    await knowDirector();
    const ahead = await madeAhead(project, (f) => report(f, 'Rendering your video. Keep this tab open.'));
    if (controller.signal.aborted) throw new Error('called off');
    if (ahead) {
      const state = useApp.getState();
      state.apply(projectId, (p) => setAhead(deliverAt(p, LONG_SIDE[resolution] > ahead.size ? renderedResolution(ahead.size) : resolution), undefined));
      state.apply(projectId, (p) => setExportFiles(p, [{ format: formats[0], mediaId: ahead.mediaId, extension: ahead.extension }]));
      state.apply(projectId, finishJob);
      return 'done';
    }
    const url = await songUrl(project.song);
    if (!url) throw new Error('The song file is missing on this device.');
    const rendered: { format: Format; blob: Blob; extension: string }[] = [];
    for (let i = 0; i < formats.length; i++) {
      const format = formats[i];
      const comp = buildComposition(project, { format, effects: true, ...finishing(project) });
      if (!comp) throw new Error('There is nothing to render yet.');
      const label = formats.length === 1 ? 'Rendering your video. Keep this tab open.' : `Rendering format ${i + 1} of ${formats.length}. Keep this tab open.`;
      const result = await exportComposition(comp, url, {
        size: renderLong,
        audio,
        signal: controller.signal,
        behind: opts.behind,
        onProgress: (f) => report(((i + f) / formats.length) * renderShare, label),
      });
      rendered.push({ format, blob: result.blob, extension: result.extension });
    }

    let delivered = rendered;
    let upscaleError: string | undefined;
    if (upscale && server) {
      const range = project.range ?? { start: 0, end: project.song.durationSec };
      const seconds = Math.max(5, range.end - range.start);
      const phaseLabel = (phase: UpscalePhase, i: number) => {
        const which = formats.length === 1 ? '' : ` (${i + 1} of ${formats.length})`;
        if (phase === 'upload') return `Sending it to the upscaler${which}. Keep this tab open.`;
        if (phase === 'waiting') return `Waiting for the upscaler${which}. Keep this tab open.`;
        if (phase === 'upscaling') return `Upscaling to ${resolution}${which}. Keep this tab open.`;
        return `Bringing back the ${resolution} file${which}.`;
      };
      const phaseStart: Record<UpscalePhase, number> = { upload: 0, waiting: 0.15, upscaling: 0.15, download: 0.9 };
      const phaseSpan: Record<UpscalePhase, number> = { upload: 0.15, waiting: 0.75, upscaling: 0.75, download: 0.1 };
      try {
        const out: typeof rendered = [];
        for (let i = 0; i < rendered.length; i++) {
          const r = rendered[i];
          const blob = await upscaleVideo(server, r.blob, {
            look,
            factor: upscaleFactor(resolution, runs(project)),
            filename: `${FORMAT_FILE[r.format]}.${r.extension}`,
            exportId,
            seconds,
            signal: controller.signal,
            // A rough guess for the bar: Starlight rebuilds every frame and takes several times longer.
            expectSec: seconds * (look === 'detail' ? 4 : 1.5),
            keepAudio,
            onProgress: (phase, f) => report(renderShare + ((i + phaseStart[phase] + phaseSpan[phase] * f) / rendered.length) * (1 - renderShare), phaseLabel(phase, i)),
          });
          out.push({ format: r.format, blob, extension: 'mp4' });
        }
        delivered = out;
      } catch (err) {
        if (controller.signal.aborted) throw err;
        // The render on this device is still good: deliver it, and hand back what the upscale cost.
        upscaleError = (err as Error)?.message || 'the upscale stopped';
      }
    }

    const files: { format: Format; mediaId: string; extension: string }[] = [];
    for (const d of delivered) files.push({ format: d.format, mediaId: await saveMedia(d.blob, 'export'), extension: d.extension });
    const state = useApp.getState();
    // What came out without an upscale is what this device rendered: a phone's 1080p is 720p.
    if (!upscale) state.apply(projectId, (p) => deliverAt(p, LONG_SIDE[resolution] > renderLong ? renderedResolution(renderLong) : resolution));
    if (upscaleError) {
      const smaller = renderedResolution(renderLong);
      const refund = Math.max(0, cost - exportCost({ ...project, exportState: { ...project.exportState, resolution: smaller } }));
      if (refund > 0) state.addToBalance(refund);
      state.apply(projectId, (p) => upscaleFailed(p, smaller, upscaleError!, refund));
    }
    state.apply(projectId, (p) => setExportFiles(p, files));
    state.apply(projectId, finishJob);
    return 'done';
  } catch (err) {
    const cancelled = controller.signal.aborted;
    const state = useApp.getState();
    state.addToBalance(cost);
    const back = cost > 0 ? ` Your ${usd(cost)} is back.` : '';
    state.apply(projectId, (p) => failJob(p, cancelled ? `the export was cancelled.${back}` : `${(err as Error)?.message ?? 'the render stopped.'}${back}`, { stopped: cancelled, quiet: cancelled && quietly.has(controller) }));
    return cancelled ? 'cancelled' : 'failed';
  } finally {
    letGo(projectId);
    sleep();
    // One more video the director knows about.
    catchUp();
    // The server may have charged a bigger size or max detail: show the balance it has now.
    if (onServer) void refreshAccount();
  }
}

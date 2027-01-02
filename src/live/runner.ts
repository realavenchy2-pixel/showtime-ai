import { addDirectorMessage, brollOwes, failJob, finishJob, setBrollSfx, setJobProgress, sfxToMake, switchProgress, updateBroll, updateShot } from '@/engine/actions';
import { handsOf, playedOver, startsIn } from '@/engine/bandShots';
import { brollPrompt } from '@/engine/broll';
import type { BrollIdea, Project } from '@/engine/types';
import { HANDLE_SEC } from '@/engine/switchx';
import { hears, wantsParts } from '@/engine/parts';
import { cutPart } from '@/media/audio';
import { mediaBlob, saveMedia } from '@/media/library';
import { lineUp } from '@/media/lineUp';
import { cutOf } from '@/media/parts';

import { brollStatus, createUpload, fetchRender, putFile, sfxStatus, songUpload, startBroll, startSfx, startSwitch, StudioError, switchStatus, type Played, type RemoteJob, type ServerConfig } from './client';
import { JobFailed, jobName, startOnce } from './jobs';
import { takeApart } from './parts';
import { makeRoomShot, needsRoom, roomPicture } from './room';
import { trimShot } from './trim';

// Runs a project's live jobs against the studio server and reports back through the engine.
// The engine starts a job marked `external`; this picks it up, does the provider work,
// and finishes it with the same transitions the simulation uses.

export interface RunnerHost {
  project: (id: string) => Project | undefined;
  apply: (id: string, fn: (p: Project) => Project) => void;
  /** Every video on this device, for what was made for another one of the same song. */
  all?: () => Project[];
}

/** Shots sent to the provider at once from this device. Uploads are the bottleneck, not the provider. */
const SHOT_WORKERS = 3;
export const POLL_MS = 4000;
/** Frames kept free under the provider's cap, in case a phone's frame rate wobbles. */
const FRAME_MARGIN = 2;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const words = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

export async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

/** Lets `size` pieces of work through at once, in the order they asked, whoever's asking. */
export function gate(size: number): <T>(work: () => Promise<T>) => Promise<T> {
  let free = size;
  const line: (() => void)[] = [];
  return async (work) => {
    if (free > 0) free -= 1;
    else await new Promise<void>((go) => line.push(go));
    try {
      return await work();
    } finally {
      const next = line.shift();
      if (next) next();
      else free += 1;
    }
  };
}

/** Asks for a job's status until it is ready or failed. A few dropped answers in a row are tolerated. */
export async function waitFor(read: () => Promise<RemoteJob>, alive: () => boolean, onProgress: (fraction: number) => void, pollMs: number): Promise<RemoteJob | undefined> {
  let misses = 0;
  let guess = 0;
  while (alive()) {
    await sleep(pollMs);
    if (!alive()) return undefined;
    let status: RemoteJob;
    try {
      status = await read();
      misses = 0;
    } catch (err) {
      misses += 1;
      if (misses >= 5) throw err;
      continue;
    }
    if (status.status === 'failed') throw new JobFailed(status.error ?? 'The render failed.');
    if (status.status === 'ready') return status;
    // Providers that don't report progress still get a bar that creeps forward.
    guess = Math.min(0.9, guess + 0.04);
    onProgress(status.progress ?? guess);
  }
  return undefined;
}

export async function runSwitch(host: RunnerHost, cfg: ServerConfig, projectId: string, jobId: string, pollMs = POLL_MS): Promise<void> {
  const get = () => host.project(projectId);
  const alive = () => get()?.job?.id === jobId;
  const report = (shotId: string, patch: Parameters<typeof updateShot>[2]) => host.apply(projectId, (p) => switchProgress(updateShot(p, shotId, patch)));
  const refUploads = new Map<string, Promise<string | undefined>>();

  const uploadRef = (mediaId: string | undefined): Promise<string | undefined> => {
    if (!mediaId) return Promise.resolve(undefined);
    let pending = refUploads.get(mediaId);
    if (!pending) {
      pending = (async () => {
        const blob = await mediaBlob(mediaId);
        if (!blob) return undefined;
        const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
        const slot = await createUpload(cfg, `reference.${ext}`);
        await putFile(cfg, slot.uploadUrl, blob, blob.type || 'image/jpeg');
        return slot.uri;
      })();
      refUploads.set(mediaId, pending);
    }
    return pending;
  };

  const runShot = async (shotId: string) => {
    const p = get();
    const shot = p?.shots.find((s) => s.id === shotId);
    if (!p || !shot || !alive()) return;
    let remoteId = shot.remoteId;

    if (!remoteId) {
      report(shotId, { status: 'rendering', progress: 0.02 });
      const take = p.takes.find((t) => t.id === shot.takeId);
      const look = p.looks[shot.sectionId];
      const source = take?.mediaId ? await mediaBlob(take.mediaId) : undefined;
      if (!take || !source) throw new Error('The footage for this shot is not on this device.');
      if (!look) throw new Error('This shot has no look.');

      const from = take.mediaOffsetSec + (shot.start - take.start);
      const seconds = Math.min(shot.end - shot.start, (p.switchSettings.maxFrames - FRAME_MARGIN) / shot.fps);
      const clip = await trimShot(source, from, from + seconds, shot.fps, `shot-${shot.n}`);
      if (!alive()) return;
      report(shotId, { progress: 0.08 });

      const slot = await createUpload(cfg, clip.filename);
      await putFile(cfg, slot.uploadUrl, clip.blob, clip.contentType);
      const refs = (await Promise.all(look.refs.slice(0, p.switchSettings.maxRefs).map((r) => (r.remoteUri ? Promise.resolve(r.remoteUri) : uploadRef(r.mediaId))))).filter((x): x is string => !!x);
      if (!alive()) return;
      report(shotId, { progress: 0.16 });

      // Pointing at a subject and custom mattes need a matte upload, which the app does not have yet.
      const alphaMode = p.switchSettings.alphaMode === 'fill' ? 'fill' : 'auto';
      const started = await startOnce(() => startSwitch(cfg, {
        sourceUri: slot.uri,
        prompt: look.prompt,
        referenceUris: refs,
        alphaMode,
        resolution: p.switchSettings.resolution,
        idempotencyKey: `${projectId}:${shotId}:${jobId}`,
        // The seconds of video this shot covers (its handles aside) count toward the switched
        // minutes once per shot: a redo of the same shot counts nothing more.
        seconds: Math.max(0.5, Math.round((shot.end - shot.start - 2 * HANDLE_SEC) * 10) / 10),
        meterKey: shotId,
      }), alive, pollMs);
      remoteId = started.id;
      report(shotId, { remoteId, progress: 0.2 });
    }

    const id = remoteId;
    const done = await waitFor(() => switchStatus(cfg, id), alive, (f) => report(shotId, { progress: 0.2 + 0.72 * f }), pollMs);
    if (!done) return;
    if (!done.renderUrl) throw new Error('The switch finished without a video.');
    report(shotId, { progress: 0.95 });
    const render = await fetchRender(cfg, done.renderUrl);
    const renderMediaId = await saveMedia(render, 'clip');
    report(shotId, { status: 'ready', progress: 1, renderUrl: done.renderUrl, alphaUrl: done.alphaUrl, renderMediaId, error: undefined });
  };

  const waiting = (get()?.shots ?? []).filter((s) => s.status === 'queued' || s.status === 'rendering').map((s) => s.id);
  await pool(waiting, SHOT_WORKERS, async (shotId) => {
    try {
      await runShot(shotId);
    } catch (err) {
      if (alive()) report(shotId, { status: 'failed', error: words(err) });
    }
  });
  // If every shot was already settled, this still closes the job.
  if (alive()) host.apply(projectId, (p) => switchProgress(p));
}

/** What a close-up of the band needs to be played to the song. Nothing without a picture of their room: then it's a clip like any other. */
async function playedFor(cfg: ServerConfig, p: Project, idea: BrollIdea): Promise<Played | undefined> {
  const who = handsOf(idea);
  if (!p.song || !who) return undefined;
  const room = await roomPicture(p);
  const { from, seconds, beats } = playedOver(p.song, idea);
  // Only their own part of it, when the song's been taken apart: nobody drums to somebody's voice.
  const part = room && ((await cutOf(p.song, hears(who), from, from + seconds)) ?? (await cutPart(p.song, from, from + seconds)));
  if (!room || !part) return undefined;
  const slot = await songUpload(cfg, { filename: 'part.wav', contentType: 'audio/wav' });
  await putFile(cfg, slot.uploadUrl, part, 'audio/wav');
  return { room, audioUrl: slot.fileUrl, bpm: p.song.bpm, beats };
}

export async function runBroll(host: RunnerHost, cfg: ServerConfig, projectId: string, jobId: string, pollMs = POLL_MS): Promise<void> {
  const get = () => host.project(projectId);
  const alive = () => get()?.job?.id === jobId;
  // The band's close-ups all come from one picture of their room, so that's made first.
  const before = get();
  const band = !!before && before.broll.ideas.some((i) => i.keep && i.status === 'idea' && !i.remoteId && i.at !== undefined && handsOf(i));
  // And the song comes apart, so each of them plays to their own part of it.
  const [room, parts] = [!!before && needsRoom(before), band && !!before.live?.split && wantsParts(before)];
  if (before?.job && (room || parts)) {
    const { label } = before.job;
    const say = (what: string) => host.apply(projectId, (p) => (p.job?.id === jobId ? setJobProgress(p, 0, what) : p));
    say('Getting your band ready');
    await Promise.all([room && makeRoomShot(host, cfg, projectId).catch(() => undefined), parts && takeApart(host, cfg, projectId, { pollMs }).catch(() => false)]);
    say(label);
  }
  const p0 = get();
  if (!p0 || !alive()) return;
  // Only cutaways with a place in the video: anything else would be paid for and never shown.
  const ideas = p0.broll.ideas.filter((i) => i.keep && i.status === 'idea' && !i.clipId && i.at !== undefined);
  // Cutaways come in the video's main frame.
  const aspect = p0.formats[0] ?? '16:9';
  let finished = 0;
  const failures: string[] = [];
  /** The studio's limit, in its own words, once something ran into it. */
  let spent: string | undefined;
  /** It isn't paid for yet: nothing's dropped, it all waits. */
  let owes = false;

  await pool(ideas, 2, async (idea) => {
    if (!alive() || owes) return;
    try {
      // A clip already started (the tab reloaded mid-render) is picked back up, never paid for twice.
      const played = idea.remoteId ? undefined : await playedFor(cfg, p0, idea).catch(() => undefined);
      const over = p0.song && handsOf(idea) ? playedOver(p0.song, idea) : undefined;
      const ask = played && over ? { model: idea.model, prompt: idea.shot, durationSec: over.seconds, aspect } : { model: idea.model, prompt: brollPrompt(p0, idea), durationSec: idea.durationSec, aspect };
      let job: RemoteJob = idea.remoteId ? { id: idea.remoteId, status: 'rendering' } : await startOnce(() => startBroll(cfg, { ...ask, played, jobId: jobName(idea.id, ask, idea.tries) }), alive, pollMs);
      if (!idea.remoteId && job.status !== 'ready') host.apply(projectId, (p) => updateBroll(p, idea.id, { remoteId: job.id }));
      if (job.status !== 'ready') {
        const id = job.id;
        const done = await waitFor(() => brollStatus(cfg, id), alive, () => undefined, pollMs);
        if (!done) return;
        job = done;
      }
      const address = job.url ?? job.dataUrl;
      if (!address) throw new Error('The clip came back empty.');
      const clip = await fetchRender(cfg, address);
      // Played to the song, it's slid to where its own sound says it is.
      const inAt = over && p0.song ? startsIn(idea, (await lineUp(clip, p0.song, over.from, hears(handsOf(idea)!))) ?? over.from, over.seconds) : undefined;
      const mediaId = await saveMedia(clip, 'clip');
      host.apply(projectId, (p) => updateBroll(p, idea.id, { mediaId, url: job.url, remoteId: job.id, ...(inAt === undefined ? {} : { inAt }), ...(played && p0.room ? { roomId: p0.room.mediaId } : {}) }));
    } catch (err) {
      if (err instanceof StudioError && err.status === 402) {
        owes = true;
        return;
      }
      failures.push(words(err));
      if (err instanceof StudioError && err.code === 'SPEND_LIMIT') spent = err.message;
      // It came back with nothing: turned on again, it's made from scratch instead of waited on forever.
      host.apply(projectId, (p) => updateBroll(p, idea.id, { keep: false, failed: true, ...(err instanceof JobFailed ? { remoteId: undefined, tries: (idea.tries ?? 0) + 1 } : {}) }));
    }
    finished += 1;
    if (alive()) host.apply(projectId, (p) => setJobProgress(p, finished / ideas.length, `Generating b-roll, ${finished} of ${ideas.length} back`));
  });

  if (!alive()) return;
  if (owes) return host.apply(projectId, brollOwes);
  if (ideas.length > 0 && failures.length === ideas.length) host.apply(projectId, (p) => failJob(p, spent ?? `the b-roll did not render (${failures[0]}). Cutting without it.`));
  else host.apply(projectId, (p) => finishJob(spent ? addDirectorMessage(p, spent, { stage: 'broll' }) : p));
  if (host.project(projectId)?.fx.sfx) void runSfx(host, cfg, projectId, pollMs).catch(() => undefined);
}

const sounding = new Set<string>();

/**
 * Premium sound effects: for each kept cutaway that has a generated clip and no sound yet, the server
 * makes sound from the clip and it's saved on this device for the export to mix under the song.
 * A cutaway whose sound doesn't come back just plays with the song alone.
 */
export async function runSfx(host: RunnerHost, cfg: ServerConfig, projectId: string, pollMs = POLL_MS): Promise<void> {
  const p0 = host.project(projectId);
  if (!p0) return;
  const todo = sfxToMake(p0).filter((i) => /^https:\/\//.test(i.url ?? '') && !sounding.has(`${projectId}:${i.id}`));
  if (todo.length === 0) return;
  const still = () => !!host.project(projectId)?.fx.sfx;
  await pool(todo, 2, async (idea) => {
    const key = `${projectId}:${idea.id}`;
    sounding.add(key);
    host.apply(projectId, (p) => setBrollSfx(p, idea.id, { sfxState: 'making' }));
    try {
      const ask = { videoUrl: idea.url!, prompt: idea.shot, durationSec: idea.durationSec };
      let job = await startOnce(() => startSfx(cfg, { ...ask, jobId: jobName(`${idea.id}:sound`, ask, idea.tries) }), still, pollMs);
      if (job.status !== 'ready') {
        const id = job.id;
        const done = await waitFor(() => sfxStatus(cfg, id), still, () => undefined, pollMs);
        if (!done) {
          host.apply(projectId, (p) => setBrollSfx(p, idea.id, {}));
          return;
        }
        job = done;
      }
      if (!job.url) throw new Error('The sound came back empty.');
      const sfxMediaId = await saveMedia(await fetchRender(cfg, job.url), 'sound');
      host.apply(projectId, (p) => setBrollSfx(p, idea.id, { sfxMediaId }));
    } catch (err) {
      host.apply(projectId, (p) => setBrollSfx(err instanceof JobFailed ? updateBroll(p, idea.id, { tries: (idea.tries ?? 0) + 1 }) : p, idea.id, { sfxState: 'failed' }));
    } finally {
      sounding.delete(key);
    }
  });
}

const running = new Map<string, string>();

/**
 * Looks at one project and, if it has a live job nobody is working on, starts working on it.
 * Safe to call on every store change.
 */
export function pickUp(host: RunnerHost, cfg: ServerConfig | undefined, p: Project): void {
  const job = p.job;
  if (!job?.external || p.pipeline !== 'live' || (job.stage !== 'switch' && job.stage !== 'broll')) return;
  if (running.get(p.id) === job.id) return;
  if (!cfg) {
    host.apply(p.id, (x) => failJob(x, 'the studio server is not connected. Check it under Account, then redo.'));
    return;
  }
  running.set(p.id, job.id);
  const work = job.stage === 'switch' ? runSwitch(host, cfg, p.id, job.id) : runBroll(host, cfg, p.id, job.id);
  void work
    .catch((err) => {
      if (host.project(p.id)?.job?.id === job.id) host.apply(p.id, (x) => failJob(x, words(err)));
    })
    .finally(() => {
      if (running.get(p.id) === job.id) running.delete(p.id);
    });
}

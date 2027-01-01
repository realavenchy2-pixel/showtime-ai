import {
  animeAims,
  animeMedia,
  animeStopped,
  animeWriteFailed,
  animeWriting,
  boardAsk,
  heroDrawn,
  heroFailed,
  heroMaking,
  heroCheck,
  heroIsMe,
  redoHero,
  redoShotOf,
  setAnimeBoard,
  shotDone,
  shotDrawn,
  shotFailed,
  shotMaking,
  shotMoved,
  shotStarted,
  shotWritten,
} from '@/engine/anime';
import type { AnimeShot, Project } from '@/engine/types';
import { plainWords } from '@/engine/whitelabel';
import { mediaBlob, removeMedia, saveMedia } from '@/media/library';
import { keepPicture, pictureData } from '@/media/pictures';

import { brollStatus, drawPicture, fetchRender, rewriteBoardShot, startMotion, StudioError, writeBoard, type ServerConfig } from './client';
import { JobFailed, jobName, startOnce } from './jobs';
import { gate, POLL_MS, waitFor, words, type RunnerHost } from './runner';

// Makes an anime snippet on the studio: the storyboard, the hero, a drawing for each shot with that hero in
// it, and the motion, which starts on each one as soon as it's drawn. It lives outside any screen, so it carries on while the artist is somewhere else, and
// a shot that was already moving when the page closed is picked back up, never paid for twice.

/** Drawings at once. The painters allow a few a minute, and the wait is a minute either way. */
const DRAWING = 3;
/** Shots moving at once. They wait in line at the studio, not here. */
const MOVING = 5;
/** How big a picture goes up: enough to keep a face, small enough for one request. */
const SENT = 1280;

/** `spent`: the video's used what it comes with, or the studio's done for today. */
export type AnimeOutcome = 'done' | 'failed' | 'busy' | 'unpaid' | 'signIn' | 'spent';

/** What's being made right now, by project and shot: two taps, or two screens, never make it twice. */
const busy = new Set<string>();
const heroes = new Map<string, Promise<void>>();
/** How many runs a project has going here. While there's one, it isn't picked up again. */
const runs = new Map<string, number>();

/** Counts a run in and out. When the last one's done, there's nothing left to wait on. */
async function during<T>(host: RunnerHost, id: string, goal: 'board' | 'hero' | 'art' | 'clip', run: () => Promise<T>): Promise<T> {
  runs.set(id, (runs.get(id) ?? 0) + 1);
  // Bringing it to life is further along than drawing it.
  host.apply(id, (p) => (goal === 'art' && p.anime?.goal === 'clip' ? p : animeAims(p, goal)));
  try {
    return await run();
  } finally {
    const left = (runs.get(id) ?? 1) - 1;
    if (left) runs.set(id, left);
    else {
      runs.delete(id);
      host.apply(id, (p) => animeAims(p, undefined));
    }
  }
}

/** Nothing else would get through either: the rest waits instead of failing one by one. */
function stopsAll(err: unknown): AnimeOutcome | undefined {
  if (!(err instanceof StudioError)) return undefined;
  if (err.status === 402) return 'unpaid';
  if (err.status === 401) return 'signIn';
  return err.code === 'SPEND_LIMIT' ? 'spent' : undefined;
}

/** Why, as a sentence of its own: a name that was taken out can leave it starting small. */
const why = (err: unknown) => {
  const text = plainWords(words(err)).trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};
/** Changes the project, and clears what it no longer uses off the device. */
function change(host: RunnerHost, id: string, fn: (p: Project) => Project): void {
  const before = animeMedia(host.project(id));
  host.apply(id, fn);
  const after = host.project(id);
  if (!after) return;
  const kept = new Set(animeMedia(after));
  for (const mediaId of before) if (!kept.has(mediaId)) void removeMedia(mediaId).catch(() => undefined);
}

/** A picture on this device, ready to send. */
async function sent(mediaId: string | undefined, longest = SENT): Promise<string | undefined> {
  const blob = mediaId ? await mediaBlob(mediaId) : undefined;
  return blob ? pictureData(blob, longest) : undefined;
}

const shotOf = (host: RunnerHost, id: string, shotId: string): AnimeShot | undefined => host.project(id)?.anime?.shots.find((s) => s.id === shotId);
const aspectOf = (p: Project) => (p.formats[0] === '16:9' ? '16:9' : '9:16');

/** Has the director write the storyboard for this part of the song. */
export function writeStoryboard(host: RunnerHost, cfg: ServerConfig, id: string, opts: { pollMs?: number } = {}): Promise<AnimeOutcome> {
  const p = host.project(id);
  if (!p?.anime || p.anime.writing || p.anime.begun || runs.get(id)) return Promise.resolve('busy');
  return during(host, id, 'board', () => storyboard(host, cfg, p, opts.pollMs ?? POLL_MS));
}

async function storyboard(host: RunnerHost, cfg: ServerConfig, p: Project, pollMs: number): Promise<AnimeOutcome> {
  const { id } = p;
  const { hero, boards } = p.anime!;
  change(host, id, animeWriting);
  try {
    const photo = hero.who === 'me' ? await sent(hero.photoId, 1024) : undefined;
    const ask = boardAsk(p);
    // The same name for the same ask: a phone that went to sleep on it gets the one that was written.
    const jobId = jobName('board', [ask, hero.photoId], boards);
    const out = await startOnce(() => writeBoard(cfg, { ...ask, ...(photo ? { photo } : {}), jobId }), () => !!host.project(id)?.anime?.writing, pollMs);
    change(host, id, (x) => setAnimeBoard(x, out));
    return 'done';
  } catch (err) {
    const stop = stopsAll(err);
    change(host, id, (x) => (stop === 'unpaid' || stop === 'signIn' ? animeStopped(x) : animeWriteFailed(x, why(err))));
    return stop ?? 'failed';
  }
}

/** The one hero every shot is drawn from. Asked for twice, it's the same drawing being waited on. */
function drawHero(host: RunnerHost, cfg: ServerConfig, id: string): Promise<void> {
  const running = heroes.get(id);
  if (running) return running;
  const work = (async () => {
    const a = host.project(id)?.anime;
    if (!a || a.hero.art) return;
    const { hero, style } = a;
    const tries = hero.tries ?? 0;
    const same = () => (host.project(id)?.anime?.hero.tries ?? 0) === tries;
    change(host, id, heroMaking);
    try {
      const photo = hero.who === 'me' ? await sent(hero.photoId, 1024) : undefined;
      const jobId = jobName('hero', [style, hero.look, hero.photoId], tries);
      const { dataUrl } = await startOnce(() => drawPicture(cfg, { what: 'hero', style, hero: hero.look, photo, redo: !!hero.second, jobId }), same);
      const art = await keepPicture(dataUrl, { thumb: true });
      if (same()) change(host, id, (p) => heroDrawn(p, art));
      else void removeMedia(art.mediaId).catch(() => undefined);
    } catch (err) {
      if (!stopsAll(err)) change(host, id, (p) => heroFailed(p, why(err)));
      throw err;
    }
  })().finally(() => heroes.delete(id));
  heroes.set(id, work);
  return work;
}

/** One shot's first frame, with the hero in it. The first one drawn shows the rest what the place looks like. */
async function drawShot(host: RunnerHost, cfg: ServerConfig, id: string, shotId: string): Promise<void> {
  const p = host.project(id);
  const a = p?.anime;
  const shot = shotOf(host, id, shotId);
  if (!p || !a?.hero.art || !shot || shot.art) return;
  const tries = shot.tries ?? 0;
  /** It's still this one they're waiting on, not one they've asked for since. */
  const same = () => {
    const now = shotOf(host, id, shotId);
    return !!now && (now.tries ?? 0) === tries;
  };
  change(host, id, (x) => shotMaking(x, shotId, 'art'));
  const near = a.shots.find((s) => s.id !== shotId && s.art)?.art?.mediaId;
  const [heroArt, seen] = await Promise.all([sent(a.hero.art.mediaId), sent(near, 1024)]);
  if (!heroArt) throw new Error('The hero is missing on this device. Draw the hero again.');
  const ask = { style: a.style, mode: shot.play?.mode, hero: a.hero.look, world: a.world, frame: shot.frame, camera: shot.camera, aspect: aspectOf(p) };
  const jobId = jobName(shotId, [ask, a.hero.art.mediaId], tries);
  const { dataUrl } = await startOnce(() => drawPicture(cfg, { what: 'shot', ...ask, heroArt, seen, redo: shot.second === 'art', jobId }), same);
  const i = a.shots.findIndex((s) => s.id === shotId);
  // The first and the last can stand for the whole thing on the home screen.
  const art = await keepPicture(dataUrl, { thumb: i === 0 || i === a.shots.length - 1 });
  if (same()) change(host, id, (x) => shotDrawn(x, shotId, art));
  else void removeMedia(art.mediaId).catch(() => undefined);
}

/** Brings one drawing to life. If the first engine gives up on it, the other one gets a go before anyone hears about it. */
async function moveShot(host: RunnerHost, cfg: ServerConfig, id: string, shotId: string, pollMs: number): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const p = host.project(id);
    const shot = shotOf(host, id, shotId);
    if (!p || !shot?.art || shot.clip) return;
    const art = shot.art.mediaId;
    const alive = () => shotOf(host, id, shotId)?.art?.mediaId === art;
    const tries = (shot.tries ?? 0) + attempt;
    let remoteId = attempt === 0 ? shot.remoteId : undefined;
    try {
      if (!remoteId) {
        change(host, id, (x) => shotMaking(x, shotId, 'clip'));
        const still = await sent(art);
        if (!still) throw new Error('This drawing is missing on this device. Draw it again.');
        const ask = { style: p.anime?.style, mode: shot.play?.mode, motion: shot.motion, camera: shot.camera, seconds: Math.round((shot.end - shot.start + 0.2) * 10) / 10, aspect: aspectOf(p), backup: (shot.second === 'clip') !== attempt > 0 };
        const job = await startOnce(() => startMotion(cfg, { ...ask, still, jobId: jobName(`${shotId}:move`, [ask, art], tries) }), alive, pollMs);
        remoteId = job.id;
        change(host, id, (x) => shotStarted(x, shotId, job.id));
      }
      const running = remoteId;
      const done = await waitFor(() => brollStatus(cfg, running), alive, () => undefined, pollMs);
      if (!done) return;
      if (!done.url) throw new JobFailed('It came back empty.');
      const mediaId = await saveMedia(await fetchRender(cfg, done.url), 'clip');
      if (alive()) change(host, id, (x) => shotMoved(x, shotId, { mediaId, url: done.url }));
      return;
    } catch (err) {
      if (!(err instanceof JobFailed) || attempt > 0) throw err;
    }
  }
}

/**
 * Brings the snippet, or some of its shots, up to `goal`: drawn, or moving. What's there already stays, so
 * it's also how a stopped run carries on.
 */
export function bringAnime(host: RunnerHost, cfg: ServerConfig, id: string, goal: 'hero' | 'art' | 'clip', opts: { only?: string[]; pollMs?: number } = {}): Promise<AnimeOutcome> {
  return during(host, id, goal, () => bring(host, cfg, id, goal, opts));
}

async function bring(host: RunnerHost, cfg: ServerConfig, id: string, goal: 'hero' | 'art' | 'clip', opts: { only?: string[]; pollMs?: number }): Promise<AnimeOutcome> {
  const pollMs = opts.pollMs ?? POLL_MS;
  const todo = (what: 'art' | 'clip') => (host.project(id)?.anime?.shots ?? []).filter((s) => (!opts.only || opts.only.includes(s.id)) && !(what === 'art' ? s.art : shotDone(s)));
  let stopped: { as: AnimeOutcome; err: unknown } | undefined;
  let failed = false;
  const stop = (err: unknown): boolean => {
    const as = stopsAll(err);
    if (as) stopped ??= { as, err };
    return !!as;
  };
  const one = async (shotId: string, what: 'art' | 'clip') => {
    const key = `${id}:${shotId}`;
    if (stopped || busy.has(key)) return;
    busy.add(key);
    try {
      await drawShot(host, cfg, id, shotId);
      if (what === 'clip') await moveShot(host, cfg, id, shotId, pollMs);
    } catch (err) {
      if (!stop(err)) {
        failed = true;
        change(host, id, (p) => shotFailed(p, shotId, why(err)));
      }
    } finally {
      busy.delete(key);
    }
  };
  if (goal !== 'hero' && !todo(goal).length) return 'done';
  try {
    await drawHero(host, cfg, id);
    // Every shot's made around this one, so they get to say that's the one first.
    if (goal === 'hero') {
      change(host, id, heroCheck);
      return 'done';
    }
    const drawing = gate(DRAWING);
    const moving = gate(MOVING);
    // One goes first: the rest are drawn to look like they're from the same place.
    const first = todo('art')[0];
    if (first && !host.project(id)?.anime?.shots.some((s) => s.art)) await one(first.id, 'art');
    // Nobody waits for the others: each one moves as soon as it's drawn, so there's something to watch while the rest are made.
    await Promise.all(
      todo(goal).map(async ({ id: shotId }) => {
        if (!shotOf(host, id, shotId)?.art) await drawing(() => one(shotId, 'art'));
        if (goal === 'clip' && shotOf(host, id, shotId)?.art) await moving(() => one(shotId, 'clip'));
      }),
    );
  } catch (err) {
    if (!stop(err)) failed = true;
  }
  if (stopped) {
    const { as, err } = stopped;
    change(host, id, (p) => animeStopped(p, as === 'spent' ? why(err) : undefined));
    return as;
  }
  return failed ? 'failed' : 'done';
}

/** How far this shot had got, so a redo takes it back there: with the others moving, a new drawing moves too. */
function reached(p: Project | undefined, shotId: string): 'art' | 'clip' | undefined {
  const shots = p?.anime?.shots ?? [];
  const shot = shots.find((s) => s.id === shotId);
  if (!shot) return undefined;
  if (shotDone(shot) || shots.some((s) => shotDone(s) || s.making === 'clip')) return 'clip';
  return shot.art || shots.some((s) => s.art) ? 'art' : undefined;
}

/** One shot again: a new drawing, or the same drawing moving another way. */
export async function redoShot(host: RunnerHost, cfg: ServerConfig, id: string, shotId: string, what: 'art' | 'clip', opts: { pollMs?: number } = {}): Promise<AnimeOutcome> {
  if (busy.has(`${id}:${shotId}`)) return 'busy';
  const goal = what === 'clip' ? 'clip' : (reached(host.project(id), shotId) ?? 'art');
  change(host, id, (p) => redoShotOf(p, shotId, what));
  return bringAnime(host, cfg, id, goal, { ...opts, only: [shotId] });
}

/** One shot, a different idea: the director writes it again, and it's made again as far as it had got. */
export async function rewriteShot(host: RunnerHost, cfg: ServerConfig, id: string, shotId: string, said: string | undefined, opts: { pollMs?: number } = {}): Promise<AnimeOutcome> {
  const p = host.project(id);
  const a = p?.anime;
  const key = `${id}:${shotId}`;
  if (!p || !a?.hero.look || busy.has(key)) return 'busy';
  const goal = reached(p, shotId);
  busy.add(key);
  change(host, id, (x) => shotMaking(x, shotId, 'words'));
  try {
    const board = a.shots.map(({ beat, frame, motion, camera, play }) => ({ beat, frame, motion, camera, play }));
    const ask = { ...boardAsk(p), hero: a.hero.look, world: a.world ?? '', board, change: { n: a.shots.findIndex((s) => s.id === shotId) + 1, said: said?.trim() || undefined } };
    const jobId = jobName(`${shotId}:words`, [ask], a.shots.find((s) => s.id === shotId)?.tries);
    const out = await startOnce(() => rewriteBoardShot(cfg, { ...ask, jobId }), () => shotOf(host, id, shotId)?.making === 'words', opts.pollMs ?? POLL_MS);
    change(host, id, (x) => shotWritten(x, shotId, out.shot));
  } catch (err) {
    const stop = stopsAll(err);
    change(host, id, (x) => (stop ? animeStopped(x, stop === 'spent' ? why(err) : undefined) : shotFailed(x, shotId, why(err))));
    return stop ?? 'failed';
  } finally {
    busy.delete(key);
  }
  return goal ? bringAnime(host, cfg, id, goal, { ...opts, only: [shotId] }) : 'done';
}

/** A different hero, so every shot is drawn again. */
export async function redoTheHero(host: RunnerHost, cfg: ServerConfig, id: string, said?: string, me?: string): Promise<AnimeOutcome> {
  if (heroes.has(id) || [...busy].some((key) => key.startsWith(`${id}:`))) return 'busy';
  change(host, id, (p) => (me ? heroIsMe(p, me, said) : redoHero(p, said)));
  return bringAnime(host, cfg, id, 'hero');
}

/**
 * The page closed in the middle (a phone does that to a tab in the back): what they were waiting on carries on,
 * and what was already running on the studio is waited for again, not paid for twice. Safe to call on every change.
 */
export function resumeAnime(host: RunnerHost, cfg: ServerConfig, p: Project): void {
  const a = p.anime;
  if (!a || runs.get(p.id)) return;
  const quietly = (work: Promise<unknown>) => void work.catch(() => undefined);
  if (a.goal === 'board') return quietly(writeStoryboard(host, cfg, p.id));
  if (a.goal) return quietly(bringAnime(host, cfg, p.id, a.goal));
  const left = a.shots.filter((s) => s.making === 'clip' && s.remoteId).map((s) => s.id);
  if (left.length) quietly(bringAnime(host, cfg, p.id, 'clip', { only: left }));
}

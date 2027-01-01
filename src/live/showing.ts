import { create } from 'zustand';

import { linkOf, showVideo, videoMissed, videoOpened, videoWatched } from '@/engine/shown';
import { useApp } from '@/engine/store';
import { summarize } from '@/engine/summary';
import { plainWords } from '@/engine/whitelabel';
import { shownEditIn } from '@/engine/editWish';
import { breaksOf } from '@/media/breaks';
import { editOf } from '@/media/copyFx';
import { lookOver, shotFrames } from '@/media/frames';

import { clipUpload, putFile, StudioError, watchVideo, type ServerConfig } from './client';
import { studioFor, useServer } from './session';

// Showing the director a video while you plan. It's put on the project, watched on the studio, and what came
// out of it lands on the project too, so a call that's on hears about it like it hears about everything
// else (call.web.ts), and the typed plan shows the same thing.

/** The clip itself, to play while it's being watched and picked over. In memory: it's gone with the page. */
export const useClip = create<{ id?: string; uri?: string }>(() => ({}));

function holdClip(id: string | undefined, uri: string | undefined): void {
  const old = useClip.getState().uri;
  if (old && old !== uri && old.startsWith('blob:') && typeof URL !== 'undefined') URL.revokeObjectURL(old);
  useClip.setState({ id, uri });
}

/** The biggest clip that goes up whole. Mirrors `MAX_CLIP` in server/src/songread.mjs. */
const MOST_CLIP_MB = 100;
/** On a slow line, stills now beat the whole thing in two minutes. */
const GO_UP_MS = 60_000;
/** What a clip's file is called, by what's in it. */
const ENDINGS: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp' };

/** Puts a clip up, so it can be watched moving and with its sound. Nothing when it can't: the stills go instead. */
async function putUp(cfg: ServerConfig, clip: Blob | undefined): Promise<{ clipUrl: string; mime: string } | undefined> {
  if (!clip?.size || clip.size > MOST_CLIP_MB * 1024 * 1024 || !useServer.getState().caps?.director?.moving) return undefined;
  const named = clip.type.split(';')[0].toLowerCase();
  const mime = ENDINGS[named] ? named : 'video/mp4';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const up = clipUpload(cfg, { filename: `clip.${ENDINGS[mime]}`, contentType: mime }).then(async (slot) => {
      await putFile(cfg, slot.uploadUrl, clip, mime);
      return { clipUrl: slot.fileUrl, mime };
    });
    up.catch(() => undefined);
    return await Promise.race([up, new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), GO_UP_MS)))]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The most shots there's a start and an end of. Half of `MOST_FRAMES` in server/src/watch.mjs. */
const MOST_BY_SHOT = 8;

/** The stills that say the most: how each shot starts and ends when it's known where they are, or else moments spread over it. */
async function stillsOf(clip: Blob | undefined, spread: string[] | undefined, cuts: number[] | undefined, seconds: number | undefined): Promise<{ images?: string[]; byShot?: true }> {
  if (!clip || !cuts || !seconds || cuts.length >= MOST_BY_SHOT) return { images: spread };
  const shots = [0, ...cuts].map((start, i) => ({ start, end: cuts[i] ?? seconds }));
  const images = await shotFrames(clip, shots).catch(() => []);
  return images.length ? { images, byShot: true } : { images: spread };
}

/** Nothing the stills would do any better: not signed in, out of time, or the studio's done for today. */
const settled = (err: unknown) => err instanceof StudioError && [401, 402, 403, 429].includes(err.status);

/** What the director here can watch: a clip, and a link too. */
export function useWatches(): { clips: boolean; links: boolean } {
  const clips = useServer((s) => s.status === 'on' && !!s.caps?.director?.watches);
  const links = useServer((s) => s.status === 'on' && !!s.caps?.director?.watches && !!s.caps.director.links);
  return { clips, links };
}

/** `frames`: what the camera caught, two a moment. `film` is the same thing moving, with its sound, where the browser can record it. */
export type ToShow = { link: string } | { clip: { blob: Blob; uri: string } } | { frames: string[]; said?: string; film?: Blob; seconds?: number };

const COULDNT = "I couldn't get that one to play. Try it again, or show me another.";
const TOO_SHORT = 'I only caught a second of that. Let it play a little longer while I watch.';
/** The least of it that says anything: two moments, two frames each. */
const FEWEST_FRAMES = 4;

/**
 * Shows it to the director. Resolves when they've watched it, with whether they could. `signIn`: there's no
 * studio to watch it on until the artist is signed in.
 */
export async function showDirector(projectId: string, what: ToShow): Promise<boolean | 'signIn'> {
  const app = useApp.getState();
  const cfg = studioFor(projectId);
  if (!cfg) return 'signIn';
  const link = 'link' in what ? linkOf(what.link) : undefined;
  if ('link' in what && !link?.can) return false;
  const url = link?.can ? link.url : undefined;
  app.apply(projectId, (p) =>
    showVideo(p, {
      from: 'link' in what ? 'link' : 'clip' in what ? 'clip' : 'camera',
      url,
      thumb: link?.can ? `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg` : 'frames' in what ? what.frames[Math.floor(what.frames.length / 2)] : undefined,
      wide: 'link' in what ? !/\/shorts\//i.test(what.link) : undefined,
    }),
  );
  const id = useApp.getState().projects[projectId]?.shown?.id;
  if (!id) return false;
  holdClip('clip' in what ? id : undefined, 'clip' in what ? what.clip.uri : undefined);
  /** They're still on this one, not on another they've put on since. */
  const still = () => useApp.getState().projects[projectId]?.shown?.id === id;
  try {
    if ('frames' in what && what.frames.length < FEWEST_FRAMES) throw new Error(TOO_SHORT);
    let images = 'frames' in what ? what.frames : undefined;
    let seconds = 'frames' in what ? what.seconds : undefined;
    // On its way up while it's being looked at here: the stills are there if it doesn't make it.
    const going = putUp(cfg, 'clip' in what ? what.clip.blob : 'frames' in what ? what.film : undefined);
    // Where it cuts is measured at the same time: how long each take runs isn't something to guess at.
    const breaks = 'clip' in what ? breaksOf(what.clip.blob).catch(() => undefined) : undefined;
    if ('clip' in what) {
      const look = await lookOver(what.clip.blob, (wide) => useApp.getState().apply(projectId, (p) => videoOpened(p, id, { wide })));
      images = look?.frames;
      seconds = look?.seconds;
      if (look) useApp.getState().apply(projectId, (p) => videoOpened(p, id, { thumb: look.thumb, wide: look.wide }));
    }
    const project = useApp.getState().projects[projectId];
    if (!project || !still()) return false;
    const [up, measured] = url ? [] : await Promise.all([going, breaks]);
    if (!still()) return false;
    // It won't play here and it didn't go up either: nobody's seen any of it.
    if (!url && !up && !images) throw new Error(COULDNT);
    const cuts = measured?.cuts;
    seconds ??= measured?.seconds;
    const about = { project: summarize(project), said: 'said' in what ? what.said : undefined, ...(cuts ? { cuts } : {}) };
    const stills = async () => watchVideo(cfg, { ...about, ...(await stillsOf('clip' in what ? what.clip.blob : undefined, images, cuts, seconds)), seconds });
    const out = url
      ? await watchVideo(cfg, { ...about, url })
      : up
        ? await watchVideo(cfg, { ...about, ...up, seconds, ...('frames' in what ? { filmed: true } : {}) }).catch((err) => {
            if (settled(err) || !still()) throw err;
            return stills();
          })
        : await stills();
    useApp.getState().apply(projectId, (p) => videoWatched(p, id, out));
    // How it's edited is measured here, off the clip itself, once it's been watched: a phone only plays so many videos at once.
    if ('clip' in what)
      void editOf(what.clip.blob, 'the one you showed')
        .then((copied) => copied && useApp.getState().apply(projectId, (p) => shownEditIn(p, id, { copied })))
        .catch(() => undefined);
    return still();
  } catch (err) {
    const known = err instanceof StudioError ? err.status !== 502 || err.code === 'NO_ANSWER' : err instanceof Error && [COULDNT, TOO_SHORT].includes(err.message);
    useApp.getState().apply(projectId, (p) => videoMissed(p, id, known ? plainWords((err as Error).message) : COULDNT));
    return false;
  }
}

/** The clip that goes with what's on the project, when this is still the page it was picked on. */
export const clipOf = (shownId: string | undefined, clip: { id?: string; uri?: string }): string | undefined => (shownId && clip.id === shownId ? clip.uri : undefined);

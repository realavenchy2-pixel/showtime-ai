import { create } from 'zustand';

import { linkOf, showVideo, videoMissed, videoOpened, videoWatched } from '@/engine/shown';
import { useApp } from '@/engine/store';
import { summarize } from '@/engine/summary';
import { plainWords } from '@/engine/whitelabel';
import { lookOver } from '@/media/frames';

import { StudioError, watchVideo } from './client';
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

/** What the director here can watch: a clip, and a link too. */
export function useWatches(): { clips: boolean; links: boolean } {
  const clips = useServer((s) => s.status === 'on' && !!s.caps?.director?.watches);
  const links = useServer((s) => s.status === 'on' && !!s.caps?.director?.watches && !!s.caps.director.links);
  return { clips, links };
}

export type ToShow = { link: string } | { clip: { blob: Blob; uri: string } } | { frames: string[]; said?: string };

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
    let seconds: number | undefined;
    if ('clip' in what) {
      const look = await lookOver(what.clip.blob, (wide) => useApp.getState().apply(projectId, (p) => videoOpened(p, id, { wide })));
      if (!look) throw new Error(COULDNT);
      images = look.frames;
      seconds = look.seconds;
      useApp.getState().apply(projectId, (p) => videoOpened(p, id, { thumb: look.thumb, wide: look.wide }));
    }
    const project = useApp.getState().projects[projectId];
    if (!project || !still()) return false;
    const out = await watchVideo(cfg, { project: summarize(project), ...(url ? { url } : { images, seconds }), said: 'said' in what ? what.said : undefined });
    useApp.getState().apply(projectId, (p) => videoWatched(p, id, out));
    return still();
  } catch (err) {
    const known = err instanceof StudioError ? err.status !== 502 || err.code === 'NO_ANSWER' : err instanceof Error && [COULDNT, TOO_SHORT].includes(err.message);
    useApp.getState().apply(projectId, (p) => videoMissed(p, id, known ? plainWords((err as Error).message) : COULDNT));
    return false;
  }
}

/** The clip that goes with what's on the project, when this is still the page it was picked on. */
export const clipOf = (shownId: string | undefined, clip: { id?: string; uri?: string }): string | undefined => (shownId && clip.id === shownId ? clip.uri : undefined);

import { videoRange } from '@/engine/actions';
import { animeStarted, relineAnime } from '@/engine/anime';
import { setHeardSong } from '@/engine/production';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { around, knownOver, partReadFailed, setPartWords, startPartRead } from '@/engine/words';
import { hearWords, sameOriginServer } from '@/live/client';
import { readSong, useServer } from '@/live/session';
import { cutPart } from '@/media/audio';

/**
 * The director listens to the song. Heard already for another video, it carries over: the words, the feel and
 * what it's about are the song's, so there's nothing to wait for and nothing to pay for twice.
 */
export function hearSong(projectId: string): void {
  const { projects, apply } = useApp.getState();
  const p = projects[projectId];
  if (!p?.song || p.songRead?.source === 'live') return;
  const before = Object.values(projects).find((x) => x.id !== projectId && x.song?.audioId === p.song!.audioId && x.songRead?.source === 'live');
  if (before) apply(projectId, (x) => setHeardSong(x, before));
  else readSong(projectId);
}

/** The studio they're signed in to, or this site's own before they are: the words come before signing in does. */
function listener() {
  const { status, config } = useServer.getState();
  const url = sameOriginServer();
  return status === 'on' && config ? config : url ? { url } : undefined;
}

/** What's made from one part of the song: a hook, a snippet whose part they picked, or a game or anime that nothing's been drawn for yet. */
const fromOnePart = (p: Project | undefined) => !!p && (!!p.hook || (!p.anime && !!p.partPicked && p.length === 'snippet' && !p.takes.length) || (!!p.anime && !p.anime.writing && !animeStarted(p.anime)));

/**
 * The words of the one part it's made from, listened to up close: they're back in a few seconds, on the beat, where
 * the whole song takes a minute or more. A hook has them before the take's done, and a game or an anime before the
 * storyboard's asked for. Once for each part of the song, and never over what the artist fixed. It starts by itself
 * when it's set up, and again if the part was moved.
 */
export function hearPart(projectId: string): void {
  const { projects, apply, preview } = useApp.getState();
  const p = projects[projectId];
  const { song } = p ?? {};
  const to = listener();
  if (!p || !fromOnePart(p) || !song || song.source !== 'import' || p.partRead === 'reading' || preview || !to) return;
  const over = videoRange(p);
  if (knownOver(song, over)) return;
  // It didn't come out last time: somebody else listens first.
  const again = p.partRead === 'failed';
  apply(projectId, startPartRead);
  void (async () => {
    const wide = around(over, song.durationSec);
    const wav = await cutPart(song, wide.start, wide.end);
    if (!wav) throw new Error("The song isn't on this device.");
    const { lines } = await hearWords(to, wav, { from: over.start - wide.start, to: over.end - wide.start, title: song.title, again });
    const at = (t: number) => Math.round((over.start + t) * 100) / 100;
    if (useApp.getState().projects[projectId]?.song?.audioId !== song.audioId) return;
    const heard = lines.map((l) => ({ text: l.text, start: at(l.start), ...(l.end ? { end: at(l.end) } : {}), ...(l.at ? { at: l.at.map(at) } : {}), ...(l.or?.length ? { or: l.or } : {}) }));
    // Every shot gets the ones that are sung over it.
    apply(projectId, (x) => relineAnime(setPartWords(x, over, heard)));
    // Moved while it was being listened to: that part gets a go of its own.
    hearPart(projectId);
  })().catch(() => apply(projectId, partReadFailed));
}

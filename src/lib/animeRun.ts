import { router } from 'expo-router';

import { relineAnime, seePicturesFirst, startAnime, heroYes } from '@/engine/anime';
import { PRICE, videoPrice } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { AnimePlan, AnimeStyleId, GameCityId, Song } from '@/engine/types';
import { owed, refreshAccount } from '@/live/account';
import { bringAnime, redoShot, redoTheHero, rewriteShot, writeStoryboard, type AnimeOutcome } from '@/live/anime';
import type { ServerConfig } from '@/live/client';
import { goLive, host, studioFor } from '@/live/session';

import { stayAwake } from './awake';
import { hearPart, hearSong } from './hear';
import { openPaywall } from './paying';

// The steps of an anime snippet as the artist's taps: each one runs on the studio on their account, keeps
// the screen on while it does, and sends them to sign in or to pay when that's what's missing.

const pageOf = (projectId: string) => `/project/${projectId}/anime`;

export function toSignIn(projectId: string): void {
  router.push(`/signin?next=${encodeURIComponent(pageOf(projectId))}` as never);
}

async function run(projectId: string, step: (cfg: ServerConfig) => Promise<AnimeOutcome>): Promise<AnimeOutcome> {
  const cfg = studioFor(projectId);
  if (!cfg) {
    toSignIn(projectId);
    return 'signIn';
  }
  const sleep = stayAwake(`anime-${projectId}`);
  try {
    const outcome = await step(cfg);
    const made = useApp.getState().projects[projectId];
    if (outcome === 'unpaid') openPaywall({ back: pageOf(projectId), doing: 'anime', due: made ? videoPrice(made) : PRICE.anime });
    if (outcome === 'signIn') toSignIn(projectId);
    return outcome;
  } finally {
    sleep();
    // The first drawing is what pays for it: show the balance it left.
    void refreshAccount();
  }
}

export const writeAnime = (projectId: string) => run(projectId, (cfg) => writeStoryboard(host, cfg, projectId));

/**
 * Makes all of it: the hero, every shot, and the motion on each one as it lands. `picturesFirst` stops at the
 * pictures, to look them over before any of them moves. Short of what it costs, it says so before anything starts.
 */
export async function makeAnime(projectId: string, picturesFirst?: boolean): Promise<AnimeOutcome> {
  const app = useApp.getState();
  const due = owed(app.projects[projectId]);
  if (due) {
    openPaywall({ back: pageOf(projectId), doing: 'anime', due });
    return 'unpaid';
  }
  if (picturesFirst !== undefined) app.apply(projectId, (p) => seePicturesFirst(p, picturesFirst));
  const a = useApp.getState().projects[projectId]?.anime;
  // The character first, by themselves. The rest waits for a yes (`keepHero`).
  if (!a?.hero.art) return run(projectId, (cfg) => bringAnime(host, cfg, projectId, 'hero'));
  const goal = a.picturesFirst ? 'art' : 'clip';
  return run(projectId, (cfg) => bringAnime(host, cfg, projectId, goal));
}

/** That's the one: every shot gets made around them. */
export function keepHero(projectId: string): Promise<AnimeOutcome> {
  useApp.getState().apply(projectId, heroYes);
  return makeAnime(projectId);
}

export const moveAnime = (projectId: string) => run(projectId, (cfg) => bringAnime(host, cfg, projectId, 'clip'));
export const redoAnimeShot = (projectId: string, shotId: string, what: 'art' | 'clip') => run(projectId, (cfg) => redoShot(host, cfg, projectId, shotId, what));
export const rewriteAnimeShot = (projectId: string, shotId: string, said?: string) => run(projectId, (cfg) => rewriteShot(host, cfg, projectId, shotId, said));
/** `me`: a photo of them, and it's them in it from now on. */
export const redoAnimeHero = (projectId: string, said?: string, me?: string) => run(projectId, (cfg) => redoTheHero(host, cfg, projectId, said, me));

/** The names they've put on the radio already, so each is typed once: theirs from the last one, the song's from the last one of it. */
function radioNames(songId: string): AnimePlan['radio'] {
  const { order, projects } = useApp.getState();
  const all = order.map((id) => projects[id]).filter((p) => p?.anime?.radio);
  const artist = all.find((p) => p.anime!.radio!.artist)?.anime!.radio!.artist;
  const song = all.find((p) => p.song?.id === songId && p.anime!.radio!.song)?.anime!.radio!.song;
  return artist || song ? { artist, song } : undefined;
}

/** Who they were last time: the photo's theirs already, so it's one tap and not another selfie. */
function lastHero(): AnimePlan['hero'] {
  const { order, projects } = useApp.getState();
  const hero = order.map((id) => projects[id]?.anime?.hero).find((h) => h?.who === 'me' && h.photoId && h.mine);
  return hero ? { who: 'me', photoId: hero.photoId, mine: true } : { who: 'me' };
}

/** A new anime or game snippet of this song. Returns its page. */
export function newAnime(song: Song, input: { from?: number; seconds?: number; style?: AnimeStyleId; city?: GameCityId; ride?: string } = {}): string {
  const app = useApp.getState();
  const radio = radioNames(song.id);
  const hero = lastHero();
  const id = app.createProject({ song, formats: ['9:16'], path: 'vision', approveEachStep: false });
  app.apply(id, (p) => startAnime(p, { ...input, radio, hero }));
  goLive(id);
  hearSong(id);
  hearPart(id);
  app.apply(id, relineAnime);
  return pageOf(id);
}

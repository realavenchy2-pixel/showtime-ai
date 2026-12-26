import { router } from 'expo-router';

import { relineAnime, startAnime } from '@/engine/anime';
import { useApp } from '@/engine/store';
import type { Song } from '@/engine/types';
import { refreshAccount, shortOfCredits } from '@/live/account';
import { bringAnime, redoShot, redoTheHero, rewriteShot, writeStoryboard, type AnimeOutcome } from '@/live/anime';
import type { ServerConfig } from '@/live/client';
import { goLive, host, readSong, studioFor } from '@/live/session';

import { stayAwake } from './awake';
import { openPaywall } from './paying';

// The steps of an anime snippet as the artist's taps: each one runs on the studio with their credits, keeps
// the screen on while it does, and sends them to sign in or to buy when that's what's missing.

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
    if (outcome === 'needCredits') openPaywall({ back: pageOf(projectId), doing: 'anime' });
    if (outcome === 'signIn') toSignIn(projectId);
    return outcome;
  } finally {
    sleep();
    // The first drawing is what pays for it: show the balance it left.
    void refreshAccount();
  }
}

export const writeAnime = (projectId: string) => run(projectId, (cfg) => writeStoryboard(host, cfg, projectId));

/** Draws the hero and every shot. Short of credits, it says so before anything starts. */
export async function drawAnime(projectId: string): Promise<AnimeOutcome> {
  if (shortOfCredits(useApp.getState().projects[projectId])) {
    openPaywall({ back: pageOf(projectId), doing: 'anime' });
    return 'needCredits';
  }
  return run(projectId, (cfg) => bringAnime(host, cfg, projectId, 'art'));
}

export const moveAnime = (projectId: string) => run(projectId, (cfg) => bringAnime(host, cfg, projectId, 'clip'));
export const redoAnimeShot = (projectId: string, shotId: string, what: 'art' | 'clip') => run(projectId, (cfg) => redoShot(host, cfg, projectId, shotId, what));
export const rewriteAnimeShot = (projectId: string, shotId: string, said?: string) => run(projectId, (cfg) => rewriteShot(host, cfg, projectId, shotId, said));
export const redoAnimeHero = (projectId: string, said?: string) => run(projectId, (cfg) => redoTheHero(host, cfg, projectId, said));

/** A new anime snippet of this song. Returns its page. */
export function newAnime(song: Song, input: { from?: number; seconds?: number } = {}): string {
  const app = useApp.getState();
  const id = app.createProject({ song, formats: ['9:16'], path: 'vision', approveEachStep: false });
  app.apply(id, (p) => startAnime(p, input));
  // Heard already for another video: the words and the feel carry over, so there's nothing to wait for.
  const heard = Object.values(app.projects).find((p) => p.song?.audioId === song.audioId && p.songRead?.source === 'live');
  if (heard) app.apply(id, (p) => relineAnime({ ...p, songRead: heard.songRead, song: { ...p.song!, lyrics: p.song!.lyrics.length ? p.song!.lyrics : heard.song!.lyrics } }));
  goLive(id);
  readSong(id);
  return pageOf(id);
}

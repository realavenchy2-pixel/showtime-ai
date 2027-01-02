import { router } from 'expo-router';

import { useApp } from '@/engine/store';
import { moveCallTo, setView } from '@/live/call';
import type { Place } from '@/live/setCalls';

import { newAnime } from './animeRun';

/** The director takes them somewhere: they said where, and it opens, with the director still on the line in the corner. */
export function goTo(place: Place, projectId?: string): void {
  const p = projectId ? useApp.getState().projects[projectId] : undefined;
  setView('mini');
  const open = (path: string) => router.push(path as never);
  switch (place) {
    case 'history':
      return open('/history');
    case 'new':
      return open('/new');
    case 'game':
    case 'anime': {
      if (!p?.song) return open(`/new?make=${place}`);
      const page = newAnime(p.song, { from: p.range?.start, style: place === 'game' ? 'game' : undefined });
      moveCallTo(page.split('/')[2]);
      return open(page);
    }
    default:
      if (!p) return open('/');
      // A game or an anime is all on one page.
      if (p.anime) return open(`/project/${p.id}/anime`);
      if (place === 'video') return open(`/project/${p.id}`);
      return open(`/project/${p.id}/${{ board: 'board', plan: 'looks', shoot: 'shoot', broll: 'broll', fix: 'fix', edit: 'edit', save: 'export' }[place]}`);
  }
}

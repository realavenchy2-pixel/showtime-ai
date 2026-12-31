import { router } from 'expo-router';

import { setUpHook, setUpNext } from '@/engine/hook';
import { useApp } from '@/engine/store';
import type { Format, Project, Song } from '@/engine/types';
import { moveCallTo } from '@/live/call';
import { goLive } from '@/live/session';

import { hearPart, hearSong } from './hear';

// Hooks, from the tap to the camera.

function open(song: Song, format: Format, set: (p: Project) => Project): string | undefined {
  const { createProject, apply } = useApp.getState();
  const id = createProject({ song, formats: [format], path: 'ai', approveEachStep: false });
  apply(id, set);
  if (!useApp.getState().projects[id]?.hook) return undefined;
  goLive(id);
  // The words go on the screen, so they get heard while the artist shoots: this part up close, and the whole
  // song for the director.
  hearPart(id);
  hearSong(id);
  // They were already talking: the director keeps going, about this one now.
  moveCallTo(id);
  return id;
}

/** The last hook they kept, whatever the song was: the same spot again, and the one thing to do better. */
function lastHook(): Project | undefined {
  const { projects, order } = useApp.getState();
  return order.map((id) => projects[id]).find((p) => p && !p.isSample && p.hook && p.shootLocked);
}

/** A new hook of this song, planned and ready to roll. Returns its id. */
export const newHook = (song: Song, input: { format: Format; from?: number; seconds: number; preset?: string }) => {
  const last = lastHook();
  return open(song, input.format, (p) => setUpHook(p, { ...input, last }));
};

/** The next part of the same song, looking like the same shoot. */
export const nextHook = (last: Project, from: number) => open(last.song!, last.formats[0] ?? '9:16', (p) => setUpNext(p, last, from));

/**
 * Gets them in front of the camera. With a director to talk to, that's who's there first: they look, give them
 * one mark, and the red button's right there. Without one it's the camera itself, with the director's words on it.
 * `over`: it goes on top of where they are, instead of taking the place of the page they started from.
 */
export function goShoot(projectId: string, talk?: (projectId: string) => void, opts: { over?: boolean } = {}): void {
  if (opts.over) router.push(`/project/${projectId}`);
  else router.replace(`/project/${projectId}`);
  if (talk) talk(projectId);
  else router.push(`/project/${projectId}/record?scene=0`);
}

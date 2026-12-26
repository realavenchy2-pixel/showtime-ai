import { setHeardSong } from '@/engine/production';
import { useApp } from '@/engine/store';
import { readSong } from '@/live/session';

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

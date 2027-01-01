import type { Project } from './types';

// Every video they've made, until they delete it: which ones, in what order, and what goes with one that's deleted.

export const HISTORY_FILTERS = [
  { id: 'all', name: 'All' },
  { id: 'finished', name: 'Finished' },
  { id: 'working', name: 'Not finished' },
  { id: 'snippets', name: 'Snippets' },
  { id: 'videos', name: 'Full videos' },
  { id: 'games', name: 'Video games' },
  { id: 'anime', name: 'Anime' },
] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number]['id'];

/** A video of theirs is somewhere to go back to, even while it's opened up for a change. */
export const everFinished = (p: Project): boolean => !!p.versions?.length || p.exportState.done;

const isSnippet = (p: Project) => !p.anime && (!!p.hook || p.format?.mode === 'snippet' || p.length === 'snippet');

export function inFilter(p: Project, filter: HistoryFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'finished':
      return everFinished(p);
    case 'working':
      return !everFinished(p);
    case 'snippets':
      return isSnippet(p);
    case 'videos':
      return !p.anime && !isSnippet(p);
    case 'games':
      return p.anime?.style === 'game';
    case 'anime':
      return !!p.anime && p.anime.style !== 'game';
  }
}

/** When anything last came of it: its newest version, or when it was started. */
export const lastAt = (p: Project): number => p.versions?.at(-1)?.at ?? p.createdAt;

/** Theirs, the newest on top. The samples aren't. */
export function history(projects: Project[], filter: HistoryFilter = 'all'): Project[] {
  return projects.filter((p) => !p.isSample && inFilter(p, filter)).sort((a, b) => lastAt(b) - lastAt(a));
}

const KEYS = /^(?:mediaId|audioId|photoId|sfxMediaId|clipMediaId)$|MediaId$/;
function filesOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const x of value) filesOf(x, into);
  else if (value && typeof value === 'object') {
    for (const [key, x] of Object.entries(value)) {
      if (typeof x === 'string' && KEYS.test(key)) into.add(x);
      else filesOf(x, into);
    }
  }
  return into;
}

/** The files only this one uses. The song and the photo of them are often in others too, and those stay. */
export function onlyIn(p: Project, all: Project[]): string[] {
  const rest = filesOf(all.filter((x) => x.id !== p.id));
  return [...filesOf(p)].filter((id) => !rest.has(id));
}

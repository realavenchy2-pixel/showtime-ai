import { named } from '@/engine/edits';
import type { Project } from '@/engine/types';
import { director } from '@/live/cast';
import { OWN_ID } from '@/live/ownDirector';
import type { CompositionOptions } from '@/media/composition';

import { firstName } from './names';

// "Directed by Nova", and where to find her. It goes on the end of a finished video and into the words to post it with.

export interface DirectorCredit {
  by: string;
  /** Under the name: what they are, and the address that opens them. */
  where: string;
  /** The address on its own. */
  link: string;
}

const SITE = 'showtimeai.app';

/** Who's directing right now. Somebody the artist made has no page of their own, so theirs is the front door. */
export function directorCredit(): DirectorCredit {
  const d = director();
  if (!d) return { by: 'Showtime AI', where: SITE, link: SITE };
  const by = firstName(d.name);
  const link = d.id === OWN_ID ? SITE : `${SITE}/${addressOf(by)}`;
  return { by, where: `AI director \u00b7 ${link}`, link };
}

/** How the finished video opens and signs off: what the player shows and the file has on it. */
export const finishing = (p: Pick<Project, 'hook' | 'exportState'>, credit: DirectorCredit | undefined = p.exportState.noCredit ? undefined : directorCredit()): Pick<CompositionOptions, 'credit' | 'opens'> => ({
  ...(credit ? { credit } : {}),
  ...(p.hook ? { opens: p.exportState.rawFirst ? 'raw' : 'clean' } : {}),
});

/** "Big Tone" is /big-tone. */
export const addressOf = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Something to post it with. */
export const captionFor = (title: string): string => {
  const { by, link } = directorCredit();
  const name = named(title);
  return `${name ? `${name}. ` : ''}Shot on my phone, directed by ${by === 'Showtime AI' ? 'an AI director' : `${by}, my AI director`}. ${link}`;
};

import { planFromCopied, planForPack, emptyEffects } from './fx';
import type { CopiedFx, FxIntensity, FxPackId, Project } from './types';

// How they want it edited, said while it's planned and not after it's shot: how hard it hits, and whether it's
// edited like a video they showed. A clip's own edit is measured on the phone (its cuts, its hits, its color). A link
// can only be watched, so what comes of it is the closest set of effects we have. After the first cut it's all
// still there to change.

/** What the edit of a video they showed is like. */
export interface ShownEdit {
  copied?: CopiedFx;
  pack?: Exclude<FxPackId, 'copied'>;
  hits?: FxIntensity;
}

export interface EditWish {
  hits?: FxIntensity;
  /** Like the video they showed. */
  like?: boolean;
}

/** How hard it hits, in words anybody would say. */
export const HITS: { id: FxIntensity; say: string; detail: string }[] = [
  { id: 'Clean', say: 'Clean', detail: 'Hits on the hook' },
  { id: 'Hype', say: 'Hype', detail: 'Hits all the way through' },
  { id: 'Unhinged', say: 'Wild', detail: 'Everything, on the beat' },
];

const open = (p: Project) => !p.final.locked && !p.anime;

/** There's an edit in what they showed to take. */
export const canEditLike = (p: Project): boolean => open(p) && !p.shown?.watching && !!(p.shown?.edit?.copied || p.shown?.edit?.pack);

/** Puts what's wished for on the effects. What isn't part of a set of effects (the angles, the light, the sound) stays. */
function wear(p: Project, wish: EditWish, from?: ShownEdit): Project {
  const { angles, spotlight, white, sfx } = p.fx;
  const intensity = wish.hits ?? (wish.like ? from?.hits : undefined) ?? p.fx.intensity;
  const base = wish.like && from ? (from.copied ? planFromCopied(from.copied, intensity) : from.pack ? planForPack(from.pack, intensity) : undefined) : undefined;
  // Not like it after all: nothing of it stays, and the song picks again.
  const dropped = !wish.like && p.edit?.like;
  const fx = base ?? (dropped ? { intensity, effects: emptyEffects() } : { ...p.fx, intensity });
  return { ...p, edit: wish, fx: { ...fx, ...(angles === undefined ? {} : { angles }), ...(spotlight === undefined ? {} : { spotlight }), ...(white ? { white } : {}), ...(sfx === undefined ? {} : { sfx }) } };
}

/** They said how they want it edited. Only what they said changes. */
export function setEditWish(p: Project, said: EditWish): Project {
  if (!open(p)) return p;
  const like = said.like === undefined ? p.edit?.like : said.like && !!p.shown;
  const wish: EditWish = { ...(said.hits ?? p.edit?.hits ? { hits: said.hits ?? p.edit?.hits } : {}), ...(like ? { like } : {}) };
  return wear(p, wish, p.shown?.edit);
}

/** The edit of what they showed is in. Wanted already, it goes on now. */
export function shownEditIn(p: Project, id: string, edit: ShownEdit): Project {
  if (p.shown?.id !== id) return p;
  const next = { ...p, shown: { ...p.shown, edit: { ...p.shown.edit, ...edit } } };
  return p.edit?.like && open(p) ? wear(next, p.edit, next.shown.edit) : next;
}

/** What they asked for, for the plan. */
export function editSaid(p: Project): string | undefined {
  const hits = HITS.find((x) => x.id === p.edit?.hits)?.say;
  return [p.edit?.like ? 'Like the video' : '', hits ?? ''].filter(Boolean).join(', ') || undefined;
}

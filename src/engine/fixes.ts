import { addDirectorMessage } from './actions';
import { canFill } from './fill';
import { modeOf } from './formats';
import { currentStage } from './stages';
import type { BrollIdea, PlannedFix, Project, StandIn } from './types';

// Making the scenes perfect: what should be something else on screen, said while it's planned and done once it's shot
// and switched, before the b-roll. A broom that's standing in for a mic is one of them by itself. Each one is a change
// to one part of the picture (fill.ts). Nobody has to do any of them: leaving them is one tap.

const clean = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Changing one part of the picture runs on this server. */
export const canFix = (p: Project): boolean => p.pipeline === 'live' && !!p.live?.fill && !p.anime && !p.hook;

const MAX = 8;
const id = (i: number, now: number) => `fix-${now.toString(36)}-${i}`;

/** What they're holding in place of the real thing, all of it. Each one is there to change after. */
export function setStandIns(p: Project, said: StandIn[]): Project {
  const standIns = said
    .map((x) => ({ real: clean(x.real, 60), as: clean(x.as, 100) }))
    .filter((x) => x.real && x.as)
    .slice(0, 4);
  const others = (p.fixes ?? []).filter((f) => !f.prop);
  const props: PlannedFix[] = canFix(p) ? standIns.map((x, i) => ({ id: id(i, 0), what: `Turn the ${x.real.replace(/^(an?|the|my|your|his|her)\s+/i, '')} into ${x.as}`, draw: x.as, prop: true })) : [];
  const fixes = [...props, ...others].slice(0, MAX);
  return { ...p, standIns: standIns.length ? standIns : undefined, fixes: fixes.length ? fixes : undefined };
}

/** What they want to be something else, all of it, in their words. What's been done already stays done. */
export function setFixes(p: Project, said: string[], now = Date.now()): Project {
  if (!canFix(p)) return p;
  const had = p.fixes ?? [];
  const words = said.map((x) => clean(x, 200)).filter((x, i, all) => x && all.findIndex((y) => same(x, y)) === i);
  const next = words.map((what, i) => had.find((f) => !f.prop && same(f.what, what)) ?? { id: id(i, now), what });
  const fixes = [...had.filter((f) => f.prop), ...next].slice(0, MAX);
  return { ...p, fixes: fixes.length ? fixes : undefined };
}

/** One more, any time there's a video to change. */
export function addFix(p: Project, what: string, now = Date.now()): Project {
  const text = clean(what, 200);
  const had = p.fixes ?? [];
  if (!canFix(p) || !text || had.length >= MAX || had.some((f) => same(f.what, text))) return p;
  return { ...p, fixes: [...had, { id: id(had.length, now), what: text }], fixesLeft: undefined };
}

export const dropFix = (p: Project, fixId: string): Project => {
  const fixes = (p.fixes ?? []).filter((f) => f.id !== fixId);
  return { ...p, fixes: fixes.length ? fixes : undefined };
};

/** The change that was made for it. */
export const fixMade = (p: Project, fixId: string, fillIds: string[]): Project => ({ ...p, fixes: p.fixes?.map((f) => (f.id === fixId ? { ...f, fillIds } : f)) });

export type FixState = 'open' | 'making' | 'ready' | 'failed';
export function fixState(p: Project, fix: PlannedFix): FixState {
  const made = (p.fills ?? []).filter((f) => fix.fillIds?.includes(f.id));
  return made.some((f) => f.state === 'making') ? 'making' : made.some((f) => f.state === 'failed') ? 'failed' : made.length ? 'ready' : 'open';
}

export const openFixes = (p: Project): PlannedFix[] => (p.fixes ?? []).filter((f) => ['open', 'failed'].includes(fixState(p, f)));

/** It's their turn: shot, cut and switched, with something left to make right before the b-roll. */
export const fixesUp = (p: Project): boolean => canFix(p) && !p.fixesLeft && canFill(p) && currentStage(p)?.id === 'broll' && !p.broll.ideas.some((i) => i.status !== 'idea') && openFixes(p).length > 0;

/** Done with them, whatever's left stays the way it was shot. */
export function leaveFixes(p: Project): Project {
  return fixesUp(p) ? addDirectorMessage({ ...p, fixesLeft: true }, 'Leaving the rest how you shot it. Moving on.', { stage: 'broll' }) : p;
}

/** Cutaways nobody asked for stay out: a live performance is them, start to finish, unless they want some. */
export const noBroll = (p: Project): boolean => p.wantsBroll === false || (modeOf(p) === 'live' && !p.wantsBroll);

/** Puts away what the director pitched, when there shouldn't be any. What they asked for stays, so does what covers a hole, and so do a band's hands. */
export function quietBroll(p: Project): Project {
  if (!noBroll(p) || modeOf(p) === 'band') return p;
  const pitched = (i: BrollIdea) => i.keep && !i.mine && !i.fromInbox && !i.cover && !i.clipId;
  if (!p.broll.ideas.some(pitched)) return p;
  return { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => (pitched(i) ? { ...i, keep: false, at: undefined, sectionId: undefined } : i)) } };
}

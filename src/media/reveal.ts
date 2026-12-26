import type { RevealPlan } from '@/engine/edits';
import type { Project } from '@/engine/types';

import { aspectOf } from './composition';

export interface RevealWords {
  before: string;
  after: string;
  says?: { by: string; note: string; verdict?: string };
}

/** Clips are made in the browser for now (reveal.web.ts). */
export async function canMakeClips(): Promise<boolean> {
  return false;
}

export async function makeReveal(_p: Project, _plan: RevealPlan, _opts: { labels: boolean | RevealWords; onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; extension: 'mp4'; seconds: number }> {
  throw new Error('Open this one on the web app.');
}

/** The shape it comes out in, for its player. */
export const revealAspect = (p: Project): number => aspectOf(p.formats[0] ?? '9:16');

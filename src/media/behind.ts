import type { BehindPlan } from '@/engine/behind';
import type { Project } from '@/engine/types';

/** "How we shot it" comes from a call, and calls are on the web app (behind.web.ts). */
export function canShowBehind(): boolean {
  return false;
}

export async function makeBehind(_p: Project, _plan: BehindPlan, _opts?: { onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<{ blob: Blob; extension: 'mp4'; seconds: number }> {
  throw new Error('Open this one on the web app.');
}

import type { Post } from '@/engine/posts';
import type { Project } from '@/engine/types';

import type { CompositionOptions } from './composition';

export interface MadePost {
  blob: Blob;
  extension: 'mp4';
  seconds: number;
}

/** Clips are made in the browser for now (posts.web.ts). */
export async function makePost(_p: Project, _post: Post, _opts: { by: string; credit?: CompositionOptions['credit']; onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<MadePost> {
  throw new Error('Open this one on the web app.');
}

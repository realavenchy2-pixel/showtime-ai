import type { Project } from '@/engine/types';

/** Playing the finished video and writing its file happen in the browser for now (HookPost.web.tsx). */
export const canShowPost = false;

export function HookPost(_props: { project: Project }) {
  return null;
}

import type { Project, Take } from '@/engine/types';

export interface RevealProps {
  project: Project;
  take: Take;
  /** The director's still watching it back. */
  watching: boolean;
  onKeep: () => void;
  onAgain: () => void;
  /** It played to the end and nobody touched anything. */
  onOver?: () => void;
}

/** The phone app plays takes on their own page. The raw take turning into the finished video is the web app's (Reveal.web.tsx). */
export function Reveal(_props: RevealProps) {
  return null;
}

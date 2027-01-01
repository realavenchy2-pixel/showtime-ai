import type { ReactNode } from 'react';

/** The finished file, playing. On the web it's the file itself; here the page shows what it always did. */
export function FinishedVideo({ otherwise }: { mediaId?: string; aspect: number; maxHeight: number; otherwise: ReactNode }) {
  return otherwise;
}

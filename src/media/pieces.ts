import type { Piece } from '@/engine/byHand';
import type { Project } from '@/engine/types';

import type { RawTake } from './types';

/** Pieces of a take are written in the browser for now (pieces.web.ts). */
export async function makePiece(_p: Project, _piece: Piece, _opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}): Promise<RawTake> {
  throw new Error('Open Showtime in your browser to save pieces.');
}

/** A switched piece from the camera roll. */
export async function pickPiece(): Promise<{ mediaId: string; durationSec: number } | null> {
  return null;
}

import type { Song } from '@/engine/types';

import type { Composition } from './composition';

// Phone build: the finished video is rendered by the studio server, not on the device.

export interface ExportOptions {
  size: number;
  fps?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  audio?: ExportAudio;
  behind?: boolean;
}

export type ExportAudio = never;

export function prepareExportAudio(_song: Song | undefined): ExportAudio | undefined {
  return undefined;
}

export interface ExportResult {
  blob: Blob;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
}

export function canExport(): boolean {
  return false;
}

export async function exportComposition(_comp: Composition, _songUrl: string, _opts: ExportOptions): Promise<ExportResult> {
  throw new Error('Rendering on the phone arrives with the studio server. Export from the web app for now.');
}

/** Files are written frame by frame in the browser for now (exporter.web.ts). */
export async function canWriteAt(_width: number, _height: number): Promise<boolean> {
  return false;
}

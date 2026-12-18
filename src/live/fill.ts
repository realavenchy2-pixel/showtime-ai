import type { Project } from '@/engine/types';

// Change any part renders the stretch with the web exporter, so the phone app doesn't run it yet.

export function fillSupported(_p: Project | undefined): boolean {
  return false;
}

export async function stillAt(_p: Project, _t: number): Promise<string | undefined> {
  return undefined;
}

export async function makeFill(_projectId: string, _fillId: string, _audio?: unknown): Promise<void> {}

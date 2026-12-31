import type { Project, Take } from '@/engine/types';

import type { RawSound, RawTake } from './types';

/** Raw takes are put together in the browser for now (rawTake.web.ts). */
export async function makeRawTake(_p: Project, _take: Take, _sound: RawSound, _opts?: { onProgress?: (fraction: number) => void; signal?: AbortSignal; beat?: (start: number, seconds: number) => Promise<AudioBuffer | undefined> }): Promise<RawTake> {
  throw new Error('Open this one on the web app.');
}

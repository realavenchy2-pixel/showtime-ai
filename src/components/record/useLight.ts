import type { Light } from '@/engine/light';

/** Reads the light off the camera. The web app's recorder has the picture to read (useLight.web.ts). */
export function useLight(_video: { current: unknown }, _on: boolean): Light | undefined {
  return undefined;
}

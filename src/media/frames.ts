// Stills for the director's eyes. The web app reads them from the camera and from saved takes
// (frames.web.ts); the phone app doesn't yet, so the director checks takes there in words only.

export function frameOf(_el: unknown, _width = 768, _quality = 0.7): string | undefined {
  return undefined;
}

export async function framesFromVideo(_blob: Blob, _count = 6, _width = 640): Promise<string[]> {
  return [];
}

export async function frameAt(_blob: Blob, _sec: number, _width = 1024): Promise<string | undefined> {
  return undefined;
}

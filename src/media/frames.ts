// Stills for the director's eyes. The web app reads them from the camera and from saved takes
// (frames.web.ts); the phone app doesn't yet, so the director checks takes there in words only.

export function frameOf(_el: unknown, _width = 768, _quality = 0.7): string | undefined {
  return undefined;
}

export async function framesFromVideo(_blob: Blob, _count = 6, _width = 640): Promise<string[]> {
  return [];
}

/** What there is to see in a clip somebody shows: moments spread over it, two frames each, and how it's shaped. */
export interface ClipLook {
  frames: string[];
  seconds: number;
  wide: boolean;
  thumb?: string;
}

export async function lookOver(_blob: Blob, _onOpen?: (wide: boolean) => void, _moments = 8): Promise<ClipLook | undefined> {
  return undefined;
}

/** Each shot of it, two frames each: how it starts and how it ends. */
export async function shotFrames(_blob: Blob, _shots: { start: number; end: number }[]): Promise<string[]> {
  return [];
}

export async function frameAt(_blob: Blob, _sec: number, _width = 1024): Promise<string | undefined> {
  return undefined;
}

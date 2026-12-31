// Where a clip somebody shows cuts. The web app goes through it frame by frame (breaks.web.ts); the phone app
// doesn't yet, so there it's left to whoever watches it.

/** The seconds it cuts at, and how long all of it is. */
export interface Breaks {
  cuts: number[];
  seconds: number;
}

export async function breaksOf(_blob: Blob): Promise<Breaks | undefined> {
  return undefined;
}

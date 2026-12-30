import type { Glance } from './faces';

// Who's in front and what's the room, in every frame of a take, for the light behind them. See cutouts.web.ts.

/** Part of a file, in seconds. */
export interface Stretch {
  mediaId: string;
  from: number;
  to: number;
}

/** Them, in one frame: packed small (`unpack` in cutNet.ts). */
export interface CutPage {
  w: number;
  h: number;
  packed: Uint8Array;
}

/** The cutouts somebody's waiting on. They come in as they're made. */
export interface Cuts {
  /** Them, in the frame that's up at this second of the file. */
  at(mediaId: string, t: number): CutPage | undefined;
  /** Whether it's come far enough past this second to go on without running out. */
  ready(mediaId: string, t: number): boolean;
  /** Whether it can tell them from the room at all in this one. */
  sure(mediaId: string): boolean;
  /** Settles when there's nothing more to come. `onProgress` is 0 to 1. */
  all(onProgress?: (done: number) => void, signal?: AbortSignal): Promise<void>;
  /** Nobody's waiting anymore. */
  stop(): void;
}

/** Whether this device can do it. */
export const canCutOut = (): boolean => false;
/** Gets what it needs while the camera's opening, so it's there when the take lands. */
export const readyToCut = (): void => {};
/** The camera's on, and it gets the whole phone. */
export const restCuts = (_resting: boolean): void => {};
/** Small pictures from all through a take that was just shot: they show the room from behind them as they move. */
export const roomOf = (_mediaId: string, _glances: Glance[]): void => {};
export const followCuts = (_stretches: Stretch[]): Cuts | undefined => undefined;
/** Whether they can be told from the room in any of these. Undefined until it's looked. */
export const useSure = (_mediaIds: (string | undefined)[]): boolean | undefined => undefined;
/** Whether any of these is being cut out right now. */
export const useCutting = (_mediaIds: (string | undefined)[]): boolean => false;

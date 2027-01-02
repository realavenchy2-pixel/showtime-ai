import { StudioError, type RemoteJob } from './client';

// Paid jobs, started once. Each has a name the studio remembers it by, so asking again after an answer
// got lost on the way (a tunnel, a phone that went to sleep) gets the job that's already running.

/** The job itself came back with nothing. Starting over is a new job; a dropped connection isn't one of these. */
export class JobFailed extends Error {}

/** A short stamp of what's being asked for: change the prompt and it's a different job. */
function stamp(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** `what` tells one job from another (a cutaway's id); `made` is everything that goes into it; `tries` is how often it was started over. */
export const jobName = (what: string, made: unknown, tries = 0): string => `${what}:${stamp(JSON.stringify(made))}:${tries}`;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** The answer never arrived: whether it started is anyone's guess, so ask by name. */
const LOST = new Set(['UNREACHABLE', 'TIMEOUT']);
const LOST_TRIES = 5;
/** Some are made while the studio holds the line, for minutes. */
const STARTING_MS = 6 * 60 * 1000;
/** Too many started at once: it waits in line this long before it gives up. */
const BUSY_MS = 20 * 60 * 1000;

/** Starts a job, asking again by the same name when the answer got lost. Every other error is the answer. */
export async function startOnce<T = RemoteJob>(start: () => Promise<T>, alive: () => boolean, waitMs = 4000): Promise<T> {
  const began = Date.now();
  for (let lost = 0; ; ) {
    try {
      return await start();
    } catch (err) {
      const code = err instanceof StudioError ? (err.code ?? '') : '';
      if (code === 'SWITCH_BUSY' && Date.now() - began < BUSY_MS && alive()) {
        // Everybody in line doesn't come back in the same second.
        await sleep(waitMs * (3 + Math.random() * 3));
        if (!alive()) throw err;
        continue;
      }
      if (LOST.has(code)) lost += 1;
      else if (code !== 'JOB_STARTING' || Date.now() - began > STARTING_MS) throw err;
      if (lost >= LOST_TRIES || !alive()) throw err;
      await sleep(waitMs);
      if (!alive()) throw err;
    }
  }
}

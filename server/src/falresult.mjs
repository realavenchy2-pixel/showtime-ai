import { ProviderError } from './beeble.mjs';

// How a job on fal ended. A job that was refused or broke down doesn't say "failed": it's COMPLETED like any
// other, with an error next to it, and asking for what it made answers with that error (a 422 when a content
// check stopped it). Read as a lost connection it would be waited on forever, and paid for.
//
// Checked on 2026-12-25 against https://fal.ai/docs/documentation/model-apis/errors.md (the `detail` list) and
// https://fal.ai/docs/documentation/model-apis/request-errors.md (`error_type` in the status of a failed one).

/** Our own key or the line being busy: nothing to do with the job. */
const NOT_THE_JOB = new Set([401, 403, 408, 429]);
const FLAGGED = /content.{0,3}(polic|check|moderat)|flagged|safety/i;

/** Why it failed, in words an artist can act on. */
function because(message, otherwise) {
  const text = typeof message === 'string' ? message : '';
  return FLAGGED.test(text) ? 'The safety check stopped that one. Say it another way.' : text || otherwise;
}

/**
 * One finished job: what it made, or that it failed and why. `ask` gets what's at its result address, `pick`
 * finds the file in it. Only throws when it couldn't be told, so asking again makes sense.
 */
export async function falResult({ id, status, ask, pick, empty, broke }) {
  const failed = (message) => ({ id, status: 'failed', error: because(message, broke) });
  if (status?.error || status?.error_type) return failed(status.error);
  let out;
  try {
    out = await ask();
  } catch (err) {
    if (err instanceof ProviderError && !NOT_THE_JOB.has(err.status) && (err.refused || (err.status >= 400 && err.status < 500))) return failed(err.message);
    throw err;
  }
  const url = pick(out);
  return url ? { id, status: 'ready', url } : failed(empty);
}

/** The error from an answer that wasn't a yes. fal lists what was wrong with the job under `detail`. */
export function falError(data, httpStatus) {
  const listed = Array.isArray(data?.detail) ? data.detail[0] : undefined;
  const text = [listed?.msg, data?.detail, data?.error].find((x) => typeof x === 'string' && x);
  const err = new ProviderError(text ?? `fal answered ${httpStatus}`, httpStatus);
  if (listed?.type) err.refused = true;
  return err;
}

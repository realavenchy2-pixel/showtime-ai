// The account the video work runs on is prepaid. When it runs dry every job on it is turned down, so until there's
// money in it again the app doesn't offer what it can't make: nobody plans around a cutaway that won't come, and
// nobody pays for a storyboard that can't move. It's found out from the answers themselves, and it's over with the
// first one that's a yes. The words of every new hook ask there too, so topping it up is all anybody has to do.

/** Where jobs are run, not where files are kept. */
const RUNS = /^https:\/\/(queue\.)?fal\.run\//i;
/** What it says when it's empty ("User is locked. Reason: Exhausted balance.", checked live on 2026-12-29). */
const EMPTY = /exhausted balance|user is locked|insufficient (?:balance|funds|credits?)/i;
/** How long what was found out is good for here before the others are asked. */
const FRESH_MS = 20_000;

/**
 * @param {{ fetch: typeof fetch, flags?: { get(name: string): Promise<boolean>, set(name: string, on: boolean): Promise<void> } }} deps
 *   `flags`: kept where every copy of this server can see it. Without it, each one finds out for itself.
 */
export function createPurse({ fetch: doFetch, flags }) {
  let dry;
  let asked = 0;

  async function say(now) {
    asked = Date.now();
    if (dry === now) return;
    dry = now;
    if (now) console.error('purse: the account the video work runs on is empty');
    await flags?.set('fal-dry', now).catch((err) => console.error('purse: not written down', err instanceof Error ? err.message : err));
  }

  return {
    async fetch(url, init) {
      const res = await doFetch(url, init);
      if (!RUNS.test(String(url))) return res;
      if (res.ok) {
        // Only a job it took says there's money: asking how an old one is doing is free.
        if ((init?.method ?? 'GET').toUpperCase() === 'POST') await say(false);
      } else if ([401, 402, 403, 429].includes(res.status)) {
        if (EMPTY.test(await res.clone().text().catch(() => ''))) await say(true);
      }
      return res;
    },
    /** What's known right now, without asking anybody. */
    dry: () => dry === true,
    /** Asks the others, if it's been a while. */
    async look() {
      if (flags && Date.now() - asked > FRESH_MS) {
        asked = Date.now();
        dry = await flags.get('fal-dry').catch(() => dry);
      }
      return dry === true;
    },
  };
}

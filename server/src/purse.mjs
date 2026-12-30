// The accounts the studio runs on are prepaid, and a key can stop working. When the one the video work runs on is dry,
// or the one the director thinks with says no, every job there is turned down. So until it says yes again the app
// doesn't offer what it can't do: nobody plans around a cutaway that won't come, pays for a storyboard that can't move,
// or signs in to talk to a director who can't answer. It's found out from the answers themselves, and it's over with the
// first one that's a yes. The words of every new hook ask both, so topping it up is all anybody has to do.

/** What it says when it's empty ("User is locked. Reason: Exhausted balance.", checked live on 2026-12-29). */
const EMPTY = /exhausted balance|user is locked|insufficient (?:balance|funds|credits?)/i;

const ACCOUNTS = {
  // Where jobs are run, not where files are kept.
  fal: { runs: /^https:\/\/(queue\.)?fal\.run\//i, out: (status, said) => [401, 402, 403, 429].includes(status) && EMPTY.test(said), says: 'the account the video work runs on is empty' },
  // A key that's no good ("invalid x-api-key", off the live site on 2026-12-29), or nothing left to pay with. Busy isn't out.
  brain: { runs: /^https:\/\/api\.anthropic\.com\//i, out: (status, said) => status === 401 || (status === 400 && /credit balance is too low/i.test(said)), says: 'the director has nothing to think with: the key is no good, or its balance is gone' },
};
/** How long what was found out is good for here before the others are asked. */
const FRESH_MS = 20_000;

/**
 * @param {{ fetch: typeof fetch, brain?: string, flags?: { get(name: string): Promise<boolean>, set(name: string, on: boolean): Promise<void> } }} deps
 *   `flags`: kept where every copy of this server can see it. Without it, each one finds out for itself.
 *   `brain`: which key the director thinks with, in a word that isn't the key: with a new one, what the old one said doesn't count.
 */
export function createPurse({ fetch: doFetch, brain = '', flags }) {
  const names = { fal: 'fal-dry', brain: `brain-out${brain && `-${brain}`}` };
  const out = {};
  let asked = 0;

  async function say(who, now) {
    asked = Date.now();
    if (out[who] === now) return;
    out[who] = now;
    if (now) console.error(`purse: ${ACCOUNTS[who].says}`);
    await flags?.set(names[who], now).catch((err) => console.error('purse: not written down', err instanceof Error ? err.message : err));
  }

  return {
    async fetch(url, init) {
      const res = await doFetch(url, init);
      const who = Object.keys(ACCOUNTS).find((k) => ACCOUNTS[k].runs.test(String(url)));
      if (!who) return res;
      if (res.ok) {
        // Only a job it took says there's money: asking how an old one is doing is free.
        if ((init?.method ?? 'GET').toUpperCase() === 'POST') await say(who, false);
      } else if (res.status < 500 && ACCOUNTS[who].out(res.status, await res.clone().text().catch(() => ''))) {
        await say(who, true);
      }
      return res;
    },
    /** What's known right now, without asking anybody: the video work's account is empty. */
    dry: () => out.fal === true,
    /** And the director can't think. */
    blank: () => out.brain === true,
    /** Asks the others, if it's been a while. */
    async look() {
      if (flags && Date.now() - asked > FRESH_MS) {
        asked = Date.now();
        await Promise.all(Object.keys(names).map(async (who) => void (out[who] = await flags.get(names[who]).catch(() => out[who]))));
      }
      return out.fal === true;
    },
  };
}

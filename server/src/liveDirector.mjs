import { createHash } from 'node:crypto';

import { ProviderError } from './beeble.mjs';

// The director who listens and talks at the same time (Nuance Live, https://docs.nuancelabs.ai, read 2026-12-31).
// Their model does the talking, off a brief and tools of ours that never change: every new brief is reviewed over
// there and there's a limit a day, so what's going on in the video goes to them as notes during the call instead.
// The page runs the tools. Their AI label has to stay in view.

export const LIVE_ID = 'live-nova';
export const LIVE_NAME = 'Nova Live';
/** A call this long at most, in minutes, so one left open can't run for an hour. */
export const LIVE_MINUTES = 15;
/** What a minute costs the studio. */
export const LIVE_USD = 0.1;

export function createLiveDirector({ apiKey, base = 'https://api.nuancelabs.ai', fetch: doFetch = globalThis.fetch }) {
  return {
    /** A one-time way in. `userId` never leaves as it is: over there they're a number. */
    async session({ brief, tools, how, userId }) {
      const res = await doFetch(`${base.replace(/\/$/, '')}/session-tokens`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          personality: { system_prompt: brief, persona_id: 'mira' },
          end_user_id: createHash('sha256').update(`showtime:${userId ?? 'owner'}`).digest('hex').slice(0, 40),
          interface_setup: {
            delegation: { type: 'responses', responses: { model: 'default', instructions: how, tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input_schema })) } },
            runtime_tools: { stay_quiet: true, end_call: false },
            video: { input: { camera: true } },
          },
        }),
      });
      const data = await res.json().catch(() => undefined);
      if (!res.ok || typeof data?.token !== 'string') {
        const why = data?.code ?? data?.error?.code ?? data?.detail?.code;
        console.error('studio: live director', res.status, why, JSON.stringify(data ?? {}).slice(0, 400));
        if (res.status === 429 || res.status === 409 || res.status === 503) throw new ProviderError("Nova's on another set right now. Try again in a minute, or pick another director.", 503, 'DIRECTOR_BUSY');
        throw new ProviderError("Nova couldn't get on this time. Pick another director for now.", 502, 'NO_FACE');
      }
      if (data.warnings?.length) console.warn('studio: live director', JSON.stringify(data.warnings).slice(0, 600));
      return { sessionToken: data.token };
    },
  };
}

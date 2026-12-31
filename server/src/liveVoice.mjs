import { createHash } from 'node:crypto';

import { ProviderError } from './beeble.mjs';

// The voice of a director who listens and talks at the same time (OpenAI's GPT-Live, read 2026-12-31:
// https://developers.openai.com/api/docs/guides/voice-webrtc?api=live and /guides/live-delegation). The page
// connects straight to it: its offer comes through here, and what goes back is the answer, so the key never leaves.
// It does the talking off a brief made for this call. Anything that changes the video, or takes some thought, it
// hands off ("client" delegation) and the page asks Claude, the same director as always.
// What a call costs: 5 cents a minute, 7 with the camera on.

/** A call this long at most, in minutes, so one left open can't run for an hour. */
export const LIVE_MINUTES = 15;
/** What a minute of the voice costs the studio, with the camera on. */
export const LIVE_USD = 0.07;
const MODEL = 'gpt-live-1.2';

/** Who sounds like what. Everybody else goes by how low their own voice is. */
const VOICE_OF = { nova: 'marin', mack: 'meridian', cody: 'cinder', rafa: 'destello', sol: 'willow', remy: 'gleam' };
export const liveVoiceFor = ({ id, low } = {}) => VOICE_OF[id] ?? (low ? 'meridian' : 'gleam');

/**
 * @param {{ apiKey: string, base?: string, model?: string, fetch?: typeof fetch }} cfg
 */
export function createLiveVoice({ apiKey, base = 'https://api.openai.com', model = MODEL, fetch: doFetch = globalThis.fetch }) {
  const open = async (session, sdp, userId) => {
    const res = await doFetch(`${base.replace(/\/$/, '')}/v1/live/sessions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        // Over there they're a number, never who they are.
        'openai-safety-identifier': createHash('sha256').update(`showtime:${userId ?? 'owner'}`).digest('hex').slice(0, 40),
      },
      body: JSON.stringify({ session, transport: { type: 'webrtc', sdp } }),
    });
    return { res, data: await res.json().catch(() => undefined) };
  };
  return {
    /** Puts them on: the page's offer in, their answer out. */
    async session({ sdp, instructions, voice, userId }) {
      const plain = { model, instructions, delegation: { type: 'client' } };
      let { res, data } = await open({ ...plain, audio: { output: { voice } }, speech_eagerness: 'medium' }, sdp, userId);
      // A voice that's gone or a setting they don't take anymore: they still get on, sounding like the usual one.
      if (res.status === 400) {
        console.error('studio: live voice', voice, JSON.stringify(data?.error ?? {}).slice(0, 300));
        ({ res, data } = await open(plain, sdp, userId));
      }
      if (!res.ok || typeof data?.transport?.sdp !== 'string') {
        const { code, type, message } = data?.error ?? {};
        console.error('studio: live voice', res.status, code ?? type, String(message ?? '').slice(0, 300));
        const why = `${res.status} ${code ?? type ?? 'no answer'}`;
        throw Object.assign(new ProviderError("Your director's voice couldn't get on.", res.status === 429 || res.status >= 500 ? 503 : 502, 'NO_VOICE'), { why });
      }
      return { sdp: data.transport.sdp };
    },
  };
}

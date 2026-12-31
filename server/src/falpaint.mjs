// Pictures through fal. The two painters the studio likes best are on there too, next to Meta's, so one prepaid
// account is enough to draw with: when a painter's own account has nothing on it, the same painter is asked here.
//
// Checked on 2026-12-30 against https://fal.ai/models/openai/gpt-image-2.6/sunburst/edit/llms.txt (the same asks as 2.5
// at the same price, and `reasoning_effort`: how much it plans before it draws),
// https://fal.ai/models/google/nano-banana-3/edit/api and https://fal.ai/models/meta/muse-image-2/edit/api: `image_urls`
// takes data URIs, `sync_mode` answers with one and keeps nothing in their history. On arena.ai's board for editing
// with several pictures (2026-12-29) they're 2nd, 3rd and 4th, and Meta's is a cent.

import { ProviderError } from './beeble.mjs';
import { falError } from './falresult.mjs';

const QUEUE = 'https://queue.fal.run/';
const ASK_MS = 1200;

/** Each one as fal has it: from words alone, and from pictures. `usd` is what one costs us, about. */
export const FAL_PAINTERS = {
  openai: {
    words: 'openai/gpt-image-2.6/sunburst/text-to-image',
    pictures: 'openai/gpt-image-2.6/sunburst/edit',
    ask: (aspect, fine) => ({ image_size: aspect === '16:9' ? { width: 1792, height: 1008 } : { width: 1008, height: 1792 }, quality: fine ? 'xhigh' : 'high', reasoning_effort: fine ? 'high' : 'medium', output_compression: 92 }),
    usd: 0.12,
  },
  google: { words: 'google/nano-banana-3', pictures: 'google/nano-banana-3/edit', ask: (aspect) => ({ aspect_ratio: aspect, resolution: '1K' }), usd: 0.05 },
  muse: { words: 'meta/muse-image-2', pictures: 'meta/muse-image-2/edit', ask: (aspect) => ({ aspect_ratio: aspect }), usd: 0.01 },
};

const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const stop = () => (clearTimeout(timer), reject(signal.reason ?? new Error('Stopped')));
    const timer = setTimeout(() => (signal?.removeEventListener('abort', stop), resolve()), ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });

/** A file's bytes as base64, a piece at a time: all of them at once is more than a call can carry. */
function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/**
 * One picture. It's asked for and then asked after, because the best of them can take a couple of minutes, and a
 * line that's held open that long gets dropped.
 * @param {{ key: string, fetch: typeof fetch, askMs?: number }} cfg
 * @param {{ painter: keyof typeof FAL_PAINTERS, prompt: string, pictures: { b64: string, mime: string }[], aspect: '9:16' | '16:9', signal?: AbortSignal, fine?: boolean }} job
 *   `fine`: the one the rest are drawn from, so it's worth twice the money
 * @returns {Promise<{ b64: string, mime: string }>}
 */
export async function falPicture(cfg, { painter, prompt, pictures, aspect, signal, fine = true }) {
  const who = FAL_PAINTERS[painter];
  const ask = async (method, url, body) => {
    if (!String(url).startsWith(QUEUE)) throw new ProviderError('Unexpected drawing job address.', 502);
    const res = await cfg.fetch(url, {
      method,
      headers: { authorization: `Key ${cfg.key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw falError(data, res.status);
    return data;
  };
  const job = await ask('POST', QUEUE + (pictures.length ? who.pictures : who.words), {
    prompt,
    ...(pictures.length ? { image_urls: pictures.map((x) => `data:${x.mime};base64,${x.b64}`) } : {}),
    ...who.ask(aspect === '16:9' ? '16:9' : '9:16', fine),
    num_images: 1,
    output_format: 'jpeg',
    sync_mode: true,
  });
  try {
    for (;;) {
      const now = await ask('GET', job.status_url);
      if (now?.error) throw new ProviderError(typeof now.error === 'string' ? now.error : 'The picture could not be made.', 422);
      if (now?.status === 'COMPLETED') break;
      await pause(cfg.askMs ?? ASK_MS, signal);
    }
  } catch (err) {
    // Nobody's waiting on it anymore, so it isn't paid for if it hasn't started.
    if (signal?.aborted) void cfg.fetch(`${job.response_url}/cancel`, { method: 'PUT', headers: { authorization: `Key ${cfg.key}` } }).catch(() => undefined);
    throw err;
  }
  const url = (await ask('GET', job.response_url))?.images?.[0]?.url;
  if (typeof url !== 'string') throw new ProviderError('The image model finished without an image.', 502);
  const inside = /^data:([\w/+.-]+);base64,(.+)$/s.exec(url);
  if (inside) return { mime: inside[1], b64: inside[2] };
  const file = await cfg.fetch(url, { signal });
  if (!file.ok) throw new ProviderError('The picture could not be fetched.', 502);
  return { mime: file.headers.get('content-type')?.split(';')[0] || 'image/jpeg', b64: base64(new Uint8Array(await file.arrayBuffer())) };
}

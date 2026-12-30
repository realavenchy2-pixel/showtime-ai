// The 1440p and 4K finish: Topaz upscaling through fal.
//
// The app renders the video on the phone or computer, sends the file straight to fal's storage
// (a signed upload, so a big file never passes through this server), then this server asks Topaz
// to upscale it and hands back the finished file's address.
//
// Two looks:
//   clean   Topaz Proteus on fal-ai/topaz/upscale/video: sharpens and cleans, true to the footage.
//   detail  Topaz Starlight on topaz/upscale/video/generative: rebuilds fine texture. About 3x the cost.
//
// Checked against https://fal.ai/models/fal-ai/topaz/upscale/video/llms.txt and
// https://fal.ai/models/topaz/upscale/video/generative/llms.txt on 2026-11-26. Storage upload is the
// two-step initiate-then-PUT that fal's own clients use.

import { ProviderError } from './beeble.mjs';
import { videoSeconds } from './duration.mjs';
import { falError, falResult } from './falresult.mjs';
import { CLIP_TYPES } from './watch.mjs';

const FAL_QUEUE = 'https://queue.fal.run/';

function b64url(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(text) {
  return atob(text.replace(/-/g, '+').replace(/_/g, '/'));
}

/** fal hands out files from these hosts; the upscale only takes a file fal already holds. */
const FAL_FILE = /^https:\/\/([a-z0-9-]+\.)*fal\.media\//i;

/**
 * @param {{ falKey?: string, fetch?: typeof fetch, restUrl?: string, cleanModel?: string, detailModel?: string }} cfg
 */
export function createUpscale(cfg) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const rest = (cfg.restUrl || 'https://rest.alpha.fal.ai').replace(/\/+$/, '');
  const endpoints = {
    clean: cfg.cleanModel || 'fal-ai/topaz/upscale/video',
    detail: cfg.detailModel || 'topaz/upscale/video/generative',
  };

  async function fal(method, url, body, headers) {
    const res = await doFetch(url, {
      method,
      headers: { Authorization: `Key ${cfg.falKey}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw falError(data, res.status);
    return data;
  }

  /** Where a job is asked about, out of its id. */
  function urls(id) {
    let pair;
    try {
      pair = String(id).startsWith('u:') ? JSON.parse(unb64url(String(id).slice(2))) : undefined;
    } catch {
      pair = undefined;
    }
    if (!Array.isArray(pair)) throw new ProviderError('Unknown upscale job.', 404);
    if (!pair.every((u) => String(u).startsWith(FAL_QUEUE))) throw new ProviderError('Unexpected upscale job address.', 400);
    return { statusUrl: String(pair[0]), responseUrl: String(pair[1]) };
  }

  function need() {
    if (!cfg.falKey) throw new ProviderError('Upscaling is not set up on this server yet (it needs FAL_KEY).', 501, 'NOT_CONFIGURED');
  }

  return {
    /** Which upscale looks this server can run. None while the account it runs on is empty (`purse.mjs`). */
    looks() {
      return cfg.falKey && !cfg.dry?.() ? ['clean', 'detail'] : [];
    },

    /** A signed slot in fal's storage for the rendered video. The app uploads to `uploadUrl` itself. */
    async upload(input) {
      need();
      const name = String(input.filename ?? '').slice(-120);
      if (!/\.(mp4|mov|webm)$/i.test(name)) throw new ProviderError('Send a filename ending in .mp4, .mov or .webm.', 400);
      const type = ['video/mp4', 'video/quicktime', 'video/webm'].includes(input.contentType) ? input.contentType : 'video/mp4';
      const slot = await fal('POST', `${rest}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: type, file_name: name });
      if (!slot?.upload_url || !slot?.file_url) throw new ProviderError('fal did not hand out an upload slot.', 502);
      return { uploadUrl: slot.upload_url, fileUrl: slot.file_url };
    },

    /** A signed slot in fal's storage for the artist's song, so the song read can listen to it. */
    async uploadAudio(input) {
      need();
      const name = String(input.filename ?? '').slice(-120);
      if (!/\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(name)) throw new ProviderError('Send a filename ending in .mp3, .m4a, .aac, .wav, .ogg or .flac.', 400);
      const type = /^audio\/[\w.+-]+$/.test(String(input.contentType)) ? input.contentType : 'audio/mpeg';
      const slot = await fal('POST', `${rest}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: type, file_name: name });
      if (!slot?.upload_url || !slot?.file_url) throw new ProviderError('fal did not hand out an upload slot.', 502);
      return { uploadUrl: slot.upload_url, fileUrl: slot.file_url };
    },

    /**
     * A signed slot for a clip the artist shows their director. It's somebody else's video as often as not, and
     * nobody needs it after it's been watched, so storage lets go of it within the hour (the header is the one
     * fal's own client sends, @fal-ai/client 1.11).
     */
    async uploadClip(input) {
      need();
      const name = String(input.filename ?? '').slice(-120);
      if (!/\.(mp4|m4v|mov|webm|3gp)$/i.test(name)) throw new ProviderError('Send a filename ending in .mp4, .m4v, .mov, .webm or .3gp.', 400);
      const type = CLIP_TYPES.includes(input.contentType) ? input.contentType : 'video/mp4';
      const slot = await fal('POST', `${rest}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: type, file_name: name }, { 'x-fal-object-lifecycle': JSON.stringify({ expiration_duration_seconds: 3600 }) });
      if (!slot?.upload_url || !slot?.file_url) throw new ProviderError('fal did not hand out an upload slot.', 502);
      return { uploadUrl: slot.upload_url, fileUrl: slot.file_url };
    },

    /** Puts a picture the app sent into fal's storage, and hands back its address. */
    async putPicture({ b64, mime }) {
      need();
      const name = `frame.${/jpeg/.test(mime) ? 'jpg' : /webp/.test(mime) ? 'webp' : 'png'}`;
      const slot = await fal('POST', `${rest}/storage/upload/initiate?storage_type=fal-cdn-v3`, { content_type: mime, file_name: name });
      if (!slot?.upload_url || !slot?.file_url) throw new ProviderError('fal did not hand out an upload slot.', 502);
      const put = await doFetch(slot.upload_url, { method: 'PUT', headers: { 'content-type': mime }, body: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) });
      if (!put.ok) throw new ProviderError(`The picture could not be stored (${put.status}).`, 502);
      return slot.file_url;
    },

    /**
     * Starts the upscale. `factor` is how many times bigger, 1 to 4 (a 1080p render to 4K is 2).
     * @param {{ videoUrl: string, factor: number, look?: 'clean' | 'detail' }} input
     */
    async start(input) {
      need();
      const videoUrl = String(input.videoUrl ?? '');
      if (!FAL_FILE.test(videoUrl)) throw new ProviderError('Upload the video to fal storage first.', 400);
      const factor = Number(input.factor);
      if (!(factor >= 1 && factor <= 4)) throw new ProviderError('The upscale factor must be between 1 and 4.', 400);
      const look = input.look === 'detail' ? 'detail' : 'clean';
      // H.264 out, so every browser and phone can play the file; H.265 is fal's default.
      const job =
        look === 'clean'
          ? { video_url: videoUrl, model: 'Proteus', upscale_factor: Math.round(factor * 1000) / 1000, H264_output: true }
          : { video_url: videoUrl, upscale_factor: Math.round(factor * 1000) / 1000, H264_output: true };
      const q = await fal('POST', FAL_QUEUE + endpoints[look], job);
      if (!q?.status_url || !q?.response_url) throw new ProviderError('fal did not queue the upscale.', 502);
      return { id: `u:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued', look };
    },

    /** How long the video at `url` really runs, in seconds, or undefined when the file won't say. */
    async seconds(url) {
      if (!FAL_FILE.test(String(url))) throw new ProviderError('Upload the video to fal storage first.', 400);
      return videoSeconds(doFetch, String(url));
    },

    /**
     * Stops a job. `started` says whether it was already being made: still in line, it costs nobody anything.
     */
    async cancel(id) {
      need();
      const { statusUrl, responseUrl } = urls(id);
      const word = String((await fal('GET', statusUrl).catch(() => undefined))?.status ?? '').toUpperCase();
      if (word === 'COMPLETED') return { started: true };
      await fal('PUT', `${responseUrl}/cancel`).catch(() => undefined);
      return { started: word !== 'IN_QUEUE' };
    },

    async status(id) {
      need();
      const { statusUrl, responseUrl } = urls(id);
      const s = await fal('GET', statusUrl);
      const word = String(s?.status ?? '').toUpperCase();
      if (word === 'COMPLETED') return falResult({ id, status: s, ask: () => fal('GET', responseUrl), pick: (out) => out?.video?.url, empty: 'The upscale came back empty.', broke: 'The upscale failed.' });
      if (/FAIL|ERROR|CANCEL/.test(word)) return { id, status: 'failed', error: s?.error ?? 'The upscale failed.' };
      return { id, status: word === 'IN_QUEUE' ? 'queued' : 'rendering' };
    },
  };
}

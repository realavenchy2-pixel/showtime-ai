// B-roll generation. Muse Video 2 (the default, #1 on Arena's text-to-video board on 2026-12-16) and
// MiniMax H3 run through fal's queue; MAGI-2 runs through the Higgsfield API; Gemini Omni (the backup
// for a redo) runs through fal when FAL_OMNI_MODEL names an endpoint, otherwise straight from Google
// when GEMINI_API_KEY is set.
//
// Muse Video 2 checked against https://fal.ai/models/meta/muse-video-2/text-to-video/llms.txt on
// 2026-12-18: prompt, duration 4 to 30 s, resolution 720p, aspect_ratio 16:9, 9:16, 1:1, 4:3, 3:4 or
// 21:9; the clip is video.url; $0.08 a second. It makes sound too, which the edit leaves under the song.
//
// MAGI-2 checked against https://open.higgsfield.ai/models/sand/magi-2/text-to-video/api-reference and
// https://docs.higgsfield.ai (submit, then poll status_url; a finished clip is video.url) on 2026-11-27.
//
// HappyWan checked against https://fal.ai/models/alibaba/happy-wan/reference-to-video/api on 2026-12-30: prompt,
// reference_image_urls, reference_audio_urls (wav or mp3, 2 to 45 s, 15 MB), resolution 480p, 720p or 1080p,
// aspect_ratio, duration 2 to 45 s; the clip is video.url; $0.10 a second at 720p, and pictures and sound cost
// nothing extra. It's the one that plays along: a close-up of the band goes to it with their room and their song.
//
// fal H3 input checked against https://fal.ai/models/minimax/h3/text-to-video/llms.txt and Omni against
// https://aistudio.google.com/docs/omni.md, both on 2026-11-14.

import { ProviderError } from './beeble.mjs';
import { falError, falResult } from './falresult.mjs';

const FAL_QUEUE = 'https://queue.fal.run/';
const HIGGSFIELD = 'https://api.higgsfield.ai/';

function b64url(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(text) {
  return atob(text.replace(/-/g, '+').replace(/_/g, '/'));
}

/** What a song comes apart into. */
export const PARTS = ['drums', 'bass', 'other', 'vocals'];
/** A link for every part, or nothing when one's missing. */
const allParts = (out) => {
  const links = Object.fromEntries(PARTS.map((name) => [name, out?.[name]?.url]));
  return PARTS.every((name) => typeof links[name] === 'string') ? links : undefined;
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * @param {{ falKey?: string, geminiKey?: string, higgsfieldKey?: string, magiModel?: string, falH3Model?: string, falOmniModel?: string, falMuseModel?: string, falWanModel?: string, falAnimeModel?: string, falAnimeBackupModel?: string, dry?: () => boolean, fetch?: typeof fetch }} cfg
 *   `dry`: fal's account is empty, so nothing that runs there can be made (`purse.mjs`).
 */
export function createBroll(cfg) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const h3 = cfg.falH3Model || 'minimax/h3/text-to-video';
  const muse = cfg.falMuseModel || 'meta/muse-video-2/text-to-video';
  const magi = cfg.magiModel || 'sand/magi-2/text-to-video';
  const wan = cfg.falWanModel || 'alibaba/happy-wan/reference-to-video';
  /** Something that runs on fal can be made: there's a key, and money on it. */
  const canFal = () => !!cfg.falKey && !cfg.dry?.();

  async function higgsfield(method, url, body) {
    if (!url.startsWith(HIGGSFIELD)) throw new ProviderError('Unexpected b-roll job address.', 400);
    const res = await doFetch(url, {
      method,
      headers: { Authorization: `Key ${cfg.higgsfieldKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.detail?.[0]?.msg ?? data?.detail ?? data?.error ?? `Higgsfield answered ${res.status}`, res.status);
    return data;
  }

  async function fal(method, url, body) {
    if (!url.startsWith(FAL_QUEUE)) throw new ProviderError('Unexpected b-roll job address.', 400);
    const res = await doFetch(url, {
      method,
      headers: { Authorization: `Key ${cfg.falKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw falError(data, res.status);
    return data;
  }

  const sfxModel = cfg.falSfxModel || 'mirelo-ai/sfx2.0/video-to-audio';
  const fillModel = cfg.falFillModel || 'fal-ai/wan-vace-14b/inpainting';
  const splitModel = cfg.falSplitModel || 'fal-ai/demucs';

  return {
    /** Premium sound effects run on fal: sound made from what's in the clip. */
    canSfx() {
      return canFal();
    },

    /**
     * Start sound effects for one finished b-roll clip (a link the provider can read).
     * @param {{ videoUrl: string, prompt?: string, durationSec: number }} job
     */
    async sfx(job) {
      if (!cfg.falKey) throw new ProviderError('Sound effects are not set up on this server.', 501, 'NO_SFX');
      const videoUrl = String(job.videoUrl ?? '');
      if (!/^https:\/\//.test(videoUrl)) throw new ProviderError('Sound effects need the clip at a public https link.', 400);
      const q = await fal('POST', FAL_QUEUE + sfxModel, {
        video_url: videoUrl,
        text_prompt: String(job.prompt ?? '').trim().slice(0, 500) || undefined,
        negative_prompt: 'music, singing, speech, talking',
        preserve_speech: false,
        duration: clamp(Number(job.durationSec) || 5, 1, 30),
        num_samples: 1,
        upload_audio_format: 'mp3',
      });
      return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued' };
    },

    async sfxStatus(id) {
      if (!id.startsWith('f:')) throw new ProviderError('Unknown sound job.', 404);
      const [statusUrl, responseUrl] = JSON.parse(unb64url(id.slice(2)));
      const s = await fal('GET', statusUrl);
      const word = String(s.status ?? '').toUpperCase();
      if (word === 'COMPLETED') return falResult({ id, status: s, ask: () => fal('GET', responseUrl), pick: (out) => out?.audio?.[0]?.url, empty: 'The sound came back empty.', broke: 'The sound effects failed.' });
      if (/FAIL|ERROR|CANCEL/.test(word)) return { id, status: 'failed', error: s.error ?? 'The sound effects failed.' };
      return { id, status: word === 'IN_QUEUE' ? 'queued' : 'rendering' };
    },

    /** Taking a song apart: the drums, the bass, the voice and everything else, a file each. */
    canSplit() {
      return canFal();
    },

    /**
     * Demucs on fal, its four-part model (https://fal.ai/models/fal-ai/demucs/llms.txt, 2026-12-30: $0.0007 a second).
     * WAV comes back lined up to the sample; an MP3 of it starts a hair late.
     * @param {{ audioUrl: string }} job
     */
    async split(job) {
      if (!cfg.falKey) throw new ProviderError('Taking a song apart is not set up on this server.', 501, 'NO_SPLIT');
      const q = await fal('POST', FAL_QUEUE + splitModel, { audio_url: String(job.audioUrl ?? ''), model: 'htdemucs', stems: PARTS, output_format: 'wav' });
      if (!q?.status_url || !q?.response_url) throw new ProviderError('The song did not start coming apart.', 502);
      return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued' };
    },

    /** Where that stands. Done, `parts` has a link for each of the four. */
    async splitStatus(id) {
      if (!id.startsWith('f:')) throw new ProviderError('Unknown song job.', 404);
      const [statusUrl, responseUrl] = JSON.parse(unb64url(id.slice(2)));
      const s = await fal('GET', statusUrl);
      const word = String(s.status ?? '').toUpperCase();
      if (word === 'COMPLETED') {
        const { url: parts, ...rest } = await falResult({ id, status: s, ask: () => fal('GET', responseUrl), pick: allParts, empty: 'The song came back empty.', broke: "The song didn't come apart." });
        return parts ? { ...rest, parts } : rest;
      }
      if (/FAIL|ERROR|CANCEL/.test(word)) return { id, status: 'failed', error: s.error ?? "The song didn't come apart." };
      return { id, status: word === 'IN_QUEUE' ? 'queued' : 'rendering' };
    },

    /** Change any part: redraw a marked box over a stretch of the finished video. Runs on fal. */
    canFill() {
      return canFal();
    },

    /**
     * @param {{ videoUrl: string, mask: string, prompt: string }} job
     *   videoUrl: the stretch to change, already in fal storage. mask: a PNG data URL, white where
     *   to redraw on the first frame; the model follows that part through the clip.
     */
    async fill(job) {
      if (!cfg.falKey) throw new ProviderError('Changing part of the video is not set up on this server.', 501, 'NO_FILL');
      const videoUrl = String(job.videoUrl ?? '');
      if (!/^https:\/\//.test(videoUrl)) throw new ProviderError('Upload the stretch to change first.', 400);
      const mask = String(job.mask ?? '');
      if (!/^data:image\/(png|jpeg);base64,/.test(mask) || mask.length > 2_000_000) throw new ProviderError('Mark the part to change.', 400);
      const prompt = String(job.prompt ?? '').trim().slice(0, 1000);
      if (!prompt) throw new ProviderError('Say what goes in the box.', 400);
      const q = await fal('POST', FAL_QUEUE + fillModel, {
        prompt,
        video_url: videoUrl,
        mask_image_url: mask,
        match_input_num_frames: true,
        match_input_frames_per_second: true,
        resolution: '720p',
        aspect_ratio: 'auto',
        video_quality: 'high',
      });
      return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued' };
    },

    async fillStatus(id) {
      if (!id.startsWith('f:')) throw new ProviderError('Unknown change.', 404);
      const [statusUrl, responseUrl] = JSON.parse(unb64url(id.slice(2)));
      const s = await fal('GET', statusUrl);
      const word = String(s.status ?? '').toUpperCase();
      if (word === 'COMPLETED') return falResult({ id, status: s, ask: () => fal('GET', responseUrl), pick: (out) => out?.video?.url, empty: 'The change came back empty.', broke: 'The change failed.' });
      if (/FAIL|ERROR|CANCEL/.test(word)) return { id, status: 'failed', error: s.error ?? 'The change failed.' };
      return { id, status: word === 'IN_QUEUE' ? 'queued' : 'rendering' };
    },

    /** Brings a drawn frame to life. Runs on fal. */
    canAnimate() {
      return canFal();
    },

    /**
     * One anime or game shot: `stillUrl` is its first frame, on fal's storage. Asked about like any cutaway
     * (`status`). `first` is the engine that suits it. If that one won't take it, the other gets it right away;
     * `backup` starts there, for a shot the first one couldn't finish.
     * @param {{ stillUrl: string, prompt: string, seconds: number, aspect: string, first?: 'kling' | 'muse', backup?: boolean }} job
     */
    async animate(job) {
      if (!cfg.falKey) throw new ProviderError('Anime is not set up on this server.', 501, 'NO_ANIME');
      const seconds = Math.ceil(Number(job.seconds) || 3);
      const asks = {
        kling: () => fal('POST', FAL_QUEUE + (cfg.falAnimeModel || 'fal-ai/kling-video/v4/image-to-video'), { start_image_url: job.stillUrl, prompt: job.prompt, duration: clamp(seconds, 3, 10), resolution: '720p' }),
        muse: () => fal('POST', FAL_QUEUE + (cfg.falAnimeBackupModel || 'meta/muse-video-2/image-to-video'), { image_url: job.stillUrl, prompt: job.prompt, duration: clamp(seconds, 4, 10), resolution: '720p', aspect_ratio: job.aspect === '16:9' ? '16:9' : '9:16' }),
      };
      const order = (job.first === 'muse') !== !!job.backup ? ['muse', 'kling'] : ['kling', 'muse'];
      let last;
      for (const model of order) {
        try {
          const q = await asks[model]();
          if (!q?.status_url || !q?.response_url) throw new ProviderError('The shot did not start.', 502);
          return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued', model, seconds: clamp(seconds, model === 'kling' ? 3 : 4, 10) };
        } catch (err) {
          last = err;
          console.error(`anime: ${model} would not start`, err instanceof Error ? err.message : err);
        }
      }
      throw last;
    },

    /** Something can be made here that plays along with a song. */
    canPlayAlong() {
      return canFal();
    },

    /**
     * A clip that plays along: a picture of the room with the band in it, the part of the song, and the words. Asked
     * about like any cutaway (`status`).
     * @param {{ prompt: string, imageUrl: string, audioUrl: string, seconds: number, aspect: string }} job
     */
    async playAlong(job) {
      if (!cfg.falKey) throw new ProviderError('No b-roll provider is set up on this server.', 501, 'NO_BROLL');
      const q = await fal('POST', FAL_QUEUE + wan, {
        prompt: job.prompt,
        reference_image_urls: [job.imageUrl],
        reference_audio_urls: [job.audioUrl],
        resolution: '720p',
        aspect_ratio: job.aspect === '16:9' ? '16:9' : '9:16',
        duration: clamp(Math.round(job.seconds), 2, 45),
        audio: true,
      });
      if (!q?.status_url || !q?.response_url) throw new ProviderError('The clip did not start.', 502);
      return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued', model: 'wan' };
    },

    /** Which b-roll models this server can run. */
    models() {
      const out = [];
      // The first one is what runs when the one asked for isn't here.
      if (canFal()) out.push('muse');
      if (cfg.higgsfieldKey) out.push('magi');
      if (canFal()) out.push('h3');
      if ((canFal() && cfg.falOmniModel) || cfg.geminiKey) out.push('omni');
      return out;
    },

    /**
     * @param {{ model: 'muse' | 'magi' | 'h3' | 'omni', prompt: string, durationSec: number, aspect: string }} job
     * @returns {Promise<{ id: string, status: string, url?: string, dataUrl?: string, model: string }>}
     */
    async start(job) {
      const prompt = String(job.prompt ?? '').trim().slice(0, 2000);
      if (!prompt) throw new ProviderError('B-roll needs a description of the shot.', 400);
      const available = this.models();
      if (available.length === 0) throw new ProviderError('No b-roll provider is set up on this server.', 501, 'NO_BROLL');
      const model = available.includes(job.model) ? job.model : available[0];
      const aspect = ['16:9', '9:16', '1:1'].includes(job.aspect) ? job.aspect : '16:9';

      if (model === 'magi') {
        // No generated sound: the song plays under every cutaway.
        const q = await higgsfield('POST', HIGGSFIELD + magi, { prompt, duration: clamp(Math.round(job.durationSec), 4, 30), resolution: '1080p', aspect_ratio: aspect, generate_audio: false });
        if (typeof q?.status_url !== 'string') throw new ProviderError('The b-roll job did not start.', 502);
        return { id: `h:${b64url(q.status_url)}`, status: 'queued', model };
      }

      if (model === 'muse' || model === 'h3' || (model === 'omni' && canFal() && cfg.falOmniModel)) {
        const endpoint = model === 'muse' ? muse : model === 'h3' ? h3 : cfg.falOmniModel;
        const input =
          model === 'muse'
            ? { prompt, duration: clamp(Math.round(job.durationSec), 4, 30), resolution: '720p', aspect_ratio: aspect }
            : model === 'h3'
              ? { prompt, duration: clamp(Math.round(job.durationSec), 5, 15), resolution: '768P', aspect_ratio: aspect, prompt_expansion_mode: 'fast' }
              : { prompt, duration: clamp(Math.round(job.durationSec), 3, 15), aspect_ratio: aspect === '1:1' ? '16:9' : aspect };
        const q = await fal('POST', FAL_QUEUE + endpoint, input);
        return { id: `f:${b64url(JSON.stringify([q.status_url, q.response_url]))}`, status: 'queued', model };
      }

      // Gemini Omni straight from Google: one long request that answers with the finished clip.
      const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(cfg.geminiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-omni-1.2-flash',
          input: prompt,
          response_format: { type: 'video', aspect_ratio: aspect === '9:16' ? '9:16' : '16:9', duration: `${clamp(Math.round(job.durationSec), 3, 15)}s` },
        }),
      });
      const data = await res.json().catch(() => undefined);
      if (!res.ok) throw new ProviderError(data?.error?.message ?? `Gemini answered ${res.status}`, res.status);
      const video = (data?.steps ?? []).flatMap((s) => s.content ?? []).find((c) => c.type === 'video' && c.data);
      if (!video) throw new ProviderError('Gemini finished without a video.', 502);
      return { id: 'g:done', status: 'ready', dataUrl: `data:${video.mime_type ?? 'video/mp4'};base64,${video.data}`, model };
    },

    async status(id) {
      if (id.startsWith('h:')) {
        const s = await higgsfield('GET', unb64url(id.slice(2)));
        const word = String(s?.status ?? '');
        if (word === 'completed') {
          const url = s?.video?.url;
          return url ? { id, status: 'ready', url } : { id, status: 'failed', error: 'The clip came back empty.' };
        }
        if (word === 'nsfw') return { id, status: 'failed', error: "The clip was blocked by the content filter. Try describing it another way." };
        if (word === 'failed' || word === 'canceled') return { id, status: 'failed', error: s?.error ?? 'The b-roll render failed.' };
        return { id, status: word === 'queued' ? 'queued' : 'rendering' };
      }
      if (!id.startsWith('f:')) throw new ProviderError('Unknown b-roll job.', 404);
      const [statusUrl, responseUrl] = JSON.parse(unb64url(id.slice(2)));
      const s = await fal('GET', statusUrl);
      const word = String(s.status ?? '').toUpperCase();
      if (word === 'COMPLETED') return falResult({ id, status: s, ask: () => fal('GET', responseUrl), pick: (out) => out?.video?.url ?? out?.videos?.[0]?.url, empty: 'The clip came back empty.', broke: 'The clip failed.' });
      if (/FAIL|ERROR|CANCEL/.test(word)) return { id, status: 'failed', error: s.error ?? 'The b-roll render failed.' };
      return { id, status: word === 'IN_QUEUE' ? 'queued' : 'rendering' };
    },
  };
}

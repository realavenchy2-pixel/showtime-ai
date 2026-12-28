// A video the artist shows their director: a link, a clip off their phone, or something they point the
// camera at. The director watches it, says what makes it work, and names a few things in it that could live
// in the artist's own video. It's the feel that gets taken, never the shots, the story or the look of it.
//
// A YouTube link is watched where it is, by its address: nothing is downloaded, and nothing here keeps it.
// Instagram, TikTok and the rest don't let anybody in that way, so those come as a clip, and so does what a
// phone sees when it's pointed at another screen. A clip goes up and is watched for real, moving and with its
// sound (`seeClip` in songread.mjs), and it's gone within the hour. When it can't go up (too big, a slow line),
// the app sends stills instead: pairs a third of a second apart, so a move still shows as a move.
//
// Checked on 2026-12-28 against https://ai.google.dev/gemini-api/docs/generate-content/video-understanding
// (public YouTube addresses as a file; a frame a second unless video_metadata.fps says more, 66 tokens each at
// low resolution, and 32 a second for the sound; a request with the video in it stays under 20 MB),
// https://ai.google.dev/gemini-api/docs/files (bigger ones, up to 2 GB, kept 48 hours or until they're deleted)
// and https://oembed.com (YouTube's own /oembed gives a video's title without a key).

import { ProviderError } from './beeble.mjs';

/** How much of a video gets watched. What it feels like is clear well before this. */
export const WATCH_SEC = 240;
/** The most frames of a clip, when it comes as stills. */
export const MOST_FRAMES = 16;
/** What a clip can be. Phones hand over .mov and .mp4, browsers record .webm and .mp4. */
export const CLIP_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'];
/** Looks a second. Rap videos cut fast, and at one a second whole shots go by between two looks. The longer it runs, the less it needs. */
export const looksFor = (seconds) => (seconds > 0 && seconds <= 60 ? 4 : 2);

/** The address the watcher takes, from whatever got pasted, or nothing when it's somewhere it can't go. Mirrors `linkOf` in src/engine/shown.ts; a test keeps them in step. */
export function watchLink(text) {
  const found = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s<>"']+/i.exec(String(text ?? '').slice(0, 2000));
  if (!found) return undefined;
  let url;
  try {
    url = new URL(/^https?:/i.test(found[0]) ? found[0] : `https://${found[0]}`);
  } catch {
    return undefined;
  }
  const id = /(^|\.)youtu\.be$/i.test(url.hostname) ? url.pathname.split('/')[1] : (url.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(url.pathname)?.[1]);
  return /^[\w-]{11}$/.test(id ?? '') ? { id, url: `https://www.youtube.com/watch?v=${id}` } : undefined;
}

export const CANT_OPEN = "I can't open that one from here. Save the video or screen record it, then pick it off your phone.";
const GONE = "That one's private or gone, so I can't watch it. Send me another link, or pick a clip off your phone.";

/** What it's called and whose it is. `plays`: it's allowed to play inside the app. A video that isn't there anymore says so here, before anybody tries to watch it. */
export async function aboutLink(doFetch, link) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await doFetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`, { signal: controller.signal });
    if (res.status === 404 || res.status === 400) throw new ProviderError(GONE, 404, 'CANT_WATCH');
    // Shut out of playing anywhere else: it can still be watched, it just doesn't play here.
    if (!res.ok) return { plays: false };
    const out = await res.json();
    const tidy = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
    return { plays: true, ...(tidy(out.title) ? { title: tidy(out.title) } : {}), ...(tidy(out.author_name) ? { by: tidy(out.author_name) } : {}) };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    // Only the name of it is missing.
    return { plays: true };
  } finally {
    clearTimeout(timer);
  }
}

/** What comes back from watching one, whoever watched it. */
export const WATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['saw', 'hits', 'picks'],
  properties: {
    saw: { type: 'array', items: { type: 'string' }, description: 'Three to five short lines, under 14 words each: how it opens, how the camera moves, how fast it cuts, the light and color, the kind of place.' },
    hits: { type: 'string', description: 'The one thing that makes it work, as you would say it out loud. One short sentence.' },
    picks: {
      type: 'array',
      description: "Three to five things in it this artist could have in their own video, the strongest first. Each one is something they can really do.",
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'why'],
        properties: {
          label: { type: 'string', description: 'Two to five plain words, like "One take, no cuts" or "Red light behind you".' },
          why: { type: 'string', description: 'How it would work in theirs, for their song and where they shoot. Under 14 words.' },
        },
      },
    },
  },
};

const flat = (value, most) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, most).replace(/</g, '\u2039');

/** Their song and where they can shoot, in a few lines: what a pick has to work for. */
function theirs(project) {
  const p = project && typeof project === 'object' ? project : {};
  const read = p.songRead ?? {};
  const spots = (Array.isArray(p.scout?.spots) ? p.scout.spots : []).map((s) => flat(s?.name, 40)).filter(Boolean).slice(0, 6);
  return [
    p.song?.title ? `Their song: "${flat(p.song.title, 80)}"${read.genres?.length ? `, ${read.genres.slice(0, 2).map((g) => flat(g, 40)).join(', ')}` : ''}${read.moods?.length ? `, ${read.moods.slice(0, 3).map((m) => flat(m, 20)).join(', ')}` : ''}.` : '',
    p.about ? `It's about: ${flat(p.about, 240)}.` : read.themes?.length ? `It's about: ${read.themes.slice(0, 3).map((t) => flat(t, 60)).join('; ')}.` : '',
    p.brief ? `What they see so far: ${flat(p.brief, 400)}` : '',
    p.backgrounds === 'real' || p.switchOpens ? `They shoot where they really are, with a phone${spots.length ? `: ${spots.join(', ')}` : ''}.` : 'They shoot with a phone, and scenes can be put in new places after.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** What the watcher is asked. `frames`: it's looking at stills of a clip, in pairs, not at the video itself. `filmed`: it was filmed off another screen. */
export function watchBrief(project, { frames = 0, seconds, said, filmed } = {}) {
  const heard = flat(said, 600);
  return `You are a music video director. An artist you're planning a video with just showed you this one because they like something about it.
${frames ? `Above are ${frames} frames of it, in order${seconds ? `, across ${Math.round(seconds)} seconds` : ''}. They come in pairs a third of a second apart: what changes inside a pair is how the camera or the people move, and when two pairs look like different places there was a cut between them. You can't hear it, so say nothing about the sound.` : `Watch it, and listen to how it moves with the music.${filmed ? " They filmed it off another screen with their phone, so look past the glare, the hand shaking and whatever's around that screen: only what's playing on it counts. They may be talking over it." : ''}`}

${theirs(project)}${heard ? `\nWhile they showed it to you they said: "${heard}"` : ''}

Say what you saw, what makes it work, and what they could take from it. Take the feel: how the camera moves, how close it gets, how fast it cuts, the light, the energy, the kind of place, the way they perform to the camera. Never its story, its exact shots, its outfits or its look: theirs has to be theirs.
Every pick has to work with a phone, their song and where they can shoot. If they said what they like, that's the first pick. Leave out anything sexual, guns and drugs. Plain words. Never name anybody in it, never guess who they are, and never repeat its lyrics. If you can't really make out what's in it, leave saw empty.
Answer only with JSON: {"saw": [string], "hits": string, "picks": [{"label": string, "why": string}]}`;
}

/** Kept to what the app can show. Nothing in it means it wasn't really seen. */
export function cleanWatch(raw) {
  const text = (value, most) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
  const seen = new Set();
  const picks = (Array.isArray(raw?.picks) ? raw.picks : [])
    .map((x) => ({ label: text(x?.label, 40).replace(/[.!]+$/, ''), why: text(x?.why, 120) }))
    .filter((x) => x.label && !seen.has(x.label.toLowerCase()) && seen.add(x.label.toLowerCase()))
    .slice(0, 5);
  const saw = (Array.isArray(raw?.saw) ? raw.saw : []).map((x) => text(x, 120)).filter(Boolean).slice(0, 5);
  if (!saw.length || !picks.length) return undefined;
  return { saw, hits: text(raw.hits, 200), picks };
}

// A video the artist shows their director: a link, a clip off their phone, or something they point the
// camera at. The director watches it, says what makes it work, names a few things in it that could live in the
// artist's own video, and breaks down how it's shot: how many takes, how long each one runs, how close it starts
// and ends, and which way whoever's holding the phone walks. How it's shot is what gets taken, never the story,
// the place, the people or the look of it.
//
// A clip off their phone is gone through on the phone first, and where it cuts comes along with it (`cuts`): how
// long a take runs is measured, not guessed.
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
/** More shots than this and it isn't a list of takes anymore: it's a few setups it keeps coming back to. */
export const MOST_SHOTS = 14;
/** Shorter than this, a shot next to another one of the same people is a flash of the same take. */
const FLASH_SEC = 1.2;
/** Who can be playing in a cut to the band. Mirrors `BandPlayer` in src/engine/types.ts; a test keeps them in step. */
export const BAND_IDS = ['drums', 'bass', 'keys', 'guitar', 'strings', 'horns', 'percussion', 'dj'];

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

/** The sets of effects an edit can be like, and how hard one can hit. Mirror `FxPackId` and `FxIntensity` in src/engine/types.ts; a test keeps them in step. */
export const EDIT_PACKS = ['drill', 'trapHype', 'melodic', 'boomBap', 'dark', 'none'];
export const EDIT_HITS = ['Clean', 'Hype', 'Unhinged'];

/** What comes back from watching one, whoever watched it. */
export const WATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['saw', 'hits', 'picks', 'takes', 'edit'],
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
    edit: {
      type: 'object',
      additionalProperties: false,
      required: ['pack', 'hits'],
      description: "How it's edited.",
      properties: {
        pack: { type: 'string', enum: EDIT_PACKS, description: 'The closest to how it feels. drill: cold, fast, shaky. trapHype: bright, flashes, punches on the beat. melodic: smooth, warm, glow. boomBap: old tape, grain. dark: strobes, crushed blacks, glitch. none: you can not tell.' },
        hits: { type: 'string', enum: EDIT_HITS, description: 'Clean: barely any effects, or only on the hook. Hype: effects all the way through. Unhinged: something on every beat.' },
      },
    },
    takes: {
      type: 'array',
      description: 'What there would be to shoot to have it, in the order it comes. Empty when you really can not tell.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'who', 'seconds', 'from', 'to', 'move', 'say', 'player'],
        properties: {
          n: { type: 'integer', description: 'The number of the shot, when the shots were numbered for you. Otherwise 0.' },
          who: { type: 'string', enum: ['artist', 'people', 'else'], description: 'artist: whoever performs the song. people: the band or the people around them. else: a place or a thing.' },
          seconds: { type: 'number', description: 'How long it runs.' },
          from: { type: 'string', enum: ['wide', 'medium', 'close'], description: 'How close it starts. wide: head to toe. medium: the waist or the knees up. close: chest up or closer.' },
          to: { type: 'string', enum: ['wide', 'medium', 'close'], description: 'How close it ends.' },
          move: { type: 'string', enum: ['still', 'push', 'pull', 'arc', 'sway'], description: 'What the camera mostly does. push: walks in. pull: backs away. arc: walks around them. sway: handheld, floating with them. still: it stays put.' },
          say: { type: 'string', description: 'What to tell whoever holds the phone, as an order, under 20 words: where they start, which way they walk, how close they end. The artist is "them".' },
          player: { type: 'string', enum: [...BAND_IDS, 'none'], description: 'In a cut to the band, who is playing.' },
        },
      },
    },
  },
};

const tenth = (n) => Math.round(n * 10) / 10;

/** Kept short without stopping in the middle of a word: at the end of a sentence when one's far enough in, or after a word. */
export function fit(value, most) {
  const t = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (t.length <= most) return t;
  const head = t.slice(0, most + 1);
  const stop = Math.max(...['. ', '! ', '? '].map((x) => head.lastIndexOf(x)));
  if (stop >= most / 2) return head.slice(0, stop + 1);
  const word = head.lastIndexOf(' ');
  return word > most / 3 ? head.slice(0, word).replace(/[\s,;:.-]+$/, '') : t.slice(0, most);
}

/** The shots between the cuts, or nothing when nobody measured any, or there are too many to list. */
export function shotsBetween(cuts, seconds) {
  const end = Number(seconds);
  if (!Array.isArray(cuts) || !(end > 0)) return undefined;
  const at = [...new Set(cuts.map(Number).filter((t) => t > 0.2 && t < end - 0.2))].sort((a, b) => a - b);
  return [0, ...at].map((start, i) => ({ start, end: at[i] ?? end }));
}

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

/** How to break it down, going by where it was measured to cut when somebody did. */
function breakdown(cuts, seconds) {
  const shots = shotsBetween(cuts, seconds);
  const list = shots && shots.length <= MOST_SHOTS;
  const how = list
    ? `It has ${shots.length === 1 ? 'no cuts, so it is one shot' : `${shots.length} shots`}: ${shots.map((s, i) => `${i + 1}. ${tenth(s.start)} to ${tenth(s.end)} seconds`).join('; ')}. Give one for each of them, with its number in n.`
    : shots
      ? `It cuts ${shots.length - 1} times, too fast to list. Name the setups it keeps coming back to instead, the ones somebody would really go and shoot, six at most, with how long each one would run.`
      : 'Give one for every stretch without a cut, with how long it runs. If it cuts faster than every two seconds or so, name the setups it keeps coming back to instead, six at most, with how long each one would run.';
  return `Then break down how it's shot, in takes, for somebody with a phone who wants to shoot theirs the same way. ${how}
For each: who it's on, how close it starts and how close it ends, what the camera does, and say: the order you'd give whoever is holding the phone, like "Start chest up and walk in to their face" or "Start at their knees, back up till you see their shoes, then slide left so the drummer shows behind them". Only the camera and how close: nothing about the place, the clothes or what's in the room.`;
}

/** What the watcher is asked. `frames`: it's looking at stills of a clip, in pairs, not at the video itself. `byShot`: each pair is where a shot starts and where it ends. `filmed`: it was filmed off another screen. */
export function watchBrief(project, { frames = 0, seconds, said, filmed, cuts, byShot } = {}) {
  const heard = flat(said, 600);
  return `You are a music video director. An artist you're planning a video with just showed you this one because they like something about it.
${frames ? `Above are ${frames} frames of it, in order${seconds ? `, across ${Math.round(seconds)} seconds` : ''}. ${byShot ? "They come in pairs: where a shot starts, and where it ends. What changes inside a pair is how the camera moved." : 'They come in pairs a third of a second apart: what changes inside a pair is how the camera or the people move, and when two pairs look like different places there was a cut between them.'} You can't hear it, so say nothing about the sound.` : `Watch it, and listen to how it moves with the music.${filmed ? " They filmed it off another screen with their phone, so look past the glare, the hand shaking and whatever's around that screen: only what's playing on it counts. They may be talking over it." : ''}`}

${theirs(project)}${heard ? `\nWhile they showed it to you they said: "${heard}"` : ''}

Say what you saw, what makes it work, and what they could take from it. Take how it's shot: how the camera moves, how close it gets, how fast it cuts, the light, the energy, the kind of place, the way they perform to the camera. Never its story, its place, its outfits or its look: theirs has to be theirs.
Every pick has to work with a phone, their song and where they can shoot. If they said what they like, that's the first pick. Leave out anything sexual, guns and drugs. Plain words. Never name anybody in it, never guess who they are, and never repeat its lyrics. If you can't really make out what's in it, leave saw empty.

${breakdown(cuts, seconds)}
Last, how it's edited: which of ${EDIT_PACKS.join(', ')} it feels closest to (drill: cold, fast, shaky; trapHype: bright, flashes, punches on the beat; melodic: smooth, warm, glow; boomBap: old tape and grain; dark: strobes, crushed blacks, glitch), and how hard it hits: Clean, Hype or Unhinged.
Answer only with JSON: {"saw": [string], "hits": string, "picks": [{"label": string, "why": string}], "takes": [{"n": number, "who": "artist" | "people" | "else", "seconds": number, "from": "wide" | "medium" | "close", "to": "wide" | "medium" | "close", "move": "still" | "push" | "pull" | "arc" | "sway", "say": string, "player": ${BAND_IDS.map((x) => `"${x}"`).join(' | ')} | "none"}], "edit": {"pack": string, "hits": string}}`;
}

/**
 * The takes, kept to what the app can lay out: as long as they were measured to be, one for each shot, with a flash
 * of the same people put back into the take it came out of.
 */
export function cleanTakes(raw, { cuts, seconds } = {}) {
  const shots = shotsBetween(cuts, seconds);
  const numbered = shots && shots.length <= MOST_SHOTS;
  const one = (x, options, otherwise) => (options.includes(x) ? x : otherwise);
  const seen = new Set();
  const all = (Array.isArray(raw) ? raw : [])
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const shot = numbered ? shots[Number(x.n) - 1] : undefined;
      const from = one(x.from, ['wide', 'medium', 'close'], 'medium');
      const player = one(x.player, BAND_IDS, undefined);
      const who = one(x.who, ['artist', 'people', 'else'], 'artist');
      return {
        n: Number(x.n) || 0,
        who,
        seconds: shot ? shot.end - shot.start : Math.min(600, Number(x.seconds) || 0),
        from,
        to: one(x.to, ['wide', 'medium', 'close'], from),
        move: one(x.move, ['still', 'push', 'pull', 'arc', 'sway'], 'sway'),
        say: fit(x.say, 160),
        ...(who === 'people' && player ? { player } : {}),
      };
    })
    // Numbered for it, each shot is only in there once, and one that isn't a shot isn't in there at all.
    .filter((x) => x.seconds >= 0.3 && x.say && (!numbered || (shots[x.n - 1] && !seen.has(x.n) && seen.add(x.n))))
    .sort((a, b) => (numbered ? a.n - b.n : 0));
  const out = [];
  for (const { n: _n, ...x } of all) {
    const last = out[out.length - 1];
    const same = last && (last.who === 'artist') === (x.who === 'artist');
    if (same && Math.min(last.seconds, x.seconds) < FLASH_SEC) {
      const longer = x.seconds > last.seconds ? x : last;
      out[out.length - 1] = { ...longer, seconds: last.seconds + x.seconds, from: last.from, to: x.to };
    } else out.push(x);
  }
  return out.slice(0, MOST_SHOTS).map((x) => ({ ...x, seconds: tenth(x.seconds) }));
}

/** Kept to what the app can show. Nothing in it means it wasn't really seen. */
export function cleanWatch(raw, measured) {
  const seen = new Set();
  const picks = (Array.isArray(raw?.picks) ? raw.picks : [])
    .map((x) => ({ label: fit(x?.label, 40).replace(/[.!]+$/, ''), why: fit(x?.why, 130) }))
    .filter((x) => x.label && !seen.has(x.label.toLowerCase()) && seen.add(x.label.toLowerCase()))
    .slice(0, 5);
  const saw = (Array.isArray(raw?.saw) ? raw.saw : []).map((x) => fit(x, 120)).filter(Boolean).slice(0, 5);
  if (!saw.length || !picks.length) return undefined;
  const takes = cleanTakes(raw?.takes, measured);
  const pack = EDIT_PACKS.includes(raw?.edit?.pack) && raw.edit.pack !== 'none' ? raw.edit.pack : undefined;
  const edit = pack && { pack, ...(EDIT_HITS.includes(raw.edit.hits) ? { hits: raw.edit.hits } : {}) };
  return { saw, hits: fit(raw.hits, 200), picks, ...(edit ? { edit } : {}), ...(takes.some((t) => t.who === 'artist') ? { takes } : {}) };
}

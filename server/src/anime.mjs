// Anime snippets: original action drawn to a song. The artist brings the song and picks the part; the
// director writes a storyboard for the words in it, shot by shot on the beat; an image model draws one
// hero and a frame for each shot with that same hero in it; and each frame is brought to life for as long
// as it's on screen. The app cuts it together. There's no footage, and nothing here is kept.
//
// Drawing the frame first and animating it after is how these come out best: the drawing decides how it
// looks and the hero stays the same person, and motion models drift off a drawing after a few seconds, so
// every shot is short. Muse Video 2 moves them (real speed and weight: cars that go), at half of what Kling 4.0
// costs, and Kling is behind it for a shot it won't take or couldn't finish: it holds a drawn line best.
//
// Checked on 2026-12-25 against https://fal.ai/models/fal-ai/kling-video/v4/image-to-video/llms.txt
// (start_image_url, prompt, duration 3 to 30 s, resolution 720p, 1080p or 4k; $0.157 a second at 720p) and
// https://fal.ai/models/meta/muse-video-2/image-to-video/llms.txt (image_url, prompt, duration 4 to 30 s,
// 720p, aspect_ratio; $0.08 a second).

import { ProviderError } from './beeble.mjs';
import { callJson, DEFAULT_SMART_MODEL, imageBlocks } from './claude.mjs';
import { actionOf, cityOf, CUTSCENE_LOOK, GAME_CHARACTER, GAME_LOOK, gameSystem, isPlayed, playFields, playFrame, playMove, playOf, SCREENSHOT } from './game.mjs';

/** What's set aside for a drawing, by who's asked first (what it came to is what's logged), and what a second of motion costs on each engine. */
export const DRAW_USD = 0.14;
export const drawUsd = (style, hero) => (isGame(style) ? (hero ? 0.12 : 0.07) : 0.06);
export const MOVE_USD = { kling: 0.157, muse: 0.08 };
/** Who goes first for how it looks: at drawing it, and at moving it. A game is asked for as a screenshot, and one of them gives you one. */
export const painterFor = (style) => (isGame(style) ? 'openai' : 'google');
export const moverFor = () => 'muse';
/** The least each engine makes, however short the shot. */
const LEAST_SEC = { kling: 3, muse: 4 };
/** What a shot is going to cost to move: on the engine that suits it, or on the other one when that's who was asked for. */
export function moveUsd({ style, backup }, seconds) {
  const engine = (moverFor(style) === 'muse') !== !!backup ? 'muse' : 'kling';
  return Math.max(LEAST_SEC[engine], Math.ceil(seconds)) * MOVE_USD[engine];
}
export const MOST_SHOTS = 12;

/** How each style is drawn, in the words the image and motion models get. The app only knows the name. */
const STYLES = {
  cel: 'Hand-painted cel animation look from a late-1980s to 1990s action film: confident ink lines that swell and taper, hard two-tone shadows, painted gouache backgrounds, airbrushed glows, warm film grain, a tight palette with one hot accent color.',
  gloss: 'Modern big-budget anime film look: razor-clean line art, rich gradient shading, volumetric light, glowing particles and energy, deep painted backgrounds full of detail, dramatic lens light.',
  ink: 'Ink anime look: black and white, heavy brush strokes, screen tone, speed lines and splattered ink, bold empty white space, and a single red accent. No other color. Skin is shown in true shades of gray: dark skin is drawn dark, with screen tone and light on it, never left white.',
  game: GAME_LOOK,
  neon: 'Night-city anime look: rain, wet streets and reflections, magenta and cyan rim light on sharp silhouettes, glowing signs too blurred to read, haze between tall buildings.',
};
export const STYLE_IDS = Object.keys(STYLES);

/** The one look that's rendered, not drawn: it moves like a game, and never like a drawing. */
const isGame = (style) => style === 'game';

/** On every drawing and every shot, whoever wrote the words. */
const NEVER = 'Everyone is a grown adult and fully dressed, nothing sexual. No blood, no gore, no real guns, no drugs, no gang signs, no hate symbols.';
const ORIGINAL =
  "Original character and original world. Nothing from any existing anime, manga, game, film, mascot or brand, not in any known studio's or artist's own style, and no famous person. " +
  `No words, letters, numbers, logos, watermarks, speech bubbles or panel borders anywhere. ${NEVER}`;
/** The same for a game, with no comics in it: just naming them, or an "original character", gets one drawn. */
const INVENTED = `Everyone and everything in it is made up: nothing from a game, film or show that exists, no real brand and no famous person. No words, letters, numbers, logos or watermarks anywhere. ${NEVER}`;
/** Up close, a long list of what not to show turns a face into a cartoon of one. What a face could have around it, in one line. */
const INVENTED_SHORT = 'Everyone is made up, a grown adult and fully dressed, and nobody is armed or hurt. No signs, no writing, no logos.';

/** What makes it theirs: every shot is the line over it. Nonstop action is the one that doesn't go by this. */
const EACH_LINE = `- The artist reads each shot next to the words sung over it, and it has to be those words. If a line has a move, a place, a thing or a number in it, that's what's on screen, in that shot and not the one after. A line that's only a feeling gets the moment that would give it to somebody. When the words don't make sense they were heard wrong: go by what the song is about.`;

/** What holds for every storyboard, drawn or built like a game. */
const RULES = `- It's all original. Never name, describe or hint at an existing character, show, game, film, studio, artist or brand. If the artist asks for one, keep the feeling they're after, design something new, and say so in one friendly line in note.
- Everyone is a grown adult and fully dressed. Nothing sexual, no blood or gore, no real guns or drugs, no hate, no real people except the artist from their own photo.
- No words, signs or letters in any picture. The app puts the lyrics on.`;

const BOARD_SYSTEM = `You are an anime action director. You storyboard short original anime for songs: 15 to 30 seconds an artist posts to TikTok and Reels. People should stop scrolling in the first half second, watch it to the end and watch it again.

How you work:
- One hero, one world, one small story told in order: what they want, what's in the way, the turn, the hit. The first shot starts in the middle of something. The last shot is the picture people screenshot.
- You get the shots already cut to the beat: how long each one is, the words sung over it, and how hard the song hits there (energy, 0 to 1). The biggest moments go on the highest energy. Quiet ones breathe: a stare, wind, a hand closing.
- Follow the words. Show what the line means as action, not a picture of each noun. A flex, a loss, a come-up, a threat, a love line: find the move that feels like it. Lyrics about real guns, drugs, crime or sex become fantasy: blades of light, storms, spirit beasts, giant machines, a race across rooftops, a throne in the sky. Never shame the lyric.
- Each shot is one drawing brought to life for a few seconds, so it's one clear action that can happen in that time. Change the size, the angle and the direction every shot: never two alike in a row. Use what anime does best: extreme foreshortening, speed, scale, a silhouette against the light, the held beat right before the hit.
${EACH_LINE}
${RULES}

What you write:
- hero: how the hero looks, for a character designer: hair, face, skin tone, build, outfit, colors, and one thing you'd know them by from far away. Two or three sentences.
- world: where it happens, the time of day, the light and the palette, and what's strange about it. Two sentences.
- frame: what's drawn the instant the shot starts. Where "the hero" is in the picture and how big, the pose caught mid-motion, what's around them, where the light comes from. One or two sentences. Don't describe their looks or outfit again.
- motion: what happens from there in those seconds, in order: the move, the effect, what the hair and cloth do. One or two sentences.
- camera: the size of the shot, the angle and the one camera move. A short phrase.
- beat: the same shot in one short plain line for the artist to read, like you're telling a friend.`;

/** `action`: a game's one wild scene, when it doesn't follow the words. */
const boardSystem = (game, action) => (game ? gameSystem(action ? RULES : `${EACH_LINE}\n${RULES}`, action) : BOARD_SYSTEM);

const SHOT = {
  type: 'object',
  additionalProperties: false,
  required: ['beat', 'frame', 'motion', 'camera'],
  properties: { beat: { type: 'string' }, frame: { type: 'string' }, motion: { type: 'string' }, camera: { type: 'string' } },
};

/** In a game it says what's being played first, then how it looks. */
function shotShape(game, action) {
  if (!game) return SHOT;
  const play = playFields(action);
  return { ...SHOT, required: [...Object.keys(play), ...SHOT.required], properties: { ...play, ...SHOT.properties } };
}

const boardShape = (game, action) => ({
  type: 'object',
  additionalProperties: false,
  required: ['title', 'hero', 'world', 'shots', 'note', 'photoProblem'],
  properties: {
    title: { type: 'string', description: 'What this one is called, 2 to 4 words.' },
    hero: { type: 'string' },
    world: { type: 'string' },
    shots: { type: 'array', items: shotShape(game, action), description: 'One for every shot you were given, in the same order.' },
    note: { type: 'string', description: 'What you say to the artist about it: the idea in one or two short spoken sentences.' },
    photoProblem: { type: 'string', description: "Empty, unless there's a photo that can't be used: it doesn't clearly show one grown-up's face, or whoever is in it looks younger than 18. Then one friendly sentence saying what photo to use instead, and the hero is one you made up." },
  },
});

const againShape = (game, action) => {
  const shape = shotShape(game, action);
  return { ...shape, required: [...shape.required, 'note'], properties: { ...shape.properties, note: { type: 'string', description: 'One short spoken line back to the artist about the change.' } } };
};

const text = (value, most) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
/** The director's camera, as a sentence of its own. */
const cameraText = (value) => text(value, 160).replace(/([^.!?])$/, '$1.');
/** Something the artist typed, kept from closing the tag it sits in. */
const said = (value, most) => text(value, most).replace(/</g, '\u2039');

const cleanShot = (s) => ({ beat: text(s?.beat, 160), frame: text(s?.frame, 600), motion: text(s?.motion, 500), camera: text(s?.camera, 160) });
/** The same, with what's being played in it when it's a game. */
const cleanOne = (s, game) => {
  const play = game ? playOf(s) : undefined;
  return { ...cleanShot(s), ...(play ? { play } : {}) };
};
const whole = (s) => !!(s.beat && s.frame && s.motion);

function songText(song = {}) {
  const moods = (Array.isArray(song.moods) ? song.moods : []).slice(0, 4).map((m) => said(m, 30)).join(', ');
  const themes = (Array.isArray(song.themes) ? song.themes : []).slice(0, 3).map((m) => said(m, 80)).join('; ');
  const about = [`Song: "${said(song.title, 80)}"${song.bpm ? `, ${Math.round(Number(song.bpm)) || ''} BPM` : ''}.`, song.genre ? `Sound: ${said(song.genre, 60)}.` : '', moods ? `Mood: ${moods}.` : '', themes ? `About: ${themes}.` : ''].filter(Boolean).join(' ');
  // The rest of the song says what this part is really about.
  const words = said(song.words, 2400);
  return words ? `${about}\nThe whole song, so you know what it's about (as heard, some words may be off): "${words}"` : about;
}

/**
 * The storyboard for one part of a song, or a new take on one shot of it.
 * @param {{ apiKey: string, smartModel?: string, fetch?: typeof fetch, base?: string }} cfg
 */
export async function animeBoard(cfg, input) {
  const slots = (Array.isArray(input.shots) ? input.shots : []).slice(0, MOST_SHOTS);
  if (!slots.length) throw new ProviderError('Pick a part of the song first.', 400, 'NO_SHOTS');
  const style = STYLES[input.style] ? input.style : 'gloss';
  const game = isGame(style);
  const action = game ? actionOf(input.action) : undefined;
  const photo = input.photo ? imageBlocks([input.photo], 1) : [];
  const model = cfg.smartModel || DEFAULT_SMART_MODEL;
  const cut = slots
    .map((s, i) => `Shot ${i + 1}: ${Math.max(0.5, Math.min(12, Number(s.seconds) || 3)).toFixed(1)} seconds, energy ${Math.max(0, Math.min(1, Number(s.energy) || 0)).toFixed(2)}. Words: ${s.line ? `"${said(s.line, 300)}"` : 'none here, go by the energy'}`)
    .join('\n');
  const look = game
    ? `The game looks like this: ${STYLES[style]}\nThe city: ${cityOf(input.city)}.\nNothing from a game that exists: not its cities, streets, characters, story, name or the way its screen looks.`
    : `Drawn like this: ${STYLES[style]}`;

  if (input.change) {
    const n = Math.max(1, Math.min(slots.length, Math.round(Number(input.change.n)) || 1));
    const board = { hero: said(input.hero, 700), world: said(input.world, 500), shots: (Array.isArray(input.board) ? input.board : []).slice(0, MOST_SHOTS).map((s) => ({ ...(game ? playOf(s) : {}), ...cleanShot(s) })) };
    const ask = said(input.change.said, 400);
    const content = [{ type: 'text', text: `${songText(input.song)}\n${look}\n\nThe cut:\n${cut}\n\nThe storyboard so far:\n<board>\n${JSON.stringify(board).replace(/</g, '\\u003c')}\n</board>\n\nWrite shot ${n} again. ${ask ? `The artist says: "${ask}"` : 'They want a different idea for it, nothing like the one there.'} It still has to follow the shot before it and lead into the next one. Only that shot.` }];
    const { out, usage } = await callJson(cfg, { model, content, schema: againShape(game, action), maxTokens: 3000, effort: 'medium', system: boardSystem(game, action) });
    const shot = cleanOne(out, game);
    if (!whole(shot)) throw new ProviderError("That one didn't come out. Say it another way.", 502, 'NO_ANSWER');
    return { shot, note: text(out.note, 240), model, usage };
  }

  const asked = said(input.idea, 600);
  const them = said(input.heroAsk, 400);
  const ride = game ? said(input.ride, 160) : '';
  const hero = photo.length
    ? `The hero is the artist: that's them in the photo. Describe them so anyone who knows them would know the drawing: hair, facial hair, skin tone, face, build, glasses if they wear them. Then dress them for this world.${them ? ` They asked for: "${them}"` : ''}`
    : `Make up the hero.${them ? ` The artist wants: "${them}"` : ' Someone who belongs to this song.'}`;
  const content = [
    ...photo,
    { type: 'text', text: `${songText(input.song)}\n${look}\n\n${hero}\n${ride ? `What they drive: "${ride}"\n` : ''}${asked ? `${action ? 'What the artist wants in it' : 'What the artist sees when they hear it'}: "${asked}"\n` : ''}\nThe cut, ${slots.length} shots:\n${cut}\n\nWrite the storyboard, all ${slots.length} shots.` },
  ];
  const { out, usage } = await callJson(cfg, { model, content, schema: boardShape(game, action), maxTokens: 9000, effort: 'medium', system: boardSystem(game, action) });
  const shots = (Array.isArray(out?.shots) ? out.shots : []).map((s) => cleanOne(s, game));
  if (!out || shots.length < slots.length || !shots.slice(0, slots.length).every(whole) || !text(out.hero, 10)) throw new ProviderError("The storyboard didn't come out that time. Try it once more.", 502, 'NO_ANSWER');
  const problem = photo.length ? text(out.photoProblem, 240) : '';
  return { title: text(out.title, 48), hero: text(out.hero, 700), world: text(out.world, 500), shots: shots.slice(0, slots.length), note: text(out.note, 400), ...(problem ? { photoProblem: problem } : {}), model, usage };
}

const frameOf = (aspect) => (aspect === '16:9' ? 'wide 16:9' : 'tall 9:16');

/** The character drawing every shot is drawn from. `photo`: it's the artist. */
export function heroPrompt(input, photo) {
  const hero = `The hero: ${text(input.hero, 700)}`;
  const them = 'the same face shape, hair, facial hair, skin tone, build and glasses. Keep their skin tone exactly as it is. The outfit is new.';
  if (isGame(input.style)) {
    return [
      `${SCREENSHOT.hero}: the playable character on one plain light gray background, side by side: the full body from the front, standing, head to shoes; the full body from behind, the same way; and the face up close, three-quarter view. The same person in all three, the same outfit, front and back.`,
      GAME_CHARACTER,
      photo ? `The person in the photo is the hero, scanned into the game. Anyone who knows them has to know them here: ${them}` : '',
      hero,
      INVENTED,
    ].filter(Boolean).join('\n');
  }
  return [
    'Character design for one anime hero, on one plain light gray background: on the left the full body, standing, head to shoes; on the right the face up close, three-quarter view. The same person in both, the same outfit.',
    photo ? `The person in the photo is the hero. Draw them as an anime character anyone who knows them would recognize: ${them}` : '',
    hero,
    `Style: ${STYLES[input.style] ?? STYLES.gloss}`,
    ORIGINAL,
  ].filter(Boolean).join('\n');
}

/** One shot's first frame. The first picture is the hero; a second one is the look of this world so far. */
export function framePrompt(input, seen) {
  if (isGame(input.style)) return screenshotPrompt(input, seen);
  const style = STYLES[input.style] ?? STYLES.gloss;
  const camera = cameraText(input.camera);
  return [
    `One finished frame from an anime music video, ${frameOf(input.aspect)}, filling the whole picture edge to edge.`,
    'The hero is the character in the first picture: the same face, hair, skin tone, build and outfit, every time. Draw them inside this scene, never as a character sheet.',
    seen ? 'The second picture is another shot from the same video: keep its world, colors and line work, but a new composition.' : '',
    `The shot: ${text(input.frame, 600)}`,
    camera ? `Camera: ${camera}` : '',
    `The world: ${text(input.world, 500)}`,
    `Style: ${style}`,
    'Caught mid-motion, a strong clear silhouette, real depth between front, middle and back. Keep the bottom fifth calm: the lyrics go there.',
    ORIGINAL,
  ].filter(Boolean).join('\n');
}

/**
 * The same out of a game. How it's rendered comes first: said last, after the story, a face comes back drawn.
 * A cutscene says as little as it can for the same reason, and its place is the one in the second picture.
 */
function screenshotPrompt(input, seen) {
  // Storyboards from before the modes don't say what's played: they're all gameplay.
  const cutscene = input.mode === 'scene';
  const camera = [playFrame(input.mode), cameraText(input.camera)].filter(Boolean).join(' ');
  return [
    `${cutscene ? SCREENSHOT.scene : SCREENSHOT.played}, ${frameOf(input.aspect)}, filling the whole picture edge to edge.`,
    cutscene ? CUTSCENE_LOOK : GAME_LOOK,
    'The hero is the person in the first picture: the same face, hair, skin tone, build and outfit, and rendered the same way. Put them inside this scene, never as a character sheet.',
    seen ? 'The second picture is another moment from the same game: the same city, light and rendering, but a new composition.' : '',
    `The shot: ${text(input.frame, 600)}`,
    camera ? `Camera: ${camera}` : '',
    cutscene && seen ? '' : `The world: ${text(input.world, 500)}`,
    'Caught mid-motion, real depth between front, middle and back. The bottom fifth stays simple.',
    // The app's screen sits in the top corners. Say so, and a painter draws one there.
    isPlayed(input.mode) ? 'The top quarter is only sky, roofs, lights or shade, with nobody in it.' : '',
    cutscene ? INVENTED_SHORT : INVENTED,
  ].filter(Boolean).join('\n');
}

/** What happens from that frame on. */
export function movePrompt(input) {
  if (isGame(input.style)) {
    const camera = [playMove(input.mode), cameraText(input.camera)].filter(Boolean).join(' ');
    return [
      `${text(input.motion, 500)}${camera ? ` Camera: ${camera}` : ''}`,
      input.mode !== 'scene'
        ? "Smooth, real gameplay footage from an original open-world video game: somebody is playing this. Everything has weight: tires grip and slip, the body leans, feet land, dust and cloth follow. Traffic and people keep living their lives around it. It's already moving in the first frame and never stops."
        : 'A story scene in an original open-world video game, acted by a real person: breath, eyes, small shifts of weight, cloth and hair in the wind, the city alive behind them. It starts moving right away.',
      'The same rendering, light, face, build, outfit and ride from the first frame to the last. One continuous shot, no cuts, nobody new up close, no words, letters, menus or interface, ' + (input.mode === 'fight' ? 'no real guns and no blood.' : 'no weapons and no blood.'),
    ].join(' ');
  }
  return [
    `${text(input.motion, 500)}${input.camera ? ` Camera: ${cameraText(input.camera)}` : ''}`,
    'Hand-drawn anime action: snappy key poses, a held beat before the hit, then fast; speed lines, smears, hair and cloth following through. It starts moving right away.',
    "The drawing never changes: the same line work, flat colors, shading, face and outfit as the first frame. It stays 2D. One continuous shot, no cuts, nobody new, no words or letters, no blood.",
  ].join(' ');
}

/** A picture the app sent, for an image model: JPEG, PNG or WebP as a data URL. */
export function picture(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  return m && m[2].length <= 3_000_000 ? { mime: m[1], b64: m[2] } : undefined;
}

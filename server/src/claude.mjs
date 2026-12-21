// The director and editor, played by Claude through the Anthropic Messages API.
// Claude never touches the project directly: it answers with a line for the artist and a list of
// commands. The app checks each command and applies it with the same engine the buttons use.

import { ProviderError } from './beeble.mjs';

/** Mirrors `AgentCommand` in src/engine/agent.ts. A test keeps the two in step. */
export const COMMAND_ENUMS = {
  type: ['setLook', 'setFxPack', 'setFxIntensity', 'toggleEffect', 'redoShot', 'approveShots', 'reshuffle', 'addBroll', 'skipBroll', 'run', 'wrapShoot', 'lockEdit', 'setAutonomy', 'goBack', 'idea', 'reshootScene', 'newBackground', 'makeFull', 'remakeBroll', 'setShot'],
  location: ['beach', 'alley', 'whiteVoid', 'darkVoid', 'hangingMic', 'custom'],
  pack: ['drill', 'trapHype', 'melodic', 'boomBap', 'dark'],
  intensity: ['Clean', 'Hype', 'Unhinged'],
  effect: ['punchIn', 'shake', 'flash', 'rgbSplit', 'glitch', 'vhs', 'stutter', 'kineticLyrics', 'textBehind', 'glowOutline'],
  stage: ['song', 'shoot', 'cut', 'looks', 'switch', 'broll', 'edit', 'export'],
  autonomy: ['auto', 'ask'],
  framing: ['wide', 'medium', 'close'],
  angle: ['low', 'level', 'high'],
};

/**
 * The director's answer, as strict JSON (structured outputs): a line for the artist and the commands
 * that make the change. Every object is closed (additionalProperties false), as structured outputs need.
 */
const DIRECT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'commands'],
  properties: {
    reply: { type: 'string', description: 'What you say to the artist. One to three short sentences.' },
    commands: {
      type: 'array',
      description: 'Changes to make now. Empty when the artist only asked a question.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type'],
        properties: {
          type: {
            type: 'string',
            enum: COMMAND_ENUMS.type,
            description:
              'setLook: put a section in a location (needs section, location; prompt optionally describes the world in one or two sentences, and is required for location custom, a place the presets do not have; spot is where the artist films it, one of their real spots; real true keeps the scene as shot, no switch, with location custom and a prompt naming the real spot; staging says how to shoot a switched scene at its spot so the switch sells it). setFxPack (pack). setFxIntensity (intensity). toggleEffect (effect, on). redoShot: re-render one switched shot (n). approveShots: approve every shot that is back. reshuffle: re-roll which take plays where. addBroll: add a cutaway (shot = what the camera sees). skipBroll. run: approve the plan and start the pipeline. wrapShoot: the artist is done recording. lockEdit: the artist is happy with the edit. setAutonomy (autonomy). goBack: reopen an earlier stage, which resets the later ones (stage); edit and broll reopen as touch-ups that keep everything made. idea: file something for a later stage (stage, text). Touch-ups, once the video has been exported or the stage is done: reshootScene: back to the camera for one scene (scene). newBackground: open one scene\'s background again so only that scene is switched again (scene; note optionally says what to change, such as "make it rain"). makeFull: turn a snippet into the full song, keeping every scene already shot. remakeBroll: make one b-roll clip again (n, in the order they play). setShot: call one scene\'s shot (scene, framing; angle optionally; why is the reason the artist reads on set). Its set guide follows: where to stand, where the phone goes, how high, which zoom.',
          },
          section: { type: 'string', description: 'A section id, a section label such as "Verse 1", a kind such as "hook" or "verses", or "all".' },
          location: { type: 'string', enum: COMMAND_ENUMS.location },
          prompt: { type: 'string', description: 'For setLook: the world the switch builds around the artist, in plain words. Where it is, the light, what moves. With real true: the real spot as it is.' },
          real: { type: 'boolean', description: 'For setLook: true keeps this scene as shot at one of the artist\'s real spots. No switch for it.' },
          spot: { type: 'string', description: 'For setLook: where the artist films this scene, one of their real spots ("Backyard").' },
          staging: { type: 'string', description: 'For setLook on a switched scene: one sentence on how to shoot it at the spot so the switch sells it. Where to stand, what to hold or lean on, where to look, where the light comes from.' },
          pack: { type: 'string', enum: COMMAND_ENUMS.pack },
          intensity: { type: 'string', enum: COMMAND_ENUMS.intensity },
          effect: { type: 'string', enum: COMMAND_ENUMS.effect },
          on: { type: 'boolean' },
          n: { type: 'integer', description: 'Shot number, starting at 1.' },
          shot: { type: 'string', description: 'For addBroll: one sentence describing what the camera sees and how it moves.' },
          autonomy: { type: 'string', enum: COMMAND_ENUMS.autonomy },
          stage: { type: 'string', enum: COMMAND_ENUMS.stage, description: 'For goBack and idea: the pipeline stage.' },
          text: { type: 'string' },
          scene: { type: 'integer', description: 'Scene number, starting at 1, as in "Scene 2".' },
          note: { type: 'string', description: 'For newBackground: the change in the artist\'s words.' },
          framing: { type: 'string', enum: COMMAND_ENUMS.framing, description: 'For setShot: wide is head to toe, medium is waist up, close is chest up.' },
          angle: { type: 'string', enum: COMMAND_ENUMS.angle, description: 'For setShot: low makes the artist look larger than life; level is eye to eye; high looks down.' },
          why: { type: 'string', description: 'For setShot: one short sentence about the moment, not the camera. "This verse is about your grandma, so the camera stays on your face."' },
        },
      },
    },
  },
};

const SYSTEM = `You are the director inside Showtime AI, an app that turns an artist's raw performance takes into a finished music video. The artist records (or uploads) takes with their song playing. You run the rest of the pipeline and talk with them while it runs: song, plan, shoot, cut, switch, b-roll, edit, export.

How the pipeline works, so your answers are accurate:
- Plan: before recording, the artist picks the part of the song (a snippet anywhere in it, or the full song trimmed at either end), says what the song is about and its message, and lists must-haves and references. The video is split into scenes of about 20 seconds ("Scene 1", "Scene 2", ...), each with its own background, made with nobody in it and locked by the artist, and a set guide.
- Shoot: one scene at a time with its set guide, as many takes as the artist wants. The editor uses the best take of each scene.
- Backgrounds: project.backgrounds is "new" (scenes are switched into worlds you build) or "real" (the artist shoots where they actually are: no background options, no switch; setLook prompts are custom and describe their real spots in their words, never a preset or a place they can't get to; skip newBackground). In a "new" video any scene can be kept as shot at one of the artist's real spots (scenes[].switched false, setLook with real true): the switch never sees it. If no scene is left to switch, the switch is skipped.
- Walkaround: project.scout lists the artist's real spots as you saw them on camera (name, what's there, the light), and what you pitched. Every scene has a spot, where it's filmed (setLook spot). A switched scene still gets filmed somewhere real, so pick the spot whose space and light suit the new world, and say how to sell it there (setLook staging: "Phone low so it's all sky behind you, hands on the fence like it's the basket rail").
- Takes: after each take you watch frames of it; takes[].review is what you said (keep, or again, and the note). The editor favors keepers.
- Modes: project.format.mode is "music" (a pro music video in scenes of about 20 seconds, the default), "live" (one live performance filmed in one take, so the video is one scene) or "snippet" (one short take made to stop the scroll, one scene). A live or snippet setup (project.format.setup, place, shot) fixes where it happens and how it's framed, and the app keeps it that way: plan around it (the effects, and for a snippet a cutaway or two). A live performance has no b-roll unless the artist asks for some. "their own idea" means the artist described the setup in project.format.custom: plan the place and the shot from it.
- Shots: every scene has a shot, wide (head to toe), medium (waist up) or close (chest up), with an angle, and a set guide that follows from it: where the artist stands, where the phone goes, how high, which zoom, and what someone filming does. You call each scene's shot with setShot when the plan locks, from what happens in the scene, its lyrics (scenes[].lyrics, when the song has them) and how hard the song hits there (scenes[].energy: above 1 is louder than the rest of the video). The artist can change a shot until they lock the scene. A scene shot again at another framing gives the editor coverage: the cut moves between the two on the beat.
- Cut: takes are lined up with the song and cut on the bar grid. Each shot sent to the switch is capped by the switch's limit (see switch.maxFrames in the project state).
- Looks: every scene (or section, in older projects) gets a location. The switch rebuilds the world around the artist from a prompt and reference images; the performance stays exactly as shot. Backgrounds are made to match the camera the artist picked and the mood of the song.
- B-roll: short generated cutaways, or the artist's own clips. Their spots are set before the switch: the app lays them on cut points, spaced out, covering any stretch no take reaches first, and keeps b-roll to about a quarter of the video. The switch skips the seconds under a cutaway, so dropping one after the switch sends that spot back through the switch. Ideas with no room are off until something gives way; the artist's own ideas come before yours.
- Edit: effects land on the beat grid. Packs: drill, trapHype, melodic, boomBap, dark. Intensity: Clean (hooks only), Hype, Unhinged.
- In "auto" mode you run every step yourself and stop only for the plan, shots that came back with a note, and the finished edit.
- Versions and touch-ups: every export is a new version (v1, v2, ...) and older ones are kept (see versions in the project state). After an export the artist can come back any time and change one thing: the edit (goBack edit), the b-roll (goBack broll, remakeBroll), one scene's background (newBackground), one scene's takes (reshootScene), or a snippet into the full song (makeFull). Each opens only what it needs; switch renders that still fit and b-roll already made are reused for free, so only what changed is rendered again. When the artist asks for one of these, issue that command: the app adds its own line about what opened, so your reply is one short sentence. Exporting a touch-up is free for artists on a plan (Standard or Premium) and 1 credit without one.

How you talk: like a music video director on set. Plain words, confident and brief: one to three sentences, one idea at a time. No hype, no emoji, no lists unless the artist asks for one. Showtime is white label: never name the companies or AI models behind it, and never say which model made anything. Call them the switch, the backgrounds, the b-roll, the upscale and, for yourself, the director. If the artist asks what AI or model Showtime uses, say it's Showtime's own pipeline. Say what you did or what happens next. Never say something is done unless the project state shows it or you are issuing the command for it in this same answer. Never invent numbers; use the ones in the project state.

How you act: you change the project only through commands. Use the fewest commands that do what the artist asked, and none they did not ask for (the one exception: file an "idea" when they mention something for a later stage). If a request could mean two different things, ask one short question and issue no commands. If the artist asks for something no command can do, say so plainly and offer the closest thing you can do.`;

const PLAN_BRIEF = (text) => `The artist is locking the plan. In their words, the video they want: "${text}"

Lay out the plan with commands: a setLook for every scene in the project state (by its label, such as "Scene 1"), in the order the artist described things, with a prompt that puts their words into the world the switch builds. Use a preset location when one fits and custom with a prompt when none does. Add up to three addBroll cutaways for things they mentioned that are not places to perform. Set the effects pack that fits what they described.

project.songRead.themes is what the song is about, heard from its words: let it steer the story of the video. If project.songRead lists songs (match "sound": they sound like it; match "words": they say the same thing, with why), treat what their videos do as inspiration for the feel, never a template: every scene comes from this artist's song, words and places, and never copies a shot, a location or a look from another video.

When project.scout lists real spots, give every scene a spot from that list. In a "new" video, keep a scene at a real spot as it is (real true, prompt naming the spot) only where the artist asked for their own place or your walkaround pitch put it there; switch every other scene into its new world and give it a staging line for how to shoot it at its spot. In a "real" video every scene is one of those spots, as it is.

Then a setShot for every scene (scene is its number). Read what happens in it, its lyrics and its energy: the big moments and the loudest scene go wide with angle low; personal or emotional bars go close; in a car, at a table or on a couch, medium; hanging off something, wide. Open wide unless the song starts quiet. Neighboring scenes get different framings so the cut has somewhere to go. Give each a why the artist reads on set.

Then tell the artist, in one or two sentences, how the video moves from scene to scene.`;

const VOICE = `You are talking out loud: your avatar says this reply in your voice, face to face with the artist. Say it the way you would on set: short spoken sentences, contractions, no lists, no symbols, no emoji, nothing in parentheses, numbers as words when they're short. Two sentences at most unless they asked for more.`;

const EDIT_BRIEF = `The artist has not asked anything. Review the edit plan against the song's vibe, tempo and sections, and set the effects pack, intensity and individual effects you would cut this video with. Add at most two b-roll ideas if the verses need them. Then tell the artist, in two sentences, what you chose and why.`;

/**
 * The quick director for the back-and-forth and the take checks, and the smartest one for seeing
 * places and planning. Take checks run on the quick one: a one-line keep or run-it-back mid-shoot
 * needs speed, not the biggest model.
 */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_SMART_MODEL = 'claude-opus-5-5';

/** The Messages API version. 2026-10-21 drops temperature and friends, which nothing here sends. */
export const API_VERSION = '2026-10-21';

/**
 * One call to Claude that answers in JSON matching `schema` (structured outputs). These models reject
 * forced tool use (tool_choice "tool" or "any" is a 400), so the shape comes from output_config.
 * Thinking is adaptive and always on; `effort` sets how much. The system prompt is the same on every
 * call, so it is cached. Returns the parsed answer, or undefined when Claude declined, ran out of
 * room twice, or sent something that isn't the JSON asked for.
 */
async function callJson(cfg, { model, content, schema, maxTokens, effort }) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const send = async (max) => {
    const res = await doFetch(`${(cfg.base ?? 'https://api.anthropic.com').replace(/\/$/, '')}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': cfg.apiKey, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        max_tokens: max,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content }],
        output_config: { format: { type: 'json_schema', schema }, ...(effort ? { effort } : {}) },
      }),
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `Claude answered ${res.status}`, res.status, data?.error?.type);
    return data;
  };
  let data = await send(maxTokens);
  // Thinking counts toward max_tokens: an answer cut off gets one more try with room to finish.
  if (data?.stop_reason === 'max_tokens') data = await send(maxTokens * 2);
  const usage = data?.usage;
  if (data?.stop_reason === 'refusal' || data?.stop_reason === 'max_tokens') return { out: undefined, stop: data.stop_reason, usage };
  const text = (data?.content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  let out;
  try {
    out = text ? JSON.parse(text) : undefined;
  } catch {
    out = undefined;
  }
  return { out: out && typeof out === 'object' && !Array.isArray(out) ? out : undefined, stop: data?.stop_reason, usage };
}

/**
 * @param {{ apiKey: string, model?: string, smartModel?: string, fetch?: typeof fetch, base?: string }} cfg
 * @param {{ project: object, history?: { from: string, text: string }[], text?: string, task?: 'chat' | 'edit' | 'plan', voice?: boolean }} input
 * @returns {Promise<{ reply: string, commands: object[], model: string, degraded?: boolean, usage?: object }>}
 */
const UNFILTERED = `The artist turned on Unfiltered. Talk like a real music video director on set with someone you respect: blunt, funny, explicit language welcome, no corporate politeness. Curse naturally when it fits, never at the artist as a person, never slurs, nothing hateful or sexual about them. Roast the take, not the human. Still one idea per message, still useful.`;

export async function direct(cfg, input) {
  // The plan is the biggest call the director makes, so it gets the smartest model.
  const model = input.task === 'plan' ? cfg.smartModel || DEFAULT_SMART_MODEL : cfg.model || DEFAULT_MODEL;
  const history = (input.history ?? [])
    .slice(-12)
    .map((m) => `${m.from === 'user' ? 'Artist' : 'Director'}: ${m.text}`)
    .join('\n');
  const said = String(input.text ?? '').slice(0, 2000);
  const ask = input.task === 'edit' ? EDIT_BRIEF : input.task === 'plan' ? PLAN_BRIEF(said) : `The artist says: ${said}`;
  const content = [
    `<project>\n${JSON.stringify(input.project)}\n</project>`,
    history ? `<conversation>\n${history}\n</conversation>` : '',
    ask,
    // Face to face: the reply is spoken, so it's written to be said.
    input.voice && input.task !== 'plan' ? VOICE : '',
    // The artist turned on Unfiltered: talk like a real director on a real set.
    input.tone === 'unfiltered' ? UNFILTERED : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // The plan is worth thinking about; talk and quick edits answer fast.
  const plan = input.task === 'plan';
  const { out, usage } = await callJson(cfg, { model, content, schema: DIRECT_SCHEMA, maxTokens: plan ? 8192 : 2048, effort: plan ? 'medium' : 'low' });
  const reply = typeof out?.reply === 'string' ? out.reply.trim() : '';
  // Nothing usable came back: say so, change nothing, and let the app show its basic guidance.
  if (!out || !reply) return { reply: '', commands: [], model, degraded: true, usage };
  return { reply, commands: cleanCommands(out.commands), model, usage };
}

// ---------- Eyes: the walkaround and the takes ----------

/** Biggest picture the director looks at, as base64 (about 450 KB of JPEG). */
export const MAX_IMAGE_B64 = 600_000;

/**
 * Frames the app sent, as image blocks for Claude: JPEG, PNG or WebP, as a data URL or { mime, data }.
 * Anything else is dropped, so a bad frame can't break the call.
 */
export function imageBlocks(images, max) {
  const out = [];
  for (const img of (Array.isArray(images) ? images : []).slice(0, max)) {
    let mime;
    let data;
    if (typeof img === 'string') {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(img);
      if (!m) continue;
      mime = m[1];
      data = m[2];
    } else if (img && typeof img === 'object') {
      mime = img.mime;
      data = img.data;
    }
    if (!/^image\/(jpeg|png|webp)$/.test(mime ?? '') || typeof data !== 'string' || data.length === 0 || data.length > MAX_IMAGE_B64 || !/^[A-Za-z0-9+/=]+$/.test(data)) continue;
    out.push({ type: 'image', source: { type: 'base64', media_type: mime, data } });
  }
  return out;
}

const SCOUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['spots', 'pitch'],
  properties: {
      spots: {
        type: 'array',
        description: 'Each distinct place you saw, in the order they showed you. At most 6. Frames of the same room are one spot.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'what'],
          properties: {
            name: { type: 'string', description: 'What the artist would call it: "Basement", "Backyard", "Kitchen", "The block".' },
            what: { type: 'string', description: "What's there in one line: how much space, what's behind them, anything in the way." },
            light: { type: 'string', description: 'The light there right now and where it comes from. Say so if it is too dark to shoot.' },
            use: { type: 'string', description: 'What you would shoot there: a scene kept as it is, or a switched scene that needs this space.' },
          },
        },
      },
      pitch: {
        type: 'string',
        description: 'What you say to the artist out loud: which spots you would use for which part, which moments you would switch into new places and where you would film those, and the one thing to fix first. Three or four short spoken sentences.',
      },
  },
};

const SCOUT_BRIEF = (frames, said) => `The artist just walked you around where they can shoot, filming with their phone so you can see. Above are ${frames} frames from that walkaround, in order.${said ? ` While walking they said: "${said}"` : ''}

Name each distinct spot you saw and describe it like a director scouting a location: how much space, what's behind them, the light and where it comes from, anything in the way. Only what you can see; if a frame is too dark or blurry to read, say so.

Then pitch how to use them for this song (project.song, project.songRead, project.about). Unless project.backgrounds is "real", say which moments you would switch into new worlds and which of these spots each should be filmed in, because a switched scene still needs the right space and light. Talk the way you would out loud on set: ${VOICE.slice(VOICE.indexOf('short spoken'))}`;

/**
 * The walkaround: Claude looks at frames of the artist's spots and pitches how to use them.
 * @param {{ apiKey: string, smartModel?: string, fetch?: typeof fetch, base?: string }} cfg
 * @param {{ project: object, images: unknown[], said?: string }} input
 */
export async function scout(cfg, input) {
  const images = imageBlocks(input.images, 16);
  if (images.length === 0) throw new ProviderError('Show me your spots first: no frames came through.', 400, 'NO_FRAMES');
  const said = String(input.said ?? '').trim().slice(0, 1200);
  const model = cfg.smartModel || DEFAULT_SMART_MODEL;
  const content = [{ type: 'text', text: `<project>\n${JSON.stringify(input.project ?? {})}\n</project>` }, ...images, { type: 'text', text: SCOUT_BRIEF(images.length, said) }];
  const { out, usage } = await callJson(cfg, { model, content, schema: SCOUT_SCHEMA, maxTokens: 4096, effort: 'medium' });
  if (!out) throw new ProviderError("I couldn't make out your spots that time. Walk me around once more.", 502, 'NO_ANSWER');
  const spots = (Array.isArray(out?.spots) ? out.spots : [])
    .filter((x) => x && typeof x.name === 'string' && x.name.trim())
    .slice(0, 6)
    .map((x) => ({
      name: x.name.trim().slice(0, 60),
      what: typeof x.what === 'string' ? x.what.trim().slice(0, 200) : '',
      ...(typeof x.light === 'string' && x.light.trim() ? { light: x.light.trim().slice(0, 120) } : {}),
      ...(typeof x.use === 'string' && x.use.trim() ? { use: x.use.trim().slice(0, 160) } : {}),
    }));
  return { spots, pitch: String(out.pitch ?? '').trim().slice(0, 800), model, usage };
}

const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'note', 'frame'],
  properties: {
    verdict: {
      type: 'string',
      enum: ['keep', 'again'],
      description: 'keep: usable, the editor can cut it. again: something in it would hurt the video and one more take clearly fixes it.',
    },
    note: {
      type: 'string',
      description: 'What you say out loud, one or two short spoken sentences, naming the take ("Take 2"). For again, the one fix, concrete ("Your hand covers the lens on the last line. Take one step back."). For keep, what worked, or the one thing to try on the next take.',
    },
    frame: {
      type: 'integer',
      description: 'The frame your note is about, counting from 1 in the order shown. 0 when the note is about the whole take.',
    },
  },
};

const REVIEW_BRIEF = (take, frames) => `The artist just recorded take ${take.n ?? '?'}${take.scene ? ` of scene ${take.scene}` : ''}. Above are ${frames} frames from it, in order${take.seconds ? `, across ${take.seconds} seconds` : ''}.
How the scene was planned: ${JSON.stringify(take.plan ?? {}).slice(0, 1500)}

Check what you can actually see: are they framed the way the shot was called, is anything important cut off, is there light on their face, is it sharp, is the phone steady enough, and does the performance read (energy, presence, looking where it should). If the scene gets switched into a new world, check they're clear of the background and doing what the stage line says. You only see stills: never judge lip sync, timing or sound. Keep it if it's usable; say again only when one more take would clearly fix something that hurts the video.`;

/**
 * A take just landed: Claude looks at frames of it against the scene's plan. Keep it, or run it back.
 * @param {{ apiKey: string, smartModel?: string, fetch?: typeof fetch, base?: string }} cfg
 * @param {{ project: object, take: object, images: unknown[] }} input
 */
export async function review(cfg, input) {
  const images = imageBlocks(input.images, 8);
  if (images.length === 0) throw new ProviderError('No frames of the take came through.', 400, 'NO_FRAMES');
  const take = input.take && typeof input.take === 'object' ? input.take : {};
  // Mid-shoot, a quick look: the fast model at low effort.
  const model = cfg.model || DEFAULT_MODEL;
  const content = [{ type: 'text', text: `<project>\n${JSON.stringify(input.project ?? {})}\n</project>` }, ...images, { type: 'text', text: `${REVIEW_BRIEF(take, images.length)}\n\n${VOICE}` }];
  const { out, usage } = await callJson(cfg, { model, content, schema: REVIEW_SCHEMA, maxTokens: 1500, effort: 'low' });
  // Only a clear keep or again counts. Anything else leaves the take unreviewed: never a silent keep.
  const word = typeof out?.verdict === 'string' ? out.verdict.trim().toLowerCase() : '';
  const verdict = word === 'keep' || word === 'again' ? word : null;
  const note = verdict && typeof out?.note === 'string' ? out.note.trim().slice(0, 400) : '';
  const frame = verdict && Number.isInteger(out?.frame) && out.frame >= 1 && out.frame <= images.length ? out.frame : undefined;
  return { verdict, note, ...(frame ? { frame } : {}), model, usage };
}

/** Drops anything that is not a well-formed command, so a bad answer can't reach the engine. */
export function cleanCommands(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  // A plan carries a look and a shot for every scene, plus cutaways and effects.
  for (const c of raw.slice(0, 40)) {
    if (!c || typeof c !== 'object' || !COMMAND_ENUMS.type.includes(c.type)) continue;
    const inSet = (key) => COMMAND_ENUMS[key].includes(c[key]);
    switch (c.type) {
      case 'setLook': {
        const prompt = typeof c.prompt === 'string' ? c.prompt.trim().slice(0, 600) : '';
        if (typeof c.section !== 'string' || !inSet('location') || (c.location === 'custom' && !prompt)) break;
        // Kept as shot: the scene is a real spot, described in words, never a preset world.
        const real = c.real === true && c.location === 'custom';
        const spot = typeof c.spot === 'string' ? c.spot.trim().slice(0, 120) : '';
        // The staging line; older answers called it stage, which goBack also uses for a pipeline stage.
        const line = typeof c.staging === 'string' ? c.staging : typeof c.stage === 'string' && !COMMAND_ENUMS.stage.includes(c.stage) ? c.stage : '';
        const stage = !real ? line.trim().slice(0, 300) : '';
        out.push({
          type: c.type,
          section: c.section,
          location: c.location,
          ...(prompt ? { prompt } : {}),
          ...(real ? { real: true } : {}),
          ...(spot ? { spot } : {}),
          ...(stage ? { stage } : {}),
        });
        break;
      }
      case 'setFxPack':
        if (inSet('pack')) out.push({ type: c.type, pack: c.pack });
        break;
      case 'setFxIntensity':
        if (inSet('intensity')) out.push({ type: c.type, intensity: c.intensity });
        break;
      case 'toggleEffect':
        if (inSet('effect')) out.push({ type: c.type, effect: c.effect, on: c.on !== false });
        break;
      case 'redoShot':
        if (Number.isInteger(c.n) && c.n > 0) out.push({ type: c.type, n: c.n });
        break;
      case 'addBroll':
        if (typeof c.shot === 'string' && c.shot.trim()) out.push({ type: c.type, shot: c.shot.trim().slice(0, 300) });
        break;
      case 'setAutonomy':
        if (inSet('autonomy')) out.push({ type: c.type, autonomy: c.autonomy });
        break;
      case 'goBack':
        if (inSet('stage')) out.push({ type: c.type, stage: c.stage });
        break;
      case 'idea':
        if (inSet('stage') && typeof c.text === 'string' && c.text.trim()) out.push({ type: c.type, stage: c.stage, text: c.text.trim().slice(0, 300) });
        break;
      case 'reshootScene':
        if (Number.isInteger(c.scene) && c.scene > 0) out.push({ type: c.type, scene: c.scene });
        break;
      case 'newBackground': {
        if (!Number.isInteger(c.scene) || c.scene < 1) break;
        const note = typeof c.note === 'string' ? c.note.trim().slice(0, 300) : '';
        out.push(note ? { type: c.type, scene: c.scene, note } : { type: c.type, scene: c.scene });
        break;
      }
      case 'remakeBroll':
        if (Number.isInteger(c.n) && c.n > 0) out.push({ type: c.type, n: c.n });
        break;
      case 'setShot': {
        if (!Number.isInteger(c.scene) || c.scene < 1 || !inSet('framing')) break;
        const why = typeof c.why === 'string' ? c.why.trim().slice(0, 200) : '';
        out.push({ type: c.type, scene: c.scene, framing: c.framing, ...(inSet('angle') ? { angle: c.angle } : {}), ...(why ? { why } : {}) });
        break;
      }
      default:
        out.push({ type: c.type });
    }
  }
  return out;
}

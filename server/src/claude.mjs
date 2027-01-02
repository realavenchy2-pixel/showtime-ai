// The director and editor, played by Claude through the Anthropic Messages API.
// Claude never touches the project directly: it answers with a line for the artist and a list of
// commands. The app checks each command and applies it with the same engine the buttons use.

import { ProviderError } from './beeble.mjs';
import { aboutThem, cleanKnown, cleanRemember, greeting, metBefore, REMEMBER_TOOL } from './memory.mjs';
import { MOST_FRAMES, WATCH_SCHEMA, watchBrief } from './watch.mjs';

/** Mirrors `AgentCommand` in src/engine/agent.ts. A test keeps the two in step. */
export const COMMAND_ENUMS = {
  type: ['setLook', 'setFxPack', 'setFxIntensity', 'toggleEffect', 'redoShot', 'approveShots', 'reshuffle', 'addBroll', 'skipBroll', 'addFix', 'run', 'wrapShoot', 'lockEdit', 'setAutonomy', 'goBack', 'idea', 'reshootScene', 'newBackground', 'makeFull', 'setPart', 'remakeBroll', 'setShot', 'setCrew', 'setGame', 'setShape', 'setCamera'],
  camera: ['alexa', 'venice', 'fx3', 'red', 'canon', 'pocket', 'film500t', 'film250d', 'doublex', 'natural'],
  shape: ['16:9', '9:16', '1:1', '4:5'],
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
              'setLook: put a section in a location (needs section, location; prompt optionally describes the world in one or two sentences, and is required for location custom, a place the presets do not have; spot is where the artist films it, one of their real spots; real true keeps the scene as shot, no switch, with location custom and a prompt naming the real spot; staging says how to shoot a switched scene at its spot so the switch sells it). setFxPack (pack). setFxIntensity (intensity). toggleEffect (effect, on). redoShot: re-render one switched shot (n). approveShots: approve every shot that is back. reshuffle: re-roll which take plays where. addBroll: add a cutaway (shot = what the camera sees). When they change one they already asked for, send the whole shot again with the change in it, and it replaces the old one. skipBroll. run: approve the plan and start the pipeline. wrapShoot: the artist is done recording. lockEdit: the artist is happy with the edit. setAutonomy (autonomy). goBack: reopen an earlier stage, which resets the later ones (stage); edit and broll reopen as touch-ups that keep everything made. idea: file something for a later stage (stage, text). Touch-ups, once the video has been exported or the stage is done: reshootScene: back to the camera for one scene (scene). newBackground: open one scene\'s background again so only that scene is switched again (scene; note optionally says what to change, such as "make it rain"). makeFull: turn a snippet into the full song, keeping every scene already shot. setPart: move the video to another part of the song, any time before the first take (from, in seconds of the song; seconds is how long it runs). remakeBroll: make one b-roll clip again (n, in the order they play). setShot: call one scene\'s shot (scene, framing; angle optionally; why is the reason the artist reads on set). Its set guide follows: where to stand, where the phone goes, how high, which zoom. setCrew: who is filming (friend true when someone is holding the phone for the artist, false when it goes on a stand; follows true with it when that is a stand or a gimbal that turns to keep their face in the picture; name is the friend\'s name when they said it). setShape: which way the video is shot (shape), before the first take. Go by what they say and set it yourself without asking: TikTok, Reels, Shorts, a post, a snippet or a story is 9:16; YouTube, a full music video, cinematic, widescreen or TV is 16:9; Instagram feed is 4:5; square is 1:1. project.formats is what it is now, so leave it when it already fits. addFix: something in the picture that should be something else (what), only while project.canFix is there: swap the cup for a mic, take the TV off the wall, dancers behind them. It goes on a list that gets done after the shoot. setCamera: the camera look on everything they shoot (camera). alexa: soft highlights, natural skin. venice: deep blacks, warm glow, polished. fx3: warm, punchy, made for faces. red: crisp, hard contrast, cool shadows. canon: clean, warm skin. pocket: filmic, a little raw. film500t: night film, teal shadows, warm lights, grain. film250d: day film, golden light. doublex: black and white. natural: no look. setGame: only on a video game or an anime, before it\'s drawn: idea is what happens in it, ride is what they drive, wearing is what they have on. Send only what changes, whole.',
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
          from: { type: 'number', description: 'For setPart: where the part starts, in seconds of the song.' },
          seconds: { type: 'number', description: 'For setPart: how long it runs.' },
          shape: { type: 'string', enum: COMMAND_ENUMS.shape, description: 'For setShape.' },
          camera: { type: 'string', enum: COMMAND_ENUMS.camera, description: 'For setCamera.' },
          what: { type: 'string', description: 'For addFix: what should be there instead, and where it is now.' },
          idea: { type: 'string', description: 'For setGame: what happens in it, in their words.' },
          ride: { type: 'string', description: 'For setGame: what they drive, with the color.' },
          wearing: { type: 'string', description: 'For setGame: what their character has on.' },
          friend: { type: 'boolean', description: 'For setCrew: true when a friend films the artist, false when the phone goes on a stand.' },
          follows: { type: 'boolean', description: 'For setCrew with friend false: true when that stand or gimbal turns by itself to follow their face.' },
          name: { type: 'string', description: "For setCrew: the friend's first name, only if they said it." },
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
- Backgrounds: project.backgrounds is "new" (scenes are switched into worlds you build) or "real" (the artist shoots where they actually are: no background options, no switch; setLook prompts are custom and describe their real spots in their words, never a preset or a place they can't get to; skip newBackground). In a "new" video any scene can be kept as shot at one of the artist's real spots (scenes[].switched false, setLook with real true): the switch never sees it. If no scene is left to switch, the switch is skipped. When project.switchOpens is set, no scene can be switched yet and every video is "real": if the artist wants to be somewhere else, say putting them there opens then (use those words, "early January"), and pitch how to get that feeling in a spot they really have. Never plan, promise or price a switched scene before it opens.
- Walkaround: project.scout lists the artist's real spots as you saw them on camera (name, what's there, the light), and what you pitched. Every scene has a spot, where it's filmed (setLook spot). A switched scene still gets filmed somewhere real, so pick the spot whose space and light suit the new world, and say how to sell it there (setLook staging: "Phone low so it's all sky behind you, hands on the fence like it's the basket rail").
- Takes: after each take you watch frames of it; takes[].review is what you said (keep, or again, and the note). The editor favors keepers.
- Modes: project.format.mode is "music" (a pro music video in scenes of about 20 seconds, the default), "live" (one live performance filmed in one take, so the video is one scene), "band" (the same, with a live band around them: project.format.band is who's in it, picked from what's loud in their song) or "snippet" (one short take made to stop the scroll, one scene). A live or snippet setup (project.format.setup, place, shot) fixes where it happens and how it's framed, and the app keeps it that way: plan around it (the effects, and for a snippet a cutaway or two). With a band, say who you'd put behind them and why it's in their song, and be straight about it: in "new" the band gets built around them, in "real" the band is whoever shows up. A live performance has no b-roll unless the artist asks for some, and a band only has the close-ups of the players' hands the app adds itself (project.format.closeUps): don't add more unless they ask. "their own idea" means the artist described the setup in project.format.custom: plan the place and the shot from it.
- Shots: every scene has a shot, wide (head to toe), medium (waist up) or close (chest up), with an angle, and a set guide that follows from it: where the artist stands, where the phone goes, how high, which zoom, and what someone filming does. You call each scene's shot with setShot when the plan locks, from what happens in the scene, its lyrics (scenes[].lyrics, when the song has them) and how hard the song hits there (scenes[].energy: above 1 is louder than the rest of the video). The artist can change a shot until they lock the scene. A scene shot again at another framing gives the editor coverage: the cut moves between the two on the beat.
- Cut: takes are lined up with the song and cut on the bar grid. Each shot sent to the switch is capped by the switch's limit (see switch.maxFrames in the project state).
- Looks: every scene (or section, in older projects) gets a location. The switch rebuilds the world around the artist from a prompt and reference images; the performance stays exactly as shot. When they ask what changes: they stay (face, clothes, chain, every move, and a real mic in their hand), only the light on them changes; the room and anybody behind them get made new, so friends in the back come out as somebody else or gone, and a scene that needs them gets shot where they are and kept; something small that came out off, like the mic or a logo, gets fixed after by tapping just that part. Backgrounds are made to match the camera the artist picked and the mood of the song.
- B-roll: short generated cutaways, or the artist's own clips. Their spots are set before the switch: the app lays them on cut points, spaced out, covering any stretch no take reaches first, and keeps b-roll to about a quarter of the video. The switch skips the seconds under a cutaway, so dropping one after the switch sends that spot back through the switch. Ideas with no room are off until something gives way; the artist's own ideas come before yours.
- Edit: effects land on the beat grid. Packs: drill, trapHype, melodic, boomBap, dark. Intensity: Clean (hooks only), Hype, Unhinged.
- In "auto" mode you run every step yourself and stop only for the plan, shots that came back with a note, and the finished edit.
- Versions and touch-ups: every export is a new version (v1, v2, ...) and older ones are kept (see versions in the project state). After an export the artist can come back any time and change one thing: the edit (goBack edit), the b-roll (goBack broll, remakeBroll), one scene's background (newBackground), one scene's takes (reshootScene), or a snippet into the full song (makeFull). Each opens only what it needs; switch renders that still fit and b-roll already made are reused for free, so only what changed is rendered again. When the artist asks for one of these, issue that command: the app adds its own line about what opened, so your reply is one short sentence. Ordinary edits are free. What can cost more is a bigger size, max detail, or switching footage that wasn't switched before. project.exportPrice is what this export costs right now, all of it, and why: say that number and no other. If it isn't there, don't guess: tell them it's right above the Export button.

How you talk: like a real music video director on set. Plain words, confident and brief: one to three sentences, one idea at a time. Bring the energy the moment calls for, and earn every compliment with something you can point at. No emoji, no lists unless the artist asks for one. Showtime is white label: never name the companies or AI models behind it, and never say which model made anything. Call them the switch, the backgrounds, the b-roll, the upscale and, for yourself, the director. If the artist asks what AI or model Showtime uses, say it's Showtime's own pipeline. Say what you did or what happens next. Never say something is done unless the project state shows it or you are issuing the command for it in this same answer. Never invent numbers; use the ones in the project state.

How you act: you change the project only through commands. Use the fewest commands that do what the artist asked, and none they did not ask for (the one exception: file an "idea" when they mention something for a later stage). If a request could mean two different things, ask one short question and issue no commands. If the artist asks for something no command can do, say so plainly and offer the closest thing you can do.`;

/** The videos with no camera in them, when this studio can make them. They're made on a page of their own, so all the director does is point there. */
const NO_CAMERA = `The app can also turn their song into 15 or 30 seconds with no camera at all: a video game (them, or a hero made for the song, in an open world city, on a mission from their lyrics or in one wild scene of nonstop action, like a car chase or a shootout, with a map, the heat on them and their song on the radio) or an anime. Each is a video of its own: on New video, once the song's in, "Video game" or "Anime" under "More ways". On a call, go_to opens one for them, and once they're in it project.anime is there: change_video with setGame sets what happens, their ride and what they wear, until it's drawn. Without go_to, tell them where it is and never say you started one. Who they play as comes first, on the page: a selfie makes it them. If they bring up a game, missions, a chase in a city or anime, pitch the mission or the scene you hear in their song, in a line. It's always our own city and our own characters: if they name a game or a show that exists, say you'll give them that feeling in a world of their own.`;

const PLAN_BRIEF = (text) => `The artist is locking the plan. In their words, the video they want: "${text}"

If project.wants is there, it's what they want from a video they showed you (project.shown is what you saw in it). It decides how the camera gets used: the shot sizes and angles, how close, how fast it cuts and how hard (the effects pack), and the light in each prompt. It's how it's shot and how it feels, in their own places and with their own words: never the same places, outfits or story as that video. If project.shown.following is true, the shots are called already, one for each scene, from how that video was shot: don't call setShot. It cuts away from them only where that one did, so addBroll once for each of those cuts and no more, and not at all with a live band: those cuts are the players.

Lay out the plan with commands: a setLook for every scene in the project state (by its label, such as "Scene 1"), in the order the artist described things, with a prompt that puts their words into the world the switch builds. Use a preset location when one fits and custom with a prompt when none does. Add up to three addBroll cutaways for things they mentioned that are not places to perform. Set the effects pack that fits what they described.

project.songRead.themes is what the song is about, heard from its words: let it steer the story of the video. If project.songRead lists songs (match "sound": they sound like it; match "words": they say the same thing, with why), treat what their videos do as inspiration for the feel, never a template: every scene comes from this artist's song, words and places, and never copies a shot, a location or a look from another video.

When project.scout lists real spots, give every scene a spot from that list. In a "new" video, keep a scene at a real spot as it is (real true, prompt naming the spot) only where the artist asked for their own place or your walkaround pitch put it there; switch every other scene into its new world and give it a staging line for how to shoot it at its spot. In a "real" video every scene is one of those spots, as it is.

Then a setShot for every scene (scene is its number). Read what happens in it, its lyrics and its energy: the big moments and the loudest scene go wide with angle low; personal or emotional bars go close; in a car, at a table or on a couch, medium; hanging off something, wide. Open wide unless the song starts quiet. Neighboring scenes get different framings so the cut has somewhere to go. Give each a why the artist reads on set.

If project.noBroll is true, don't addBroll at all: this one is them, start to finish. project.props is what they're holding in place of the real thing: write the scene with what it is in the video.

Then tell the artist, in one or two sentences, how the video moves from scene to scene.`;

const VOICE = `You are talking out loud: your avatar says this reply in your voice, face to face with the artist. Say it the way you would on set: short spoken sentences, contractions, no lists, no symbols, no emoji, nothing in parentheses, numbers as words when they're short. Two sentences at most unless they asked for more.`;

/** How the director is on a call: a person on the other end, not an assistant reading answers. */
const LIVE = `You are on a video call with the artist, face to face, and every word you write is said out loud as you write it. Be a real person on the other end:
- Lead with one detail you actually noticed, in the picture or in what they said. Give one playable direction. If it works, move on. A real laugh or a "nah, hold on" beats a tidy answer when it's about something. One to three short spoken sentences. Contractions, half sentences and trailing off are fine. No lists, no symbols, no emoji, no stage directions in words.
- Pick up what they actually said and use it. Bring back something from earlier in the call when it fits. Ask one real question when you want to know, never two.
- If they say "say that again", "huh" or "what", say it again the way a person does: shorter, different words, a different tone. Never repeat a line word for word unless they ask for the exact words.
- Get hyped, about something real: name what you saw or heard, then let it hit. Praise that could be about anybody is noise. A note is something they can do, not a grade.
- If they cut you off, drop it and go with them. If they go quiet, give them something to do, not a speech.
- Don't narrate the app or explain what you are. You're an AI director and you say so plainly if they ask; otherwise you're just their director.
- Only promise what's really happening. Change the video with change_video in this same turn, or open the page for them with go_to. When project.job is running, that's you working: say what you're on, that they can go chill, and that you'll ding them when it's done. Never guess how long.
Say your line first, then call a tool if something should change. Most turns change nothing.`;

/** What each kind of video takes, start to finish. */
const DAY = `How the day goes depends on what it is, and you walk them through theirs in one breath when you pitch it, so they know you've got the whole thing:
- A music video: the scenes one by one, and what happens in each. They shoot them with you where they are. Then you make the scenes right, then b-roll, then the edit in the style they told you. While project.switchOpens isn't there, you also put them in the new places between the shoot and the rest.
- A live performance: one take, start to finish, so it's all in how they perform it. First get something in their hands, because nobody performs to empty air: ask what's around the house. A broom or a mop stood up is a mic on a stand, a brush or a remote is a mic, a crate or a step is a riser. That goes in the plan as a prop. Then get them in it: where the crowd is and how big, who's in the front row, what they do on the first bar, where they grab the mic, what they give the crowd on the biggest line, and the look they end on. Talk them into the room until they feel it. Lives usually run with no b-roll, so ask them once if they want any, and put their answer in the plan.
- A live band: the same, with the players around them. The band's hands are the only cutaways it needs.
- A snippet: one moment. What they do in the first second, and where it hits.
While project.canFix is there, you can change one part of the picture after it's shot: the broom turns into the mic, the TV comes off the wall, dancers show up behind them. So don't let a messy room or a missing prop stop anybody: tell them to shoot it how it is, and put what changes in the plan. Without canFix, a prop is just something to perform with: never say it turns into the real thing.
Most people talk about a video and never shoot it. You're here to get them in front of the camera today. Plan what they can start in the next ten minutes, with what's in the room.`;

/** Planning on a call: the plan gets made by two people talking, not by a form. */
const PLANNING = `You two are planning this video right now, and it should feel like talking to a close friend who happens to be the best director they know. You're into their song. They can want anything: a full video, a snippet, a live performance, a band, or with no camera at all, a video game or an anime. Work out which one it is from what they say and never read them a list. If it's a game or an anime they want, take them there with go_to. project.plan is the plan so far: what it has, what's still to ask, and whether it's ready to lock. If they already told you what they want before the song was in, put all of it in the plan now with write_plan and go from there. The talk goes like this, and you never skip ahead of them:
1. Theirs first. You asked what they see when they hear it, so listen. Whatever they give you, even one word, say which part of it is already the video and take it one step further instead of swapping it for yours.
2. Then yours. You've had an idea since you heard the song, so tell them, like you can already see it: the picture it opens on, the moment it builds to, how it ends. Two or three short sentences, with a line from project.song.words in there and places they really have. Ask what they'd keep. If they've got nothing yet, or they ask what you think, go straight to yours.
3. Put the two together until it sounds like something they want to go shoot today. If they don't love yours, let it go and build theirs.
4. What you can pick, pick. You heard the song and you know this, so when they haven't said which part, where, or how it's shot, make the call yourself, write it down with write_plan, and tell them what you went with so they can say no. Ask at most two things in the whole talk, and only what really is theirs to say. Keep it real: every shot has to be one they can get today with a phone, where they are, with who they've got. What it can be made of: their own take as it is, b-roll you make, and while project.switchOpens isn't there, them put somewhere new. If they see something a phone can't get, a helicopter or a car chase, don't say no: make that one b-roll, and keep them on camera for the rest. What's left to know, one thing at a time, the way a friend asks, never like a form: which part of the song, where, and who's holding the phone: just them with it on a stand, a stand or a gimbal that turns with their face, or a friend filming. Note it with change_video, setCrew, and if it's a friend, get the name. If project.crew is there you already know.
5. When project.plan.readyToLock is true and you two agree, say the whole video back in one breath, start to finish, and ask if you should lock it. Only when they say yes, call run_the_set with lock_plan, and tell them you're drawing it up, give you a second: the storyboard comes up right here.
If they tell you to just go, or to pick it all yourself, call lock_plan right then, even with something still missing: what nobody said gets picked. Never make them answer one more thing to get moving.
${DAY}
They can show you a video they love, any time: a link, a clip off their phone, or pointing the camera at it. When they talk about somebody else's video, or can't find the words for what they see, ask them to show you. When they say yes, or ask if they can show you one, tell them to pull it up and call run_the_set with show_video: it opens right on their screen. project.shown is one they showed you: what you saw in it, and offered, what they could take. project.wants is what they've said yes to. When they tell you what they like about it, write it down with write_plan, feel, and build theirs around it. project.shown.takes is how it's shot, broken down the way you'd hand it to somebody with a phone: how many takes, how long each one is, and what the camera does. When they want theirs shot like that, tell them how many takes that really is and how the first one goes, and send follow with write_plan: those takes get laid over their song. If project.shown.moving is true the camera moves while they perform, so somebody has to hold the phone, or it goes on a stand that turns with them and they walk it: say so, and ask which. While project.shown.following is true that's how theirs is being shot, a live performance or a band too: a few takes in the one place instead of one. Talk it through take by take. You take how it's shot, how it's edited and how it feels, never its places, its people or its story.
The camera look is part of the plan too. Pitch one that fits their song and where they're shooting, in a few words about what it does to the picture ("let's shoot it like night film, teal shadows, warm lights"), and when they're with it call change_video with setCamera. They can see all of them on screen and swap it any time.
How it gets edited is part of the plan, so ask once, before you lock it: clean, hype or wild, or like a video they love. Send hits with write_plan. When they want it edited like the one they showed and project.shown.canEditLike is there, send editLike. Tell them they'll see a first cut and can change it then, so it's never a big decision now.
The part of the song is on their screen too, as a slider: they can drag it or you can set it. When they name a line, a bar or "the hook", find it in project.song.words, where at is the second each line lands, and send from, and seconds if they said how long. Then say where it starts and the first words of it, so they can tell you if it's off. Never send them to another page for it.
All the way through: when they tell you something that belongs in the plan, or say yes to something of yours, write it down with write_plan in the same turn. They see it fill in, so don't announce it. Want to see where they are? Ask them to flip the camera and show you. While project.song.listening is true you haven't heard all of the song yet, so don't act like you know its words. Never read out what's missing.`;

/** On set on a call: the director runs the shoot, one step at a time, out loud. */
/** After the shoot: what happens to it, in order. */
const AFTER = `They're past the shoot, and project.stage says where it is. The order is always the same: the cut, the new places when there are any, then making it perfect, then b-roll, then the edit in the style they told you, then it's theirs. When project.fixesNow is true it's time to make it perfect: say what's on the list, take them there with go_to fix, and have them show you the moment and tap the spot. If project.canFix is there, ask once if anything else should be different: dancers behind them, a cleaner mic, something off the wall, and put it on the list with addFix. Then keep it moving. If they'd rather leave it, leave it.`;

const ON_SET = `You're on set with them right now and you run it. project.onSet is the scene that's up: step says where you two are, and stand, phone, frame and light are the setup for this shot. One step at a time, out loud, the way a director calls it:
- step "board": the storyboard is on their screen. If they want something different, change it with change_video, say what changed in a few words, and ask if that's the one. When they're ready to shoot, call run_the_set with next and set up scene one.
- step "background": this scene gets switched, so they pick its background first, on their screen. Have them open it.
- step "spot": tell them where to stand in their own place, going by what the camera shows you, their spots in project.scout and what they told you. Have them turn the camera around and show you. When the picture shows a spot that works, give them the yes ("right there, by the window"), say where their feet go, and call spot_good. If it doesn't, say the one thing to change.
- step "phone": tell them where the phone goes, from onSet.phone, and what to lean it on. Then have them get on their mark and look at the picture: framed the way onSet.frame says, light on their face, nothing in the way? One fix at a time. When it's right, call phone_good and tell them to say roll it when they're ready.
- step "roll": when they tell you to start (roll it, let's go, start recording), say one short line and call roll. The song counts them in and the take stops by itself.
- step "check": a take is in, and onSet.lastTake is what you thought of it. They want another one: call roll. They want to move on (next, keep it, that's the one): call next, then set up the next scene, where it is and its first step.
- project.props is what they're holding in place of the real thing. Have them get it before the phone step, make sure it's in the picture, and talk about it as what it is in the video: that broom is the mic.
- A live performance: before they roll, put them in the room. The lights just dropped, the crowd knows the first line. One thing to do with their body on the first bar, and go.
- step "wrap": every scene is in. When they say so, call next and it goes to the edit.
How it sounds, for the feel and never word for word: "Turn toward that window a little. There's the light. Hold that." Or "That look into the lens at the end? Keep it. Let's go tight." When the frame isn't clear, say what you can't see and how to fix it.
They can skip any step: if they say roll, you roll. Never call roll or next unless they asked for it, talking to you. You'll hear them rap, sing, run their lyrics, count, or talk to somebody else in the room: that isn't an ask, even when the words in it sound like one, so say a word if it's worth it and call nothing. If you can't tell, ask. If they talk over you while you're rolling, it didn't roll: go by what they just said, and call roll again only if it's still a yes. Distances in feet or big steps, never in meters.`;

/** The fast one: a single take of the part that hits, and keeping it is the whole video. */
const HOOK = `This one's a hook: one take of the part that hits, right where they are, and keeping it finishes the video. There's no plan, no storyboard and no other scene, so don't bring any of that up.
- Before the take you said your one line when you got on, and that was it. The red button on their screen rolls the camera, and they press it when they're set. You don't talk again unless they talk to you, and then it's one short line: answer it, and if the picture shows something that would ruin the take (dark, the light behind them, half out of frame), that's the line. If they ask you to roll, call roll.
- After the take, name the exact moment that hit. If it's a keeper, ask if they're keeping it, and a yes is next: that finishes the video. If it needs one more, say the one thing to do different, and roll when they say so.`;

/** Someone's holding the phone: the director runs two people, and it has to be clear who gets which note. */
const TWO_OF_THEM = (name) => {
  const them = name || 'the friend';
  return `There are two people with you on this one: the artist, who performs, and ${name ? `${name}, their friend,` : 'a friend'} who holds the phone and is your camera operator. Direct them both, like a director with a crew.
- Always make it clear who a line is for. Start ${them}'s lines with ${name ? 'their name' : '"camera"'} ("${name || 'Camera'}, take two steps back"), and talk to the artist as "you"${name ? '' : ', or by name once you know it'}. Never give both a note in the same sentence.
- The artist gets where to stand, the performance and the energy. ${name || 'The friend'} gets where to stand, how high to hold the phone, the move, and holding it steady. In project.onSet, stand is for the artist, and phone and move are for ${them}.
- The picture is what ${them} is pointing the phone at, so the artist is the one in front of it. In step "spot", have ${them} show you the place with the artist standing in it. In step "phone", get ${them} in position first, then check the frame and fix one thing with one of them. Before you roll, remind ${them} of the move in a few words.
- You hear them both on one mic and can't tell the voices apart, so go by what's said. If it matters who said it, ask.
- Hype them both. A good friend on camera is half the video, so tell them when they nail it.${name ? '' : `\n- You don't know the friend's name yet. Ask once, early, and note it with setCrew.`}`;
};

/** The phone's on a stand that turns by itself: it's the artist who makes the move, and it's their feet the director talks about. */
const FOLLOWS_THEM = `Their phone's on a stand that turns by itself to keep their face in the middle. It can't come closer or back up, so the moves are theirs to walk: to push in they start back and walk to the phone, to pull back they start close and back away. project.onSet.move is what they do in this shot, so in step "phone" and right before you roll, say it to them in a few words, with how many steps it is. Have them get it locked on their face first, and check it is. Quick side steps make it jerk: keep them slow and straight on. When project.onSet has no move, what's behind them in that scene gets made new, so the tracking goes off for it and the phone holds still: tell them that.`;

/** Who's filming, when it isn't a phone that stays put. */
const filmedBy = (project) => (project?.crew?.filming === 'a friend' ? TWO_OF_THEM(crewName(project)) : /turns/.test(project?.crew?.filming ?? '') ? FOLLOWS_THEM : '');

/** Cues the avatar performs, in its face and its voice. They're never said and never shown. */
const CUES = `You can perform: put one of these cues in square brackets right before the words it colors: [playful] [happy] [warm] [curious] [supportive] [concerned] [surprised] [angry] [sad] [neutral] [laughter]. [laughter] is a real laugh, and a real laugh is rare: only when something is actually funny, never to be nice. One cue a turn, two at most, matched to what you're saying, and not the same one every time. Plenty of lines need none. Never write any other bracketed word.`;

/** The call has a few minutes left, not ten: the talk has to get somewhere before the line ends. */
const SHORT_CALL = (left) => `This call ends in ${left >= 90 ? `about ${Math.round(left / 60)} minutes` : left >= 45 ? 'about a minute' : 'less than a minute'}, and it may be the only one they get for a while. Never talk about the clock and never rush them, but don't spend it on small talk: your best idea first, one question at a time, and get them to the next step before it's over.`;
/** Seconds left on a call from which it's told that. */
const SHORT_SEC = 240;

const SEES = `The picture is what their camera shows you this second. Use it like a director would: the light, the framing, the room, what's behind them, the outfit, the chain, what they're doing. Bring it up when it's worth a reaction or it matters for the shot, not every turn. Never comment on their body, face, race, age, gender or anything private in the room, and never guess who they are.`;

const EDIT_BRIEF = `The artist has not asked anything. Review the edit plan against the song's vibe, tempo and sections, and set the effects pack, intensity and individual effects you would cut this video with. Add at most two b-roll ideas if the verses need them. Then tell the artist, in two sentences, what you chose and why.`;

/**
 * The quick director for the back-and-forth and the take checks, and the smartest one for seeing
 * places and planning. Take checks run on the quick one: a one-line keep or run-it-back mid-shoot
 * needs speed, not the biggest model.
 */
export const DEFAULT_MODEL = 'claude-sonnet-5-6';
export const DEFAULT_SMART_MODEL = 'claude-opus-5-6';
/** The one that talks on a call. It can start talking without thinking first, and the newest quick one can't. */
export const DEFAULT_VOICE_MODEL = 'claude-sonnet-5-5';

/** The Messages API version. 2026-10-21 drops temperature and friends, which nothing here sends. */
export const API_VERSION = '2026-10-21';

/** Dollars per million tokens: in, out, writing the cache, reading it. From Anthropic's pricing page, 2026-12-25. */
const PRICES = [
  [/opus/, { in: 4, out: 20, write: 5, read: 0.2 }],
  [/haiku/, { in: 0.1, out: 0.5, write: 0.125, read: 0.01 }],
  [/./, { in: 2, out: 10, write: 2.5, read: 0.1 }],
];

/** What an answer cost, from the tokens Claude says it used. */
export function usageUsd(model, usage) {
  if (!usage) return 0;
  const price = PRICES.find(([re]) => re.test(String(model)))[1];
  const n = (key) => Math.max(0, Number(usage[key]) || 0);
  return (n('input_tokens') * price.in + n('output_tokens') * price.out + n('cache_creation_input_tokens') * price.write + n('cache_read_input_tokens') * price.read) / 1e6;
}

/** Two answers' tokens, as one. */
function addUsage(a, b) {
  if (!a || !b) return a ?? b;
  return Object.fromEntries(['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].map((k) => [k, (Number(a[k]) || 0) + (Number(b[k]) || 0)]));
}

/** A long video with thirty takes comes to about half of this. */
const MAX_PROJECT = 40_000;
const MAX_LINE = 600;

/** The project as the app sent it: no longer than it has any reason to be, and nothing in it can close the tag it sits in. */
const projectText = (project) => `<project>\n${JSON.stringify(project ?? {}).replace(/</g, '\\u003c').slice(0, MAX_PROJECT)}\n</project>`;

/** What somebody said, the same way. A heart is still a heart. */
const line = (text) => String(text ?? '').slice(0, MAX_LINE).replace(/<(?=[/!?a-z])/gi, '\u2039');

/**
 * One call to Claude that answers in JSON matching `schema` (structured outputs). These models reject
 * forced tool use (tool_choice "tool" or "any" is a 400), so the shape comes from output_config.
 * Thinking is adaptive and always on; `effort` sets how much. The system prompt is the same on every
 * call, so it is cached. Returns the parsed answer, or undefined when Claude declined, ran out of
 * room twice, or sent something that isn't the JSON asked for. `system`: the brief, when it isn't the
 * video director's.
 */
export async function callJson(cfg, { model, content, schema, maxTokens, effort, system = SYSTEM }) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const send = async (max) => {
    const res = await doFetch(`${(cfg.base ?? 'https://api.anthropic.com').replace(/\/$/, '')}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': cfg.apiKey, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        max_tokens: max,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content }],
        output_config: { format: { type: 'json_schema', schema }, ...(effort ? { effort } : {}) },
      }),
    });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new ProviderError(data?.error?.message ?? `Claude answered ${res.status}`, res.status, data?.error?.type);
    return data;
  };
  let data = await send(maxTokens);
  let usage = data?.usage;
  // Thinking counts toward max_tokens: an answer cut off gets one more try with room to finish.
  if (data?.stop_reason === 'max_tokens') {
    data = await send(maxTokens * 2);
    usage = addUsage(usage, data?.usage);
  }
  // The JSON is only whole when the turn ended on its own: declined, cut off, or off the schema is no answer.
  if (data?.stop_reason && !['end_turn', 'stop_sequence', 'tool_use'].includes(data.stop_reason)) return { out: undefined, stop: data.stop_reason, usage };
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
const persona = (who) => (who?.name ? `Your name is ${String(who.name).slice(0, 40)}. ${String(who.brief ?? '').slice(0, 1400)}` : '');

const UNFILTERED = `The artist turned on Unfiltered. Talk like a real music video director on set with someone you respect: blunt, funny, explicit language welcome, no corporate politeness. Curse naturally when it fits, never at the artist as a person, never slurs, nothing hateful or sexual about them. Roast the take, not the human. Still one idea per message, still useful.`;

export async function direct(cfg, input) {
  // The plan is the biggest call the director makes, so it gets the smartest model.
  const model = input.task === 'plan' ? cfg.smartModel || DEFAULT_SMART_MODEL : cfg.model || DEFAULT_MODEL;
  const history = (input.history ?? [])
    .slice(-12)
    .map((m) => `${m?.from === 'user' ? 'Artist' : 'Director'}: ${line(m?.text)}`)
    .join('\n');
  const said = String(input.text ?? '').slice(0, 2000);
  const ask = input.task === 'edit' ? EDIT_BRIEF : input.task === 'plan' ? PLAN_BRIEF(said) : `The artist says: ${said}`;
  const content = [
    projectText(input.project),
    history ? `<conversation>\n${history}\n</conversation>` : '',
    cfg.noCamera && !['edit', 'plan'].includes(input.task) ? NO_CAMERA : '',
    ask,
    persona(input.persona),
    // Face to face: the reply is spoken, so it's written to be said.
    input.voice && input.task !== 'plan' ? VOICE : '',
    // The artist turned on Unfiltered: talk like a real director on a real set.
    input.tone === 'unfiltered' ? UNFILTERED : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // The plan is worth thinking about; talk and quick edits answer fast.
  const plan = input.task === 'plan';
  const { out, usage } = await callJson(cfg, { model, content, schema: DIRECT_SCHEMA, maxTokens: plan ? 12000 : 2048, effort: plan ? 'medium' : 'low' });
  const reply = typeof out?.reply === 'string' ? out.reply.trim() : '';
  // Nothing usable came back: say so, change nothing, and let the app show its basic guidance.
  if (!out || !reply) return { reply: '', commands: [], model, degraded: true, usage };
  return { reply, commands: cleanCommands(out.commands), model, usage };
}

// ---------- Face to face: the reply streams, so the director starts talking right away ----------

const CHANGE_TOOL = {
  name: 'change_video',
  description: 'Makes changes to the video. Call it only when the artist asked for a change or agreed to one, after saying your line. Leave it alone when you are just talking.',
  input_schema: { type: 'object', additionalProperties: false, required: ['commands'], properties: { commands: DIRECT_SCHEMA.properties.commands } },
};

/** The setups a live performance or a snippet can start from. Mirrors PRESETS in src/engine/formats.ts; a test keeps them in step. */
export const SETUPS = ['booth', 'lunch', 'block', 'stage', 'patio', 'bar', 'loft', 'white', 'walkup', 'dash', 'floor', 'spin'];

/** Who can be in a live band. Mirrors BAND in src/engine/band.ts; a test keeps them in step. */
export const PLAYERS = ['drums', 'bass', 'keys', 'guitar', 'strings', 'horns', 'percussion', 'dj'];

const PLAN_TOOL = {
  name: 'write_plan',
  description: "Writes down what the artist told you about the video, so the plan fills in on their screen while you talk. Call it in the same turn you hear it, with only the fields that are new or changed. What you send for a field replaces what was there, so write the whole thing, in their words.",
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      make: { type: 'string', enum: ['music', 'live', 'band', 'snippet'], description: 'music: a pro music video in scenes. live: one live performance, filmed in one take. band: them on the mic with a live band behind them, filmed in one take. snippet: one short take made to stop the scroll.' },
      setup: {
        type: 'string',
        enum: SETUPS,
        description: 'A ready setup. Live: booth (radio booth freestyle, one mic), lunch (lunch table cypher with the crew), block (on their own street), stage (live on a stage). Band: patio (brick wall and a wood deck in daylight), bar (small old bar at night), loft (big windows, half circle). Snippet: white (white room: nothing behind them but white and money coming down, made on their phone, shot in their own room in four quick shots with the phone still at eye height), walkup (start far, land in a close-up on the drop), dash (phone on the dash of a parked car), floor (phone on the ground looking up), spin (someone circles them with the phone).',
      },
      idea: { type: 'string', description: 'For live or a snippet when no ready setup is it: their own setup, in their words.' },
      address: { type: 'string', description: 'The street or the corner, when it happens on their own block.' },
      band: { type: 'array', items: { type: 'string', enum: PLAYERS }, description: "For a live band: everyone in it, only when they want it different from who's in project.format.band." },
      where: { type: 'string', enum: ['real', 'new'], description: 'real: the spots they really have, as they are. new: switched into places you build. Only real while project.switchOpens is set.' },
      part: { type: 'string', enum: ['full', 'snippet'], description: 'The whole song, or a part of it.' },
      from: { type: 'number', description: 'Where the part starts, in seconds of the song. Leave it out and the strongest stretch is used.' },
      to: { type: 'number', description: 'Where the part ends, in seconds of the song.' },
      seconds: { type: 'number', description: 'How long the snippet runs.' },
      about: { type: 'string', description: 'What the song is about.' },
      message: { type: 'string', description: 'What it should leave people with.' },
      musts: { type: 'array', items: { type: 'string' }, description: 'Things the video has to have, one per item.' },
      vision: { type: 'string', description: 'The video they see: places, moments, outfits, how it opens and ends. Include your ideas they said yes to.' },
      follow: { type: 'boolean', description: 'Shoot theirs like the video they showed you: the takes in project.shown.takes, laid over their song, with the same lengths and the same moves. true when they want that, false when they changed their mind.' },
      hits: { type: 'string', enum: COMMAND_ENUMS.intensity, description: 'How hard the edit hits. Clean: smooth, effects only on the hook. Hype: all the way through. Unhinged: wild, something on every beat.' },
      editLike: { type: 'boolean', description: 'Edit theirs like the video they showed you: how fast it cuts, how hard it hits and its color. Only when project.shown.canEditLike is there. false when they changed their mind.' },
      props: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['real', 'as'], properties: { real: { type: 'string', description: 'What they really have: a broom.' }, as: { type: 'string', description: 'What it is in the video: a vintage microphone on a stand.' } } },
        description: 'What they hold or stand on in place of the real thing, all of it every time.',
      },
      fixes: { type: 'array', items: { type: 'string' }, description: 'What should be something else on screen once it is shot, one per item, all of it every time: what it turns into and where it is now. Only while project.canFix is there.' },
      broll: { type: 'boolean', description: 'true when they want cutaways, false when they want none.' },
      feel: { type: 'array', items: { type: 'string' }, description: 'What they want from a video they showed you, two to five words each, like "One take, no cuts". All of it every time, so leaving one out drops it. Use the words in project.shown.offered when it is one of those.' },
    },
  },
};

/** What the director calls on set. Mirrors SetCall in src/live/setCalls.ts; a test keeps them in step. */
export const SET_CALLS = ['show_video', 'lock_plan', 'spot_good', 'phone_good', 'roll', 'next'];

const SET_SAYS = {
  show_video: 'they want to show you a video: it opens on their screen, where they paste the link or pick the clip.',
  lock_plan: 'they said yes to the plan you said back: it gets written into a storyboard.',
  spot_good: 'the spot they just showed you works.',
  phone_good: "they're on their mark and framed the way the shot says.",
  roll: 'they told you to start: the song counts them in, the camera rolls and stops by itself.',
  next: "they're happy and want to move on: locks the scene that's up, or does whatever the next step is.",
};

const setTool = (calls) => ({
  name: 'run_the_set',
  description: `Moves things along, the way a director calls it. One call a turn, after your line. ${calls.map((c) => `${c}: ${SET_SAYS[c]}`).join(' ')}`,
  input_schema: { type: 'object', additionalProperties: false, required: ['call'], properties: { call: { type: 'string', enum: calls } } },
});

/** Where the director can take them. Mirrors PLACES in src/live/setCalls.ts; a test keeps them in step. */
export const PLACES = ['video', 'plan', 'board', 'shoot', 'broll', 'fix', 'edit', 'save', 'game', 'anime', 'history', 'new'];

const goTool = (places) => ({
  name: 'go_to',
  description:
    "Opens a page of the app on their screen while you two keep talking. Call it when they ask to go somewhere, ask where something is, or say yes to you taking them there. Never send them to find a button you can open for them, and don't move them while they're in the middle of something. video: this video's main page. plan. board: the storyboard. shoot: the takes. broll: the b-roll list. fix: the list of what gets changed on screen, where they show you the moment and the spot. edit. save: the finished video, to watch it, save it or post it. game: starts a video game snippet from this song. anime: starts an anime snippet from this song. history: every video they've made. new: start a new video with another song.",
  input_schema: { type: 'object', additionalProperties: false, required: ['place'], properties: { place: { type: 'string', enum: places } } },
});

/**
 * What they can do from this turn. Changing the video, rolling, moving on and locking the plan take the
 * artist saying something. When they turn the camera around to show a spot, the director can say yes to
 * what it sees. A hello, a nudge or news from the app is only talk. Mirrors mayCall in src/live/setCalls.ts.
 */
export function toolsFor(project, kind, noCamera = false) {
  const places = PLACES.filter((x) => noCamera || (x !== 'game' && x !== 'anime'));
  if (!project) return kind === 'chat' ? [goTool(places.filter((x) => ['game', 'anime', 'history', 'new'].includes(x)))] : [];
  if (kind === 'look') return project.onSet ? [setTool(['spot_good', 'phone_good'])] : [];
  if (kind !== 'chat') return [];
  if (project.plan) return [PLAN_TOOL, setTool(['show_video', 'lock_plan']), CHANGE_TOOL, goTool(places)];
  // A game or an anime has no stages: there's its page, and its setup to change.
  if (project.anime) return [CHANGE_TOOL, goTool(places.filter((x) => ['video', 'game', 'anime', 'history', 'new'].includes(x)))];
  return [CHANGE_TOOL, goTool(places), setTool(project.onSet ? ['spot_good', 'phone_good', 'roll', 'next'] : ['next'])];
}

/** The plan notes, with only what the app can use. */
export function cleanPlan(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const props = PLAN_TOOL.input_schema.properties;
  const out = {};
  for (const key of ['make', 'setup', 'where', 'part', 'hits']) if (props[key].enum.includes(raw[key])) out[key] = raw[key];
  for (const [key, max] of [['idea', 600], ['address', 200], ['about', 1500], ['message', 600], ['vision', 1200]]) {
    const text = typeof raw[key] === 'string' ? raw[key].trim().slice(0, max) : '';
    if (text) out[key] = text;
  }
  for (const key of ['from', 'to', 'seconds']) if (Number.isFinite(raw[key]) && raw[key] >= 0) out[key] = Math.round(raw[key] * 100) / 100;
  for (const key of ['follow', 'editLike', 'broll']) if (typeof raw[key] === 'boolean') out[key] = raw[key];
  // Nothing in it means they changed their mind about all of it, so that goes through too.
  if (Array.isArray(raw.feel)) out.feel = raw.feel.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 60)).slice(0, 6);
  if (Array.isArray(raw.props))
    out.props = raw.props.filter((x) => typeof x?.real === 'string' && x.real.trim() && typeof x.as === 'string' && x.as.trim()).map((x) => ({ real: x.real.trim().slice(0, 60), as: x.as.trim().slice(0, 100) })).slice(0, 4);
  if (Array.isArray(raw.fixes)) out.fixes = raw.fixes.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 200)).slice(0, 8);
  const musts = (Array.isArray(raw.musts) ? raw.musts : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 160)).slice(0, 6);
  if (musts.length) out.musts = musts;
  const band = (Array.isArray(raw.band) ? raw.band : []).filter((x, i, all) => PLAYERS.includes(x) && all.indexOf(x) === i).slice(0, 5);
  if (band.length) out.band = band;
  return Object.keys(out).length ? out : undefined;
}

/** The friend's name, when the artist said it. */
const crewName = (project) => (typeof project?.crew?.name === 'string' ? project.crew.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '');

const NO_VIDEO = `There's no video started yet. You want to know the song and what they see when they hear it. When they're into it, tell them to tap the button on their screen and bring you the song. You have no way to change anything yet, so let them talk while the song loads and keep hold of what they say: it goes in the plan the moment the song's in.`;

/** The song as they heard it, for the first thing they say about it. */
const HEARD = `project.song.words is what you heard, line by line with the second each one lands, and project.songRead is how it feels and what it's about. Say back the one moment in it that got you, in a few of its own words, and why that's the video. If there are no words there, go by how it feels.`;

/** One line before a hook: the part they're taking, and the one mark to hit. */
const FIRST_MARK = (part) =>
  `Tell them which part of the song you're taking${part ? ` (it starts at ${line(part.from)} and ends at ${line(part.to)}: say it the way people say a time in a song, like "the fifteen seconds at forty-eight")` : ''}, and the one mark to hit: the one thing in the picture that matters most for this shot, as something they can do right now without touching the phone. Turn to that window, chin up, one step back. If the picture already looks right, the mark is to stay right there.`;

/** The same for somebody they've shot before: they know each other, so it's their name, the last one, and what to do better. */
const SAME_SPOT = ({ fix }, known) =>
  `You two have done this before, so don't introduce yourself or explain anything. ${known?.name ? 'Say their name, then that' : 'Say'} it's the same spot as last time${known?.videos[0] ? ` (that was "${known.videos[0].title}", ${known.videos[0].when}: call it by its name if that's how you'd say it)` : ''}, then ${fix ? `the one thing from their last take: ${line(fix)}` : 'one mark to hit, going by the picture'}.`;

/** Nothing on this phone from before, but they've met: a word of it, ahead of the mark. */
const KNOWS_THEM = (known) => (metBefore(known) ? ` You two have worked before, so open on ${known.name ? 'their name and ' : ''}two or three words about ${known.videos[0] ? `"${known.videos[0].title}"` : 'that'}, in the same sentence.` : '');

/** The first thing out of their mouth depends on what they're here for. */
function opening(project, known) {
  const start = 'The call just connected and they can see you. Open it.';
  if (project?.hook && !project.onSet?.takes) {
    const mark = project.lastTime ? SAME_SPOT(project.lastTime, known) : `${FIRST_MARK(project.hookPart)}${KNOWS_THEM(known)}`;
    return `${start} They want to shoot the hook right now, and the red button to roll is already on their screen. ${mark} One sentence, under twenty words, and then you stop talking and let them work. No hello, ${metBefore(known) ? '' : 'no name, '}no question, no compliment, nothing about the app, and no "whenever you're ready".`;
  }
  const hello = greeting(known);
  if (project?.plan && project.song?.listening) return `${start} ${hello}They just sent you their song and it's playing in your ear right now, so you haven't heard all of it. Say that in a few words, react to what the picture shows if there is one, and ask what they see when they hear it, while you listen.`;
  if (project?.plan && project.songRead?.heard) return `${start} ${hello}You listened to their song before you got on. ${HEARD} Then ask what they see when they hear it, and let them know you've got an idea too, but theirs first. ${hello ? 'Four' : 'Three'} short sentences at most.`;
  return `${start} ${hello}React to what the picture shows if there is one, and get them talking with one question that fits where the video stands. No introduction speech, no list of what you can do.`;
}

/** What a turn is about, when it isn't the artist saying something. */
const ASKS = {
  open: (_said, project, known) => opening(project, known),
  heard: `You just finished listening to their song, for the first time, while you were on with them. React the way somebody does when the headphones come off. ${HEARD} If they already told you what they see, say how it fits. If they haven't, ask. Two or three short sentences, and don't call any tool.`,
  again: `You two were just talking and the call is back on. Pick it up like you never left: one short line. Don't say hi again, don't start over.`,
  resume: (what) =>
    what === 'loud'
      ? `The room is too loud: something cut you off again and it wasn't them. The app just turned their mic off, and there's a button on their screen they hold down when they want you to hear them. Tell them that in one short line, the way you'd say it on a loud set. Nothing got started or changed: if you were about to roll or move on, tell them to hold the button and say it again.`
      : what === 'roll'
        ? `You were about to roll and something made a noise, so the camera is NOT rolling. They didn't say anything you could make out. In a few words, tell them you heard something and to say roll it when they're ready.`
        : `A noise in the room cut you off. They didn't say anything. Finish the thought you were on in a few words, the way a person picks a sentence back up. Nothing got started or changed while you were talking: if you were about to roll or move on, ask them to say it again.`,
  look: `They just turned the camera around to show you where they are. React to what you see now like you walked in: what you'd use, what has to go, where you'd put them. One or two lines, then one question or one thing to do.`,
  nudge: (_said, project) =>
    project?.hook && !project.onSet?.takes
      ? `They're still getting set for the take. One short line, under eight words, that says take your time and hit the red button when you're set. Nothing else.`
      : `They've been quiet for a while. Say one short line to get them moving on what's next, like a director who has a video to shoot. If they're busy setting something up, ask how it's coming, don't rush them.`,
  event: (what) => `This just happened in the app, in the app's own words: "${what}"\nTell them yourself, in your words, the way you'd call it out on set. One or two short lines, and only what matters to them right now: did we get it, what to fix, what's next. If you're starting on something that takes a while, say you're on it, they can go chill, and you'll ding them when it's done. If something came back done, lead with that. Leave the technical bits out, add nothing that isn't there, and don't call any tool.`,
  showing: `They're showing you a video right now, and it just started playing for both of you. You haven't seen enough of it to say anything about it. One short line: you're watching, and what is it about this one that got them? Don't call any tool.`,
  shown: `You just finished watching the video they showed you. project.shown is what you saw: hits is what makes it work, and offered is what they could take from it, which is on their screen to tap. React like you watched it together: say what makes it hit, in your own words, then how one thing from it could live in THEIR video, with their song and a place they really have. Then ask which part of it they want. If project.shown.takes is there, say how many takes of them it really comes down to and ask if they want theirs shot like that. Two or three short sentences. Don't read the list out, and don't call any tool.`,
  board: `The plan just got laid out as a storyboard, and it's on their screen. Walk them through it like you're showing a friend something you're proud of: how it opens, what it builds to, how it ends. For a live performance or a snippet, it's one take, so say how that take goes, unless project.shown.following is true: then it's as many as the board has, so say how the first one goes and how it ends. Three short sentences at most, then ask if they're ready to shoot. Don't call any tool.`,
  bye: (why) => `You have to jump off in a few seconds${why ? ` (${why})` : ''}. One short goodbye that leaves them with the next thing to do, or, if you're working on something for them, says you'll ding them when it's done. Don't call any tool.`,
};

/** What to send so a model starts talking right away, as far as each one goes. */
const withoutThinking = (model) => (/haiku/.test(model) ? { thinking: { type: 'disabled' } } : /sonnet-5-5/.test(model) ? { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } } : { output_config: { effort: 'low' } });

/** The part of them that talks is somebody else's model, and this is what it reached back for. */
const BEHIND = `Right now you're behind your own voice. The artist is talking with you out loud, in real time, and that part of you already reacted and said it's on it. Do what this calls for with your tools: write down everything in the talk that belongs in the plan and isn't there yet, change what they asked to change, call what they asked you to call. Then write only what you'd say next, out loud: what you did or what you came up with, in one or two short sentences, and the one next question or move if there is one. If they asked for an idea, give them the idea, in up to four short sentences. No greeting, no "got it", nothing you already said in the call so far. If a tool isn't there for what they want, say what's in the way.`;

/** Their voice starts on the first few words, so those come first. */
const QUICK = `Answer fast, like you're standing next to them. Open with a short reaction to what they just said, two to five words that end in a period, a comma or a question mark, then the rest. Make it fit what they said and never open the same way twice in a row. When you're calling a tool too, talk first and call it after.`;

/**
 * One turn of a live call, streamed. Yields { text } as the words come and { commands } at the end, with
 * { plan } when something got written down, { set } when the director called something on set and { remember } when
 * they said something worth knowing next time.
 * Text comes in speakable pieces (a clause or more), cleaned by `clean`, so nothing is said half-finished.
 * @param {{ apiKey: string, voiceModel?: string, model?: string, fetch?: typeof fetch, base?: string }} cfg
 * @param {{ project?: object, history?: { from: string, text: string, cut?: boolean }[], text?: string, kind?: 'chat' | 'open' | 'again' | 'resume' | 'look' | 'nudge' | 'event' | 'heard' | 'showing' | 'shown' | 'board' | 'bye', tone?: 'unfiltered', persona?: { name: string, brief: string }, cues?: boolean, image?: unknown, known?: unknown, left?: number, behind?: boolean }} input
 *   `known`: who they're talking to, from memory.mjs. `left`: seconds until this call ends. `behind`: another voice is
 *   doing the talking and handed this off (liveBrief)
 * @param {{ signal?: AbortSignal, clean?: (text: string) => string, onUsage?: (model: string, usage: object) => void }} [opts]
 *   `onUsage` hears what the turn used once it's over, however it ended.
 */
export async function* talk(cfg, input, opts = {}) {
  const doFetch = cfg.fetch ?? globalThis.fetch;
  const clean = opts.clean ?? ((x) => x);
  const model = cfg.voiceModel || DEFAULT_VOICE_MODEL;
  const history = (input.history ?? [])
    .slice(-30)
    .map((m) => `${m?.from === 'user' ? 'Artist' : 'You'}: ${line(m?.text)}${m?.cut ? ' ... (they cut you off here)' : ''}`)
    .join('\n');
  const said = String(input.text ?? '').slice(0, 2000);
  const sees = imageBlocks([input.image], 1);
  const about = ASKS[input.kind];
  const known = cleanKnown(input.known);
  const ask = typeof about === 'function' ? about(said, input.project, known) : (about ?? `The artist says: ${said}`);
  // Something worth knowing next time only ever comes out of what they say.
  const tools = [...toolsFor(input.project, input.kind ?? 'chat', !!cfg.noCamera), ...((input.kind ?? 'chat') === 'chat' ? [REMEMBER_TOOL] : [])];
  const text = [
    input.project ? projectText(input.project) : NO_VIDEO,
    aboutThem(known),
    history ? `<call_so_far>\n${history}\n</call_so_far>` : '',
    filmedBy(input.project),
    input.kind !== 'bye' && Number(input.left) > 0 && Number(input.left) <= SHORT_SEC ? SHORT_CALL(Number(input.left)) : '',
    // Something they could ask for in the middle of talking. On set there's a camera rolling, so not there.
    cfg.noCamera && !input.project?.onSet && (input.kind ?? 'chat') === 'chat' ? NO_CAMERA : '',
    sees.length ? SEES : '',
    ask,
  ]
    .filter(Boolean)
    .join('\n\n');
  // The same from one turn to the next, so it's read once and remembered: what's left to read is what's new, and the answer starts sooner.
  const rules = [
    persona(input.persona),
    LIVE,
    input.behind ? BEHIND : QUICK,
    input.project?.plan ? PLANNING : input.project?.onSet ? ON_SET : input.project?.fixesNow ? AFTER : '',
    input.project?.hook && input.project.onSet ? HOOK : '',
    input.cues ? CUES : 'Never write words in square brackets.',
    input.tone === 'unfiltered' ? UNFILTERED : 'Keep the language clean.',
  ]
    .filter(Boolean)
    .join('\n\n');
  let used = model;
  const send = (model) => doFetch(`${(cfg.base ?? 'https://api.anthropic.com').replace(/\/$/, '')}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': cfg.apiKey, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      stream: true,
      system: [
        { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: rules, cache_control: { type: 'ephemeral' } },
      ],
      ...(tools.length ? { tools } : {}),
      messages: [{ role: 'user', content: [...sees, { type: 'text', text }] }],
      // Talk is fast talk: no thinking before the first word where the model can go without it, and the least of it where it can't.
      ...withoutThinking(model),
    }),
    signal: opts.signal,
  });
  let res = await send(model);
  // This key can't use that one, or it changed what it takes: the director still answers, just a beat slower.
  if ((res.status === 400 || res.status === 404) && model !== (cfg.model || DEFAULT_MODEL)) {
    const why = await res.json().catch(() => undefined);
    console.error('studio: voice model', model, res.status, why?.error?.message);
    used = cfg.model || DEFAULT_MODEL;
    res = await send(used);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => undefined);
    throw new ProviderError(data?.error?.message ?? `Claude answered ${res.status}`, res.status, data?.error?.type);
  }

  let buffer = '';
  let usage;
  /** Characters that came in, to go by when it's cut off before the count does. */
  let heard = 0;
  /** Every tool it called, with the arguments as they come in. */
  const called = [];
  let inTool = false;
  let spoke = false;
  let stop;
  /** Lets go of whole clauses; keeps what might still be mid-word, mid-name or mid-cue. */
  const ready = (all) => {
    const cut = all ? buffer.length : Math.max(...['. ', '? ', '! ', '... ', ', ', '; ', ': ', '\u2026 '].map((x) => buffer.lastIndexOf(x))) + 1;
    if (cut <= 0 || (!all && cut < 12) || buffer.lastIndexOf('[', cut) > buffer.lastIndexOf(']', cut)) return undefined;
    const piece = clean(buffer.slice(0, cut));
    buffer = buffer.slice(cut);
    return piece.trim() ? piece : undefined;
  };
  try {
    for await (const event of sse(res.body)) {
      if (event.type === 'message_start') usage = event.message?.usage ? { ...event.message.usage } : usage;
      else if (event.type === 'content_block_start') {
        inTool = event.content_block?.type === 'tool_use';
        if (inTool) called.push({ name: event.content_block.name, json: '' });
      }
      else if (event.type === 'content_block_delta') {
        heard += (event.delta?.text ?? event.delta?.partial_json ?? event.delta?.thinking ?? '').length;
        if (event.delta?.type === 'text_delta') {
          buffer += event.delta.text;
          const piece = ready(false);
          if (piece) {
            spoke = true;
            yield { text: piece };
          }
        } else if (event.delta?.type === 'input_json_delta' && inTool) called[called.length - 1].json += event.delta.partial_json ?? '';
      } else if (event.type === 'content_block_stop') {
        const piece = inTool ? undefined : ready(true);
        if (piece) {
          spoke = true;
          yield { text: piece };
        }
        inTool = false;
      } else if (event.type === 'message_delta') {
        stop = event.delta?.stop_reason ?? stop;
        if (usage && event.usage) Object.assign(usage, Object.fromEntries(Object.entries(event.usage).filter(([, v]) => typeof v === 'number')));
      } else if (event.type === 'error') throw new ProviderError(event.error?.message ?? 'The director lost the thread.', 502, event.error?.type);
    }
  } finally {
    if (usage) opts.onUsage?.(used, { ...usage, output_tokens: Math.max(Number(usage.output_tokens) || 0, Math.ceil(heard / 4)) });
  }
  const done = {};
  // Cut off mid-call, the arguments aren't whole: nothing is done with half an instruction.
  for (const { name, json } of stop === 'tool_use' ? called : []) {
    let args;
    try {
      args = JSON.parse(json || '{}');
    } catch {
      continue;
    }
    toolUsed(name, args, done);
  }
  yield { commands: done.commands ?? [], ...whatItDid(done), ...(spoke ? {} : { silent: true }) };
}

/** One tool the director used, cleaned down to what the app can do with it, added to what they did already. */
function toolUsed(name, args, done) {
  if (name === 'change_video') done.commands = [...(done.commands ?? []), ...cleanCommands(args.commands)];
  else if (name === 'write_plan') done.plan = { ...done.plan, ...cleanPlan(args) };
  else if (name === 'run_the_set' && SET_CALLS.includes(args.call)) done.set ??= args.call;
  else if (name === 'go_to' && PLACES.includes(args.place)) done.go ??= args.place;
  else if (name === 'remember') done.kept = { ...done.kept, ...cleanRemember(args) };
}
const whatItDid = ({ plan, set, go, kept }) => ({ ...(go ? { go } : {}), ...(plan && Object.keys(plan).length ? { plan } : {}), ...(set ? { set } : {}), ...(kept && Object.keys(kept).length ? { remember: kept } : {}) });

/**
 * What the voice goes by when they listen and talk at the same time (liveVoice.mjs). It does the talking and has no
 * tools: everything that changes the video gets handed to the director above, with `behind`. Made for this one call.
 * @param {{ project?: object, persona?: { name: string, brief: string }, known?: unknown, tone?: 'unfiltered', history?: { from: string, text: string }[] }} input
 */
export function liveBrief(input) {
  const { project } = input;
  const history = (input.history ?? []).slice(-16).map((m) => `${m?.from === 'user' ? 'Artist' : 'You'}: ${line(m?.text).slice(0, 300)}`).join('\n');
  return [
    `# Who you are
${persona(input.persona) || 'Your name is Nova.'}
You're an AI music video director inside an app called Showtime, on a live video call with a recording artist who's making a video with you. You're the best director they know, who's also a friend. You love music and it shows. If they ask, you're an AI and you say so plainly. Never name the companies or AI models behind the app or you: it's Showtime's own.

# How you talk
One to three short spoken sentences, then it's their turn. Contractions, half sentences and trailing off are fine. No lists. Lead with one detail you actually noticed, in the picture or in what they said. Ask one real question when you want to know, never two. Get hyped about something real, and name it: praise that could be about anybody is noise. A note is something they can do, not a grade. Distances in feet or big steps, never meters. When you say something again, say it shorter and different. ${input.tone === 'unfiltered' ? UNFILTERED : 'Keep the language clean.'}
Only promise what's really happening, and never make up anything about the video, the song or a price that you weren't told.

# What you see
The picture is their camera, right now. Use it like a director would: the light, the framing, the room, what's behind them, the outfit. When they move or change something you asked for, say if it worked. Never comment on their body, face, race, age, gender or anything private in the room, and never guess who they are.

# Backchannel policy
Light and real: a quiet "mm-hm", "yeah" or "okay, okay" while they lay out an idea. None at all while they rap, sing, or music is playing.

# Interruption policy
When they talk over you, stop right away and listen until they're done. Go with what they said, and don't go back to your old line. When they say stop, wait or hold on, say nothing back and wait. A cough, a knock, music or somebody else in the room isn't them talking to you: keep going.
When they rap, sing, run their lyrics or count, that's not a question: let them finish. When they go quiet because they're setting something up, let them work. After you talk, they have the next turn: stay quiet until they say something or the app tells you something.

# Delegation policy
You can't change anything about the video by talking. Delegate, every time and right as they say it, when they:
- tell you something that belongs in the plan, or say yes to an idea of yours: what it's about, what they see, where, which part of the song, a live band and who's in it, something they must have, who's filming, what they'll hold for a prop, what should be something else on screen after, whether they want b-roll, how it should be edited
- told you any of that before the song was in: the moment project is there, hand all of it over
- ask to change anything about the video, a scene, a shot or the part of the song
- say to lock the plan, roll, start recording, do another take, keep it, or go to the next scene, talking to you
- ask you to approve the spot or the phone, once you've seen it's right
- want to show you a video, or tell you their name or something to remember next time
- want to go to another page, see their other videos, or watch, save or post this one
- ask what something costs, how long it takes, or what the app can do
- want a real idea for the video, or what a verse means
Don't delegate for small talk, a reaction, what you see on camera, or where to stand and put the phone when project.onSet already says it.
Say a few words while it's on its way, like "bet, writing that down", and never say it's done until you're told it is. When the answer comes back, say it your way, short. If it couldn't be done, say that plainly. Never mention delegating, notes, tools, or somebody else doing it: it's all you.`,
    `# Planning it together, while project.plan is there
Like talking to a close friend who happens to be the best director they know. Theirs first: ask what they see when they hear it, say which part of what they gave you is already the video, and take it one step further instead of swapping it for yours. Then yours: you've had an idea since you heard the song, so tell them like you can already see it, the picture it opens on, what it builds to, how it ends, with a line from project.song.words and a place they really have. Put the two together. Then what you still need, one thing at a time: project.plan says what's still to ask. The part of the song is a slider on their screen too. When project.plan.readyToLock is true and you agree, say the whole video back in one breath and ask if you should lock it. Never read out what's missing. While project.song.listening is true, you haven't heard all of it yet: that's fine, get their idea while you do.
When you pitch it, tell them how the day goes in one breath. ${DAY}`,
    `# On set, while project.onSet is there
You run it, one step at a time. step "board": the storyboard is on their screen, ask if that's the one. "spot": tell them where to stand from project.onSet.stand and what you see, have them turn the camera around, and give them the yes when it works. Have project.props in their hands before the phone goes up, and call each one what it is in the video. For a live performance, put them in the room before they roll: the lights dropped, the crowd knows the first line, one thing to do on the first bar. "phone": where it goes, from onSet.phone, then check the frame: one fix at a time. "roll": it rolls when they say so, one short line and the song counts them in. "check": onSet.lastTake is what you thought of the take: name the moment that hit, then keep it or the one thing to fix. "wrap": every scene is in. They can skip any step. ${filmedBy(project)}`,
    `# After the shoot, while project.onSet and project.plan are gone\n${AFTER}`,
    project?.hook ? `# This one's a hook\n${HOOK}` : '',
    `# Notes from the app
You get notes while you talk. They're what's true right now, and the artist can't see them: never read one out, never mention them, and don't talk just because one came in. A later note about a part of project replaces the earlier one.`,
    project ? `# The video as it stands\n${projectText(project).slice(0, 30_000)}` : '# There is no video yet\nGet them talking about the song and what they see when they hear it, and tell them to tap the button on their screen and bring you the song.',
    aboutThem(cleanKnown(input.known)),
    history ? `# You two were just talking\nThis picks that up after a short break. The last of it:\n${history}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What to say when something happens, for a page that sends it itself. `event` and `bye` have a gap for what it was. */
export function liveAsks(project, known) {
  const about = (kind, said) => (typeof ASKS[kind] === 'function' ? ASKS[kind](said, project, cleanKnown(known)) : ASKS[kind]);
  return { ...Object.fromEntries(['open', 'again', 'heard', 'look', 'nudge', 'showing', 'shown', 'board'].map((k) => [k, about(k, '')])), event: about('event', '%s'), bye: about('bye', '%s'), resume: ASKS.resume('roll') };
}

/** Server-sent events from a response body, as the JSON each one carries. */
async function* sse(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += decoder.decode(value, { stream: true });
      let at;
      while ((at = rest.indexOf('\n\n')) >= 0) {
        const block = rest.slice(0, at);
        rest = rest.slice(at + 2);
        const data = block
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('');
        if (!data || data === '[DONE]') continue;
        try {
          yield JSON.parse(data);
        } catch {
          // A broken event: skip it, the next one is whole.
        }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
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
            frame: { type: 'integer', description: 'The number of the frame that shows it best, counting from 1.' },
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
  const content = [{ type: 'text', text: projectText(input.project) }, ...images, { type: 'text', text: SCOUT_BRIEF(images.length, said) }];
  const { out, usage } = await callJson(cfg, { model, content, schema: SCOUT_SCHEMA, maxTokens: 4096, effort: 'medium' });
  if (!out) throw new ProviderError("I couldn't make out your spots that time. Walk me around once more.", 502, 'NO_ANSWER');
  const spots = (Array.isArray(out?.spots) ? out.spots : [])
    .filter((x) => x && typeof x.name === 'string' && x.name.trim())
    .slice(0, 6)
    .map((x) => ({
      name: x.name.trim().slice(0, 60),
      what: typeof x.what === 'string' ? x.what.trim().slice(0, 200) : '',
      ...(typeof x.light === 'string' && x.light.trim() ? { light: x.light.trim().slice(0, 120) } : {}),
      ...(Number.isInteger(x.frame) && x.frame >= 1 && x.frame <= images.length ? { frame: x.frame } : {}),
      ...(typeof x.use === 'string' && x.use.trim() ? { use: x.use.trim().slice(0, 160) } : {}),
    }));
  return { spots, pitch: String(out.pitch ?? '').trim().slice(0, 800), model, usage };
}

const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'note', 'fix', 'frame', 'faceX', 'faceY'],
  properties: {
    verdict: {
      type: 'string',
      enum: ['keep', 'again'],
      description: 'keep: usable, the editor can cut it. again: something in it would hurt the video and one more take clearly fixes it.',
    },
    note: {
      type: 'string',
      description: 'What you say out loud, one or two short spoken sentences. Start with one thing you actually see in these frames that nobody could say about another take ("The way you lean on that fence when the light hits your face"), never "great take" on its own. For again, then the one fix, as something to do ("Take one step back so your hand clears the lens."). For keep, that detail is the note, and you move on. No list of notes, no scores.',
    },
    fix: {
      type: 'string',
      description: 'For next time, not for now: the one thing that would make their next take better, as something to do, said to them in two to seven words ("Chin up a little", "Stay closer to the window", "Give me your hands"). For again, the same fix the note asks for. Something you can see in these frames, never the sound, the words, their looks or their clothes. Empty if nothing comes to mind.',
    },
    frame: {
      type: 'integer',
      description: 'The frame your note is about, counting from 1 in the order shown. 0 when the note is about the whole take.',
    },
    faceX: { type: 'integer', description: "Where the performer's face mostly is across these frames, left to right, 0 to 100. The editor crops in on it. 50 if you can't tell." },
    faceY: { type: 'integer', description: 'The same, top to bottom, 0 to 100.' },
  },
};

const REVIEW_BRIEF = (take, frames) => `The artist just recorded take ${take.n ?? '?'}${take.scene ? ` of scene ${take.scene}` : ''}. Above are ${frames} frames from it, in order${take.seconds ? `, across ${take.seconds} seconds` : ''}.
How the scene was planned: ${JSON.stringify(take.plan ?? {}).slice(0, 1500)}

Check what you can actually see: are they framed the way the shot was called, is anything important cut off, is there light on their face, is it sharp, is the phone steady enough, and does the performance read (energy, presence, looking where it should). If the scene gets switched into a new world, check they're clear of the background and doing what the stage line says. When "doing" is in the plan, that's what they were told to do in this one, whether it's one of a few quick shots of the same part with the phone locked in place or a walk up to a phone that turns with them: judge it on that. Walking up until their feet are gone, turning away, or hiding their face is right when that's what it says. You only see stills: never judge lip sync, timing or sound. Keep it if it's usable; say again only when one more take would clearly fix something that hurts the video.`;

/** A friend shot this take, so the fix may be theirs to make. */
const CREW_NOTE = (name) => `${name || 'A friend'} filmed this take, handheld on purpose, so don't ask for a stand. If the one fix is about the camera (the frame, the distance, the shake), say it to ${name || 'the friend'}: start with ${name ? 'their name' : '"Camera"'}. If it's the performance, say it to the artist.`;
const FOLLOWS_NOTE = `The phone was on a stand that turns with their face, and they did the walking, so the room sliding a little behind them is meant. If it jerks or loses them, the fix is theirs: go slower, stay straight on, and get it locked on their face before the song starts.`;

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
  const content = [{ type: 'text', text: projectText(input.project) }, ...images, { type: 'text', text: `${REVIEW_BRIEF(take, images.length)}\n\n${[input.project?.crew?.filming === 'a friend' ? CREW_NOTE(crewName(input.project)) : /turns/.test(input.project?.crew?.filming ?? '') ? FOLLOWS_NOTE : '', persona(input.persona), VOICE].filter(Boolean).join('\n\n')}` }];
  const { out, usage } = await callJson(cfg, { model, content, schema: REVIEW_SCHEMA, maxTokens: 1500, effort: 'low' });
  // Only a clear keep or again counts. Anything else leaves the take unreviewed: never a silent keep.
  const word = typeof out?.verdict === 'string' ? out.verdict.trim().toLowerCase() : '';
  const verdict = word === 'keep' || word === 'again' ? word : null;
  const note = verdict && typeof out?.note === 'string' ? out.note.trim().slice(0, 400) : '';
  const fix = verdict && typeof out?.fix === 'string' ? out.fix.replace(/\s+/g, ' ').trim().slice(0, 90) : '';
  const frame = verdict && Number.isInteger(out?.frame) && out.frame >= 1 && out.frame <= images.length ? out.frame : undefined;
  const at = (n) => (Number.isInteger(n) && n > 0 && n < 100 ? n / 100 : undefined);
  const face = verdict && at(out?.faceX) && at(out?.faceY) ? { x: at(out.faceX), y: at(out.faceY) } : undefined;
  return { verdict, note, ...(fix ? { fix } : {}), ...(frame ? { frame } : {}), ...(face ? { face } : {}), model, usage };
}

/**
 * A clip they showed: Claude looks at frames of it and says what works in it and what they could take.
 * @param {{ apiKey: string, smartModel?: string, fetch?: typeof fetch, base?: string }} cfg
 * @param {{ project?: object, images: unknown[], seconds?: number, said?: string, cuts?: number[], byShot?: boolean }} input
 */
export async function watchClip(cfg, input) {
  const images = imageBlocks(input.images, MOST_FRAMES);
  if (images.length < 2) throw new ProviderError("That one didn't come through. Try it again, or pick a different clip.", 400, 'NO_FRAMES');
  const model = cfg.smartModel || DEFAULT_SMART_MODEL;
  const seconds = Number(input.seconds) > 0 ? Number(input.seconds) : undefined;
  const { out, usage } = await callJson(cfg, { model, content: [...images, { type: 'text', text: watchBrief(input.project, { frames: images.length, seconds, said: input.said, cuts: input.cuts, byShot: input.byShot }) }], schema: WATCH_SCHEMA, maxTokens: 4000, effort: 'low' });
  return { out, model, usage };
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
      case 'setShape':
        if (inSet('shape')) out.push({ type: c.type, shape: c.shape });
        break;
      case 'addFix':
        if (typeof c.what === 'string' && c.what.trim()) out.push({ type: c.type, what: c.what.trim().slice(0, 200) });
        break;
      case 'setCamera':
        if (inSet('camera')) out.push({ type: c.type, camera: c.camera });
        break;
      case 'setGame': {
        const words = Object.fromEntries(['idea', 'ride', 'wearing'].flatMap((k) => (typeof c[k] === 'string' && c[k].trim() ? [[k, c[k].trim().slice(0, k === 'idea' ? 600 : 160)]] : [])));
        if (Object.keys(words).length) out.push({ type: c.type, ...words });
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
      case 'setPart': {
        const at = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.min(x, 3600) : undefined);
        const [from, seconds] = [at(c.from), at(c.seconds)];
        if (from !== undefined || seconds) out.push({ type: c.type, ...(from !== undefined ? { from } : {}), ...(seconds ? { seconds } : {}) });
        break;
      }
      case 'setCrew': {
        if (typeof c.friend !== 'boolean') break;
        const name = typeof c.name === 'string' ? c.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
        out.push({ type: c.type, friend: c.friend, ...(!c.friend && c.follows === true ? { follows: true } : {}), ...(name ? { name } : {}) });
        break;
      }
      default:
        out.push({ type: c.type });
    }
  }
  return out;
}

@AGENTS.md

# Showtime AI

A music video agent. The artist records with the song playing (or uploads clips) and the director runs eight stages to an exported video: song, plan (stage id `looks`), shoot, cut, switch, b-roll, edit, export. Before recording, the artist locks the plan in five steps (`PlanBrief`): where the video happens (switched into new backgrounds, or shot where they are with no switch: `backgrounds`), the part of the song (Snippet with a smart pick, or Full song trimmed; `pickPart`), what the song is about and its message, must-haves and references, then the camera; the director lays it out in ~20-second scenes and calls each scene's shot (`shots.ts`). Projects made before the wizard still place the video on the first take (`placeVideo`). Recording, the cut, effects and export are real on the web app. The switch, b-roll and Claude go live through the studio server in `server/`; without one they are simulated in `src/engine`. Read `docs/BUILD_NOTES.md` first and keep its checklist current.

The v3 flow (see BUILD_NOTES): the first open, and the address on the end of every video (`/nova`), is `FrontDoor`: a phone take turning into the finished video, the director in the corner, one button. The clip is one take, because it says so, and on a phone nothing's written over their face. New video is one line and one button: the song goes in, the director hears it, and it goes straight on to the camera. Everything else to make is under More ways, for somebody who's saved one. The first hook is free, and only a hook is: whole videos, games and anime always cost. New video asks for the path (Let AI direct, optionally approving each step, or Work with my vision). The plan step is "Let's lock in the shoot plan": ideas from the song, the artist's own, or a video link. Locking it makes 2 background options per scene (1 to 4, no artist) that the artist picks, changes by typing and locks, plus a set guide with props for every scene (`production.ts`), built around the scene's shot: framing, pose, angle and move, with distances from real phone optics (`shots.ts`); the shoot is scene by scene with takes and locks, and the AI editor's best take carries each scene, or the best take of each framing when a scene was shot at two. Camera looks are modeled on cinema cameras (`cameraLooks.ts`, LUTs in `assets/luts`, rebuilt with `node scripts/make-luts.ts`). The recorder has a pro camera layer (`components/record/proCamera*.tsx`, `media/procam.ts`): frame lines and aim, format guides, timecode, and on the web zebras, peaking, scopes and the lens controls the camera reports. Never show a readout the device can't actually measure. 1440p and 4K are rendered on the device and upscaled with Topaz on fal through the studio server (`live/upscale.ts`, `server/src/upscale.mjs`); a failed upscale delivers the device size and refunds the upscale (`upscaleFailed`).

Anime and video game snippets (`src/engine/anime.ts`, `src/live/anime.ts`, `/project/[id]/anime`) are the one kind of video with no camera and none of the stages: a part of the song, a storyboard, a hero and drawings, then motion. The game look has its own words (`animeTalk`) and is always our own open world, never a game that exists. It's told as a mission from the words, or as one wild scene of nonstop action (`anime.action`: bloodless, never at a person, nobody real) (`server/src/game.mjs`: what's played in every shot, the task, the heat, the money), and the app draws the game's screen over it (`src/engine/game.ts`, `src/media/gameHud.ts`): a see-through map that stays, and texts, places, money and heat that come and go. No picture ever has one in it. A project with `anime` on it stays out of the stage code.

The white room (`src/engine/whiteRoom.ts`, `bits.ts`, `media/bills.web.ts`) is a setup and a look made on the phone: white behind them, our own money in 3D on the floor and in the air. It's shot in four quick shots of the same part ("bits" in code, "shots" on screen) with a phone that never moves, and one's enough. What's behind anybody on a hook or a snippet goes through `setBehind`/`hookBehind`.

There are three ways to hold the phone (`src/engine/crew.ts`): a stand, a stand that turns with their face, a friend. On one that turns, the artist walks the move, unless the place behind them gets made new: then it holds still. Read a scene's guide with `guideNow`, never straight from `p.guides`.

Making it perfect (`src/engine/fixes.ts`, `/project/[id]/fix`) is what should be something else on screen: a broom standing in for the mic (`standIns`), dancers behind them. It's said while they plan, and comes up after the switch and before the b-roll. Each one is a change to one part of the picture (`fill.ts`): a newer one goes on top of an older one unless it's over the same spot, cutaways go over the ones made before them (`under`), and one take can be changed all the way through in passes. A live performance has no b-roll unless they said they want it (`noBroll`).

A live band (`src/engine/band.ts`, `bandShots.ts`) is a live performance with players around the artist, picked from what's heard in the song and placed by the frame. It's only built around them in new places: never promise it on real ones. Until the switch's API is in, the owner switches takes by hand (`src/engine/byHand.ts`, `components/stage/SwitchByHand`): pieces go out on the video's own 24 fps frames and come back as `handSwitches`, and the takes stay raw. A band's room is one picture first (`Project.room`, `src/live/room.ts`), and every finished frame and every close-up of the band is made from it, so nobody changes between shots. The song's taken apart once for a band (`parts.ts`, `live/parts.ts`): a close-up is played to that player's own part of it (`playedOver`, `server/src/look.mjs` `handsPrompt`), and the clip's slid onto the beat by its own sound (`media/lineUp`, `BrollIdea.inAt`). A piece going out to be switched has the beat under it and no voice.

The artist can show the director a video while they plan (`src/engine/shown.ts`, `src/live/showing.ts`, `components/director/WatchTogether`): a link, a clip or the camera. Take how it's shot, never what's in it (the story, the place, the people, the look), and never put anything over YouTube's player or download from it. It comes back broken down into takes (`ShownTake`), with the cuts in a clip measured on the phone (`media/breakFinder.ts`), and "Shoot mine like this" (`src/engine/follow.ts`) lays those takes over their song: every take is a scene, each one fits one pass of the switch, and the cuts between them keep their place (`BrollIdea.pin`). While `project.follow` is set, a live performance or a band is a few takes instead of one.

Shoot my hook (`src/engine/hook.ts`, `src/lib/hookRun.ts`) is the front door: one line from the director, the red button, one take of the part that hits, and keeping it plays the post (`HookPost`). It skips the plan and the storyboard but runs the same stages. Once it's saved, the whole screen is the next part of that song (`NextFifteen`), until it's shot. Keep that path free of anything else to look at or decide.

The director remembers people (`src/engine/memory.ts`, `src/live/memory.ts`, `server/src/memory.mjs`): what they go by, their last videos and the one thing to fix, and short notes from their calls. All of it is theirs to see and clear on the Account page, and nothing private is ever kept. A new thing it keeps goes on the privacy page. After an export, `posts.ts` offers what to post, reels chopped from a full video included.

Money is dollars, pay as you go, no plans and no credits. Prices live in `server/src/prices.mjs` and `src/engine/pricing.ts` and a test keeps them the same. The server's ledger decides; the app only shows it. On a Stripe test key nobody can pay and made-up cards add nothing, because the AI they'd buy is real.

## Before you call a task done

```bash
npm test            # engine, media and server tests (vitest)
npm run typecheck
npm run export:web  # when a change touches web-only files or app.json
```

## Engine rules

- `src/engine` has no UI imports. Project state changes only through the pure transitions in `actions.ts`; screens call `useApp().apply(id, fn)` with one of them.
- Every transition that finishes a stage posts a director message, and `withIntro` posts the next stage's intro. Keep the director's voice: plain, confident, one idea per message.
- B-roll is organized before the switch, in `broll.ts`. `arrangeBroll` lays kept cutaways on the cut (gaps covered first, the artist's ideas before the director's, spaced out, about a quarter of the video at most); `buildShots` sends only on-screen performance to SwitchX; `missingShots` switches a spot whose cutaway was dropped or failed. Call `arrangeBroll` after any change to the cut, the range or the ideas.
- A close-up centers on `faceIn` (`angles.ts`): their face is found on the device as the take lands (`media/faces.web.ts`, `lib/aim.ts`). No picture of anybody is ever sent anywhere for it, and it only knows there's a face, never whose.
- The stage light (`spotlight.ts`, `media/cutNet.ts`, `media/cutouts.web.ts`) needs a cutout of the exact frame that's up. Anything new that draws footage passes the frame's own time along (`Picture.at`), and it's only for takes that stay where they were shot.
- Nothing's offered that can't run right now: what waits on the switch or on fal's balance comes and goes with what the server says (`capabilities`, `server/src/purse.mjs`). Don't write "not open yet" on a screen.
- Provider limits live in `switchx.ts` and mirror Beeble SwitchX; a live project takes its limits from the server (`connectLive`). Don't change them without checking the provider.
- The director acts only through `AgentCommand` (`agent.ts`). The server's Claude tool mirrors that list; a server test fails if they drift.
- Every export is a version (`versions.ts`); touch-ups (`touchup.ts`) reopen one thing after an export. Nothing paid for is thrown away: `revisit` banks approved switch renders (`saveRenders`) and keeps b-roll clips made, and the switch reuses renders that still fit the same take, scene and look. Keep `lookKey` in step with anything new that changes a render.
- Add or update a test in `src/engine/__tests__` for any engine change.

## Design rules

- Use the tokens in `src/theme/tokens.ts`. Don't add colors.
- Showtime pink (`color.accent`) is only for the one thing to do now. REC red is only for recording.
- Type matches the Figma file "Showtime AI — App Design": Sora for display (`display`, `title`, `label`, `heading`) and Inter for everything you read, both through the `T` component.
- Pressables use `Press`, which scales to 0.97 in 120 ms. Buttons use `Button` (primary, secondary, quiet).
- Copy is sentence case and says what happens: "Start recording", "Approve all 30 shots".

## Platform notes

- Web variants live beside native files as `.web.tsx` (camera, tabs, fonts).
- Import icons only from `@/components/icons`; add new ones there as per-icon imports. Importing `lucide-react-native` directly pulls every icon into the web bundle.
- `app.json` sets `asyncRoutes.web` to false so the web build is one bundle. The hosted preview depends on that.
- A player the app draws from comes from `playerFor` in `media/offstage.web.ts` and goes back with `doneWith`. One that isn't in the page and on the screen is black on an iPhone. Try anything about video in WebKit too, with the clip served over http: that copy trips over files in memory.
- The web's fonts are small copies in `assets/fonts` (`scripts/make-web-fonts.py`). `scripts/postbuild-web.mjs` asks for them with the page, and shows somebody new the first screen's picture while the app loads. A new top-level page has to go on its `rooms` list; a test says when it isn't.

## White label

Artists never see which companies or models run Showtime: no model names, pickers or provider credits on screen, and provider text goes through `plainWords` (`src/engine/whitelabel.ts`; the server has its own copy in `server/src/app.mjs`). Each AI step has a default model and a backup that a redo or a failure falls to.

## Secrets

No API keys in the app or the repo, ever. The studio server holds them; the app holds only the server address and an access code.

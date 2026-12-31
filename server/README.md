# Studio server

Holds the provider keys and runs the AI steps for the app. The app only ever knows this server's address and an access code.

## Put it online with Vercel

1. Go to vercel.com and sign in with GitHub.
2. Add New, Project, then import `showtime-ai`.
3. Open Environment Variables and add the keys below.
4. Deploy. The address Vercel gives you is the web app with the AI turned on; the server answers under `/api`.

| Name | What it is | Needed |
| --- | --- | --- |
| `BEEBLE_API_KEY` | Beeble key. Runs the switch. | When the switch opens |
| `SWITCH` | `on` opens the switch. Until then every video is shot where the artist is and nothing about the switch can be charged. | When Beeble's API is ready |
| `SWITCH_WHEN` | When it opens, in the words artists read. Defaults to `early January`. | Optional |
| `OWNER_EMAILS` | Your sign-in email (or several, with commas). Signed in with it you are the owner: nothing is charged, and Account has the studio checkup. | Yes |
| `SHOWTIME_APP_KEY` | An access code you make up, for testers. Whoever types it under Account is never charged. | Yes |
| `ANTHROPIC_API_KEY` | Claude key. Claude is the director's brain: chat, the plan, the walkaround and the take checks. | For the director |
| `ANAM_API_KEY` | Anam key. The director's face and voice on a live call, the lineup artists pick from, and the faces and voices they make their own from. Brain stays Claude. | For the talking director |
| `FAL_KEY` | fal key. B-roll on Muse Video 2, sound effects on cutaways, change any part, anime and video game drawings and motion, the Topaz upscale for 1440p and 4K, and hearing songs once Google's free asks for the day are used up. With money on it, this and `ANTHROPIC_API_KEY` are enough for everything but the director's face and the switch. | For b-roll, sound, changes, anime and 1440p/4K |
| `GEMINI_API_KEY` | Google key. Option 1 backgrounds (Nano Banana), switch previews, the song read, watching the video an artist shows their director, anime drawings (and the backup for video game pictures), and Omni as the b-roll backup. | For backgrounds, previews and anime |
| `OPENAI_API_KEY` | OpenAI key. Option 2 backgrounds (GPT Image Sunburst), video game pictures, and the backup for previews and anime drawings. | For backgrounds and video games |
| `CLAUDE_SMART_MODEL` | The model for the plan, the walkaround and take checks. Defaults to `claude-opus-5-6`. | Optional |
| `OPENAI_LIVE_KEY` | Nova's voice that listens and talks at once ([platform.openai.com](https://platform.openai.com/api-keys)). Only the owner gets it while it's tried out. Without it, `OPENAI_API_KEY` is used; with neither, she talks the way the others do. | Optional |
| `LIVE_CAST` | Which directors have that voice, by id, with commas. `nova` unless it's set. | Optional |
| `CLAUDE_VOICE_MODEL` | The model that talks on a call. Defaults to `claude-sonnet-5-5`, which can answer without thinking first. If it's refused, `CLAUDE_MODEL` answers. | Optional |
| `DIRECTOR_CAST` | Leave it out and the lineup is Showtime's own eight directors (`src/directors.mjs`), after any you built and named yourself on your Anam account. To change what one of ours wears, make an avatar on that account and name it after them (`Sol`, `Rafa`): the lineup picks it up within half an hour, with no deploy. To pick everyone by hand, a JSON list of persona ids (`["persona-uuid"]`) or of `{"name":"Dre","avatarId":"…","voiceId":"…"}`. Each of those can carry `personality` (`hype`, `blunt`, `funny`, `wild`, `cool`, `vision`, `coach` or `dayone`), or its own `brief` (how they talk) and `line` (the one under their face). | Optional |
| `FACE_MINUTES`, `FACE_MINUTES_FREE` | Minutes a day an artist can be on a call: after paying (40) and before (8). The owner has no limit. | Optional |
| `FACE_MINUTES_START`, `FACE_MINUTES_PER_USD` | Call minutes an account gets in all: 3 to start, once, and 1 more for each dollar it has paid. The paywall says these two (`src/engine/pricing.ts`). | Optional |
| `SPEND_TALK_USD` | What the director can cost us in talking, per account, before it has paid anything: $1.50. Each payment adds 22% of itself. | Optional |
| `SPEND_STUDIO_DAY_USD` | The most the whole studio spends on AI in a day, in dollars, before it says it's full: 60, plus 60% of what was sold that day. | Optional |
| `SPEND_FREE_DAY_USD` | The part of it for everybody who hasn't paid yet, all together: 15, plus 20% of what was sold that day. That's the most a day of free signups can cost with no sales, so raise it on purpose, for a launch. | Optional |
| `SPEND_GUEST_DAY_USD` | The most spent in a day on people who haven't signed in, in dollars, out of what a day has for people who haven't paid: 4. It's only the words of a hook (`/v1/song/words`), about seven cents each and 12 a day from one place, so $4 is close to sixty hooks: raise it before you promote it. | Optional |
| `SPEND_DAY_USD`, `SPEND_DAY_FREE_USD` | The same for one artist a day: after paying (15) and before (3), plus 60% of what they paid that day. | Optional |
| `SPEND_PROJECT_FREE_USD` | The most the free first hook can cost: $1.50. What a paid one can cost is `MAKING` in `src/prices.mjs`: $3 for a hook, $7.25 for a whole video, $3.60 for 15 seconds of anime or game and $6.20 for 30, and $9.50 a minute in new places on top of the switch. `prices.test.mjs` proves no sale loses money at that. | Optional |
| `ANAM_CALL_MINUTES` | The most one call can run on your Anam plan. Leave it out: a plan with one line at a time is taken as 3 minutes (Free), anything bigger as 10. Set 5 on Starter. | Optional |
| `ANAM_AVATAR_MODEL` | Defaults to `cara-4.1-express` where the persona has it. | Optional |
| `FAL_MUSE_MODEL`, `FAL_SFX_MODEL`, `FAL_FILL_MODEL`, `FAL_SPLIT_MODEL` | Override the b-roll (`meta/muse-video-2/text-to-video`), sound (`mirelo-ai/sfx2.0/video-to-audio`), change-any-part (`fal-ai/wan-vace-14b/inpainting`) and song-taken-apart (`fal-ai/demucs`) endpoints. | Optional |
| `FAL_ANIME_MODEL`, `FAL_ANIME_BACKUP_MODEL` | What brings a drawing to life (`fal-ai/kling-video/v4/image-to-video`, $0.157 a second) and the other one (`meta/muse-video-2/image-to-video`, $0.08 a second). An anime starts with the first, a video game with the second, and each takes over when the other can't. `kling/v4/flash/image-to-video` takes the same request as the first for $0.094 a second. | Optional |
| `FAL_WORDS_MODEL` | One of the two that hear a hook's words, next to Google (`fal-ai/elevenlabs/speech-to-text/scribe-v2`, $0.008 a minute). See The words of a hook. | Optional |
| `CLAUDE_WORDS_MODEL` | Who works out what was really said when the two of them heard it differently. Defaults to `claude-opus-5-6`. | Optional |
| `OPENAI_DRAW_MODEL`, `OPENAI_DRAW_QUALITY`, `GEMINI_DRAW_MODEL` | Who paints the pictures made from other pictures: `gpt-image-2.6-sunburst` first (the hero at `xhigh`, about 12 cents, and every shot at `high`, about half of that), then `gemini-nano-banana-3` (about 4 cents), which goes first on a redo. | Optional |
| `FREE_FIRST_VIDEO` | `off` turns off the free first hook. On by default. | Optional |
| `SWITCHX_VERSION` | Force a version: `switchx-3.0`, `switchx-2.0` or `public`. | Optional |
| `CLAUDE_MODEL` | Defaults to `claude-sonnet-5-6`. | Optional |
| `FAL_UPSCALE_MODEL` | The clean upscale. Defaults to `fal-ai/topaz/upscale/video` (Topaz Proteus). | Optional |
| `FAL_UPSCALE_DETAIL_MODEL` | The max-detail upscale. Defaults to `topaz/upscale/video/generative` (Topaz Starlight). | Optional |
| `DATABASE_URL` | Neon Postgres (Vercel, Storage, Neon). Turns on accounts and balances on the server; the tables make themselves. | For accounts |
| `STRIPE_SECRET_KEY` | Stripe secret key (Developers, API keys). On `sk_test_...` nobody can pay: made-up cards work on a test key and the AI they'd buy is real. `sk_live_...` opens it. | For payments |
| `STRIPE_WEBHOOK_SECRET` | The `whsec_` signing secret of the Stripe webhook to `https://<your domain>/api/v1/stripe/webhook`. Live mode has its own. | For payments |
| `STRIPE_TEST` | `open` lets a test key's made-up cards add real balance. For a copy of the studio you're trying out, never the site artists use. | Optional |
| `RESEND_API_KEY`, `EMAIL_FROM` | Resend key and the sender, like `Showtime AI <hello@showtimeai.app>`. Email sign-in links. | For email sign-in |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID. Not a secret. On that client, `https://www.showtimeai.app` goes under Authorized JavaScript origins, and `https://www.showtimeai.app/api/v1/auth/google/return` under Authorized redirect URIs: phones can't sign in reliably without the second one. | For Google sign-in |
| `APP_URL` | Where sign-in links and Stripe send people back. Defaults to `https://www.showtimeai.app`. | Optional |

Never paste a key into chat or commit one. They live only in the host's settings.

## Accounts and payments

With `DATABASE_URL` set, artists sign in (email link or Google) and their balance, in dollars, lives on the server. There's no plan and nothing renews: Stripe Checkout takes the exact amount ($5 to $500), or three hooks for $24, $55 to spend for $50, or $120 for $100. Every price is in `server/src/prices.mjs` (the app shows the same from `src/engine/pricing.ts`; `prices.test.mjs` fails if they differ), sent as inline prices, so nothing is set up by hand in Stripe. A confirmed payment is the only thing that adds to a balance, and a refund takes it back. The first hook is free, for as long as it's a hook. After that a hook is $9 and a full video $17, charged when it's saved; an anime or a game is $6 for 15 seconds and $10 for 30, charged with its first drawing; new places are $39 a minute, charged when the plan locks. A video that grows pays the difference, and touch-ups are free. The owner and anyone with the access code are never charged.

Stripe setup, once:
1. Developers, Webhooks, Add endpoint: `https://www.showtimeai.app/api/v1/stripe/webhook`. Keep the `www`: the bare domain redirects, and Stripe doesn't follow redirects.
2. Events to send: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`.
3. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

Going live, once Stripe says the account can take payments: make that same webhook again in live mode (test mode's doesn't come along), put the live key and the live signing secret on the host in place of the test ones, redeploy, and run the Studio checkup on the Account page. It says Live only when the key is live and Stripe is set to tell the studio about payments and refunds. Then buy one hook with a real card and refund it. Artists who tried checkout in test mode start over as new Stripe customers by themselves.

## The words of a hook

`POST /v1/song/words` takes a WAV of the part being shot, with a few seconds on each side of it (`from` and `to` say where the part is in it, in seconds) and the song's title in the `x-showtime-song` header. Three of them hear it at once: Google's Flash with the voice pulled forward, `gemini-3.5-transcribe`, and Scribe, both with the title to listen for. Anybody that fails or drags is followed by the next one.

Nobody who hears words can be trusted with when they're said, so the times come from the sound itself (`src/align.mjs`): a small speech model that runs in the function (`models/ears.onnx`, 16 MB, about three seconds of work for half a minute) lays every word over it. The hearing that fits the sound best is the one to go by. Claude settles what was said from all of them, the title and the rhymes; a line that ends up nothing like the sound goes back to what was heard. Only the words of the part come back, each with its own time (`at`). `again=1` starts with Scribe. Without `ANTHROPIC_API_KEY` the best hearing goes back as it is, and where the model can't run the times are the listeners' own, spread out when nobody could have said it that fast.

`vercel.json` says which files the function needs for it (`includeFiles`).

`POST /v1/song/read` takes the whole song in the request (`audio/wav`, 4.4 MB at most) and goes over its words the same way, or an `audioUrl` in storage, where the times are the listener's own.

## When fal runs out of money

fal locks an account with no balance. The first request it turns away for that is written down (`flags` in the database), and everything that only runs there is no longer offered: sound effects, change any part, 1440p and 4K, anime and video games. B-roll goes to Google. The first job it takes again clears it, and the words of every new hook ask it, so topping up is all there is to do. If there's no database it's remembered until the server restarts.

## Which SwitchX runs

The server asks Beeble what the key can do. If the account has SwitchX 3.0 on the Product API, shots are up to 360 frames (15 seconds at 24 fps) with up to four reference images. If not, it uses the public SwitchX API: 240 frames (10 seconds) and one reference. The app cuts its shots to whichever limit the server reports.

## Anime snippets

On when `ANTHROPIC_API_KEY` and `FAL_KEY` are set and there's money on fal (`anime` in the capabilities and in `/v1/account/options`). The drawings are made on Google's and OpenAI's own keys when those can pay, on fal by the same two painters when they can't, and by Muse Image 2 (a cent each) when both are full (`src/falpaint.mjs`).

- `POST /v1/anime/board` writes the storyboard, or one shot of it again with `change`. Nothing is charged. Before paying, 8 a day. For a video game (`style: "game"`, with the `city` they picked and the `ride` they drive) every shot comes with `play`: what's played (`mode`), the `task` on the screen, the `heat` and the `cash`. With `action` (`chase`, `shootout`, `rampage`, `getaway`, `race`, `roofs`, `air` or `any`) it's one wild scene start to finish instead of the words.
- `POST /v1/anime/draw` draws the hero (`what: "hero"`) or a shot (`what: "shot"`, with the hero's picture). In a game, `mode` puts the camera where a game has it, here and in the next one. The first drawing of a video takes its price: $6, or $10 for 30 seconds (`x-showtime-kind: anime30`).
- `POST /v1/anime/move` starts a drawing moving and answers with a job id, read at `GET /v1/broll/:id` like a cutaway.

Each request carries a `jobId`. Asked for twice by the same name, it's done and paid for once. A video game costs the studio about $2.80 for 15 seconds and $5.40 for 30, an anime about $3.10 and $6.20, so `SPEND_STUDIO_DAY_USD` (60) is ten to twenty a day: raise it before you promote it.

`style: "game"` is the open world video game look: the same three steps and the same price, with a game director, a character model sheet and game motion in place of the drawn ones. It never uses a game that exists.

## Showing the director a video

`POST /v1/director/watch` takes a YouTube link (`url`), a clip in storage (`clipUrl`, with its `mime` and `seconds`, and `filmed` when it's off another screen) or stills of one (`images`, two for each moment, with `seconds`), the `project`, and what the artist said about it (`said`). `POST /v1/director/watch/upload` hands out the slot the clip goes to; storage lets go of it within the hour. `cuts` is where the app measured it to cut, and `byShot` says the stills are how each shot starts and ends. It answers with what's in it (`saw`), why it works (`hits`), up to four things to take from it (`picks`) and how it's shot, a take at a time (`takes`: who it's on, how long, how close it starts and ends, the move, and what to tell whoever holds the phone). A link is watched by address and never downloaded. Both are watched with `FAL_KEY` first and `GEMINI_API_KEY` behind it, and either one is enough; stills need `ANTHROPIC_API_KEY`. Other sites' links come back as a 415 (`CANT_WATCH`) that says to save the video and pick it. It comes out of the artist's talking money, not a video.

## Switching by hand

`POST /v1/look` is for the owner only, until the switch runs from here. With `what: "room"` it takes the place in words (`words`) and answers with a picture of it, the band in it and nobody at the mic. Otherwise it takes a frame of a take (`photo`), the words, what they hold (`held`: `mic`, `standIn` or `nothing`), the shape (`aspect`) and that picture of the room when there is one (`room`), and answers with the frame finished: the artist as they were, the new place, band and light around them. It needs `FAL_KEY` (or `GEMINI_API_KEY` or `OPENAI_API_KEY`) and costs about 12 cents.

`POST /v1/broll` takes `played` for a close-up of somebody in the band: the picture of their `room`, that part of the song in storage (`audioUrl`), its `bpm` and where the `beats` fall. The clip comes back playing along, with the song on it, at 10 cents a second. `redo: true` starts with the other one of the two.

`POST /v1/song/split` takes a stretch of the song apart: `audioUrl` (in storage) and its `seconds`. `GET /v1/song/split/:id` says where that stands, and once it's done has a link for each part (`parts`: `drums`, `bass`, `other`, `vocals`), WAVs lined up with what went in. It needs `FAL_KEY` and costs $0.0007 a second. Every player in a close-up gets their own part, and what goes out to be switched by hand has the beat under it with nobody on it.

The song read names the players a live band would need for the song (`band`), loudest first.

## 1440p and 4K

The app renders the video on the device at up to 1080p, then sends the file straight to fal storage (a signed upload, so big files never pass through this server). The server asks Topaz on fal to upscale it, and the app downloads the result and keeps the original audio. Two looks: Proteus (clean, true to the footage) and Starlight (rebuilds fine detail, costs more on fal). It's billed by the second of finished video, so credits go by the minute: 1 covers ten finished minutes, and max detail takes 1 more for every three. The server reads the length from the file itself, checks it again on what comes back, and takes at most ten minutes a file. `DELETE /v1/upscale/:id` stops one: if it hadn't started, its credit comes back. Without `FAL_KEY`, 1440p and 4K can't be picked in the app.

## Check your keys

On the live site, sign in with an email in `OWNER_EMAILS` and run the studio checkup under Account. It makes one small real call to every service and says which work, which need a card and where to add it (about 20 cents a run).

Before that, from a terminal:

```bash
BEEBLE_API_KEY=... ANTHROPIC_API_KEY=... FAL_KEY=... npm run server:doctor
```

It starts no paid job. It prints which SwitchX the key can run and, for 3.0, the input fields Beeble lists for it.

## Other hosts

- Node: `npm run server` (port 8787, or `PORT`).
- Cloudflare Workers: `npx wrangler deploy` with `wrangler.jsonc`, keys as secrets.

Then type the server's address and access code into the app under Account, Studio server.

## Not checked against a live key yet

The request shapes follow Beeble's, fal's and Anthropic's published API docs and pass tests against stand-in providers, including a full browser run. The first run with real keys is the real check, most of all the SwitchX 3.0 input fields, which Beeble only shows to keys that have 3.0. `npm run server:doctor` prints them.

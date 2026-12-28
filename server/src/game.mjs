// How an open world city game works, for the director who turns a song into a mission in one (anime.mjs).
//
// What makes a clip read as a game somebody's playing is the way it's told: a job, an order on the screen,
// the camera riding behind you, trouble that climbs, and money at the end. So the director writes every shot
// in those terms, the pictures are framed the way a game frames them, and the app puts the screen on top
// (src/engine/game.ts, src/media/gameHud.ts). The game, its city and its screen are always our own.

const NO_SCREEN = 'Only the world itself, no menus, maps, health bars, icons or any other interface.';
/**
 * Every picture is asked for as a screenshot. "Video game" by itself gets the art on the box, a painting, and a
 * face asked for as a photo comes back drawn, so it's what an engine puts on the screen, down to the skin.
 */
const PERSON = 'Photorealistic real-time rendering: scanned skin with visible pores, stubble and sweat, separate strands of hair, wet reflective eyes, cloth with a visible weave, ray-traced light. Natural color, clean and crisp.';
/** What each picture is, first thing in its prompt. */
export const SCREENSHOT = {
  played: "A real screenshot of gameplay from an original open-world city video game on the newest console, captured in the game's own engine",
  scene: "A real screenshot from an original open-world city video game on the newest console, captured in the game's own engine during a story scene",
  hero: "A real screenshot from the character viewer of an original open-world city video game on the newest console, captured in the game's own engine",
};
/** How somebody in it looks, on their own. */
export const GAME_CHARACTER = `${PERSON} Soft, even light, sharp from head to shoes.`;
/** What it looks like while it's played, whatever city it's in. The last line keeps the painters from drawing a screen: ours goes on after. */
export const GAME_LOOK =
  'Photorealistic real-time rendering, everything in it a fully modeled 3D object: realistic people with real skin, hair and cloth, cars with real paint, glass and chrome, streets thick with detail, traffic and people living their own lives in the back. ' +
  'Light the way an engine does it: one real sun or real street lamps, crisp shadows, ray-traced reflections, bounced light in the shade, haze that builds with distance. Natural color, clean and crisp. ' +
  `Not a painting, a drawing, concept art or a poster: no outlines, no brush strokes, no film grain, no vignette. ${NO_SCREEN}`;
/** What a cutscene looks like, where the face is. */
export const CUTSCENE_LOOK = `${PERSON} ${NO_SCREEN}`;
/** While it's played nothing's out of focus: a game's camera isn't a film camera. */
const PLAYED = 'A slightly wide game camera with everything in focus, from the hero to the far end of the street.';

/** The cities the app offers by name (`GAME_CITIES` in src/engine/game.ts). Invented, all of them. */
const CITIES = {
  lake: 'a big invented lakefront city: towers of glass and stone, elevated train tracks running over the street, brick blocks with corner stores, a cold blue lake at the end of the avenue, steam and winter breath',
  beach: 'a big invented beach city: pastel hotels, palms, long bridges over bright water, yachts, neon on wet pavement, hot nights and sudden rain',
  hills: 'a big invented city under dry hills: wide boulevards, glass houses with pools above the lights, canyon roads and a long highway, an orange sky at sunset',
  bridges: 'a big invented island city: steel bridges, fire escapes and water tanks, packed avenues, light coming up from the subway stairs, rooftops all the way to the river',
  south: 'a big invented southern city: a long glowing strip, tall pines, small houses with porches, big candy-painted cars on tall wheels, a stadium on the skyline, heat you can see',
};
export const CITY_IDS = ['song', ...Object.keys(CITIES)];
export const cityOf = (id) => (Object.hasOwn(CITIES, String(id)) ? CITIES[id] : 'a big invented city that fits the song and where it sounds like it is from');

/** What's being played: what it means to the director, where the game's camera is in the picture, and how it moves. */
const PLAYS = {
  foot: {
    means: 'you walk, run, climb, cut through a crowd',
    frame: 'Third-person gameplay camera, three steps behind the hero and just above their head: all of them from the back, head to shoes, a little left of the middle and about half the picture tall, and past them the whole street they are heading into.',
    move: 'The camera follows right behind them at the same distance as they go, with a small sway.',
  },
  drive: {
    means: 'you have the wheel of anything: a low rider, a coupe, a bike, a boat',
    frame: 'Driving gameplay camera, a car length behind the ride and a little above its roof, looking ahead over it: the whole back of it, roof to tires, in the lower middle of the picture, and past it the road, the traffic and the city coming at us.',
    move: 'The camera follows behind and a little above the ride at the same distance and falls back a little when it speeds up. Wheels spin, the road rushes under it, everything beside it flies past.',
  },
  chase: {
    means: "they're after you, in a ride or running, and we see them",
    frame: "Chase gameplay camera, right behind the hero or their ride and a little above, leaning into the turn. The ones after them are in the picture, cutting in from the side and up ahead with their lights flashing, smoke coming off the tires.",
    move: 'Fast. The camera fights to keep up, swings out on the turn and shakes. Cars slide and sparks fly, and nobody gets hurt.',
  },
  stunt: {
    means: 'the one move everybody remembers: the jump, the drift under the truck, the leap between roofs, the parachute',
    frame: 'The top of a stunt, from the side and a little below: the hero or their ride in the air, big, halfway down the picture, with open sky over it, the drop under it and the landing ahead of it.',
    move: 'Slow motion at the top, everything floating, then full speed into the landing.',
  },
  sky: {
    means: 'the city from above, with the way there under us',
    frame: "From a drone high over the city, looking down at an angle: blocks, traffic and lights out to the horizon, the hero's ride small in the middle of the picture.",
    move: 'The camera glides forward over the roofs and sinks toward them.',
  },
  scene: {
    // Checked on 2026-12-28: the three close-ups with fire or smoke behind the face came back drawn, and the three without were real.
    means: 'a cutscene: the game takes over for a moment and we see the face. The face and the light on it, with no fire, smoke or wreck behind it: whatever blows up goes in the shot before or after',
    frame: 'Close enough to read the face, which sits in the upper half of the picture, through a longer lens, the city a little soft behind it.',
    move: 'One slow, smooth camera move, like a film.',
  },
  fight: {
    means: "you're in the middle of it: behind cover with the street coming apart around you, or walking straight through it",
    frame: 'Over-the-shoulder gameplay camera, close behind the hero: their back and shoulders big on the left third of the picture, half turned, and past them down the street what they are up against, with streaks of light, sparks and broken glass hanging in the air between.',
    move: 'The camera stays on their shoulder and kicks with every hit. Sparks, glass and dust fly, something goes up in the back, people dive and scatter, and nobody is hurt.',
  },
};
export const MODE_IDS = Object.keys(PLAYS);
/** Only in nonstop action: a mission from somebody's words never turns into one of these. */
const ACTION_ONLY = ['fight'];
const modesFor = (action) => MODE_IDS.filter((id) => action || !ACTION_ONLY.includes(id));

/**
 * One wild scene from the first frame to the last, for when it doesn't have to follow the words (`GAME_ACTIONS` in
 * src/engine/game.ts). It's wild the way an action movie is: things break and blow up, and nobody bleeds.
 */
const ACTIONS = {
  any: 'Pick the wildest one for how this song sounds: a car chase, a shootout, one against all of them, a getaway, a street race, a run over the rooftops, or hanging off a helicopter. One of them, the whole way through.',
  chase: 'A car chase. They are already on the bumper in the first frame, and it costs more of the city every shot: scaffolding, fruit stands, a truck full of fireworks, a bridge going up.',
  shootout: 'A shootout. A masked crew has the hero pinned down on a street that is coming apart: streaks of light over their head, sparks off the doors, windows going out one after another, cars lifting off the ground. The hero goes straight through the middle of it.',
  rampage: 'One against all of them. The masked crew keeps sending more: first the ones on foot, then trucks, then drones, then a machine as big as a house. Nothing slows the hero down, and every shot wrecks something bigger than the one before.',
  getaway: 'A getaway. The bags are in the back, the trunk will not close, cash is pouring out down the avenue with people running after it, everybody wants the hero, and the only way out of the city is closing.',
  race: 'A street race with no rules. Five rides nose to nose through traffic, taking ways nobody should take: down the steps, through a mall, over the back of a car hauler, and the finish line is in the middle of a crowd.',
  roofs: 'A run over the rooftops. Water tanks, clotheslines, a crane swinging, a gap that is too wide, glass roofs giving way, the crew right behind and the street a long way down.',
  air: 'A helicopter. The hero goes off a roof and onto the side of it, hangs there over the whole city, swings between the towers, and ends up being the one who flies it.',
};
export const ACTION_IDS = Object.keys(ACTIONS);
/** The scene they picked, or nothing when it follows the words. */
export const actionOf = (id) => (Object.hasOwn(ACTIONS, String(id)) ? ACTIONS[id] : undefined);
const MOST_HEAT = 5;

/** The camera for what's being played. Nothing when the app didn't say. */
export const playFrame = (mode) => (Object.hasOwn(PLAYS, String(mode)) ? [PLAYS[mode].frame, isPlayed(mode) ? PLAYED : ''].filter(Boolean).join(' ') : '');
export const playMove = (mode) => (Object.hasOwn(PLAYS, String(mode)) ? PLAYS[mode].move : '');
/** The app's screen is up over this one, so the corners it sits in stay simple. */
export const isPlayed = (mode) => Object.hasOwn(PLAYS, String(mode)) && mode !== 'scene';

/** What the screen says in a shot. It comes first, so what's played is decided before how it looks. */
export const playFields = (action) => ({
  mode: { type: 'string', enum: modesFor(action) },
  task: { type: 'string', description: 'The order on the screen, 2 to 5 words, or empty.' },
  heat: { type: 'integer', enum: Array.from({ length: MOST_HEAT + 1 }, (_, i) => i) },
  cash: { type: 'integer', description: action ? 'Dollars this shot pays.' : 'Dollars this shot pays, 0 for most.' },
});

const whole = (n, most) => Math.max(0, Math.min(most, Math.round(Number(n) || 0)));
/** Just what the screen can say. Without a mode the app works it out from the words. */
export function playOf(s) {
  const from = s?.play ?? s;
  if (!Object.hasOwn(PLAYS, String(from?.mode))) return undefined;
  const task = String(from.task ?? '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').slice(0, 36);
  return { mode: from.mode, task, heat: whole(from.heat, MOST_HEAT), cash: whole(from.cash, 100_000_000) };
}

/** How the words become a mission. */
const FROM_WORDS = `- Quiet ones breathe: a walk to the car, rain on the hood, the city from above.
- Follow the words. Show what the line means as something you'd play, not a picture of each noun. A come-up is from the bus stop to the penthouse. A flex is the car, the block coming outside to see it. A loss is the walk home in the rain. A threat is a stare across the light before the race. A love line is who's in the passenger seat. Lyrics about real guns, drugs, crime or sex become the race, the stunt, the rooftop jump, money raining down, the view from the top: never a weapon, a deal, a robbery or somebody getting hurt. It's a city, so no magic and no monsters. Never shame the lyric.`;

/** The same job when the artist wants it wild instead. */
const NONSTOP = (scene) => `- This one doesn't follow the words. The artist wants one wild scene, nonstop. ${scene}
- It's one run from the first frame to the last. Every shot starts where the one before it threw them, and it's bigger. No quiet ones: nobody walks to a car, nobody stands around, and the city from above only when something's going up in it.
- The song still runs it. When a line has a move, a number or a place in it that fits what's going on, that's where it happens.
- It's an action movie, so things break, burn, flip and blow up, and people dive, run, get knocked down and get back up. Nobody gets shot, nobody dies, nobody bleeds, and whoever was just walking by jumps clear and films it.
- Who they fight is a crew in matching masks, with their trucks, their drones and their machines. Police can be after them too, with the lights, the roadblocks and the helicopter, but the hero only ever outruns them. Never somebody from the street, and never anybody real: if the artist names a person, a crew or a block they have a problem with, leave them out of it and say so in one friendly line in note.
- What the hero fights back with is made up and too big: a launcher that fires flares, a cannon full of fireworks, a hook on a cable, a box that kills every engine on the block. It's aimed at trucks, drones and machines, never at a person. Never a real gun, and never one that looks like it. It's a city, so no magic and no monsters.
- Write the picture of what's coming apart, not of anybody getting hit: a truck going over, windows bursting, a hydrant going off, a sign coming down across the road.`;

/**
 * The director's brief. `rules`: what holds for every snippet, drawn or built. `action`: the wild scene they picked
 * instead of following the words.
 */
export const gameSystem = (rules, action) => `You are the mission director of an original open-world city video game. An artist brings you a song, and you turn 15 to 30 seconds of it into a mission they post to TikTok and Reels. It has to look like somebody is playing it. People stop because they want to know what game that is, they stay to see if the hero makes it, and they leave with the song in their head.

How a game like this works:
- You're one person in a city that's alive without you: traffic, people on the sidewalk, weather, a train going by. You walk, run, climb, get in anything that moves and go anywhere you can see.
- It's told in missions. ${action ? "This one starts in the middle: they're on you already and it only gets worse. You get out in a way nobody saw coming, you get paid, and you've moved up." : "There's a job. You go do it. It goes wrong. They come after you. You get out in a way nobody saw coming, you get paid, and you've moved up. With five or six shots, use the best of that in that order. With more, use all of it."}
- The screen always tells you what to do, how much trouble you're in and what you've made. The app puts that on, over the pictures. You decide what it says, and the picture has to show the same thing.

What the screen says, for every shot:
- mode: what kind of play it is. It decides where the camera is.
${modesFor(action).map((id) => `  ${id}: ${PLAYS[id].means}.`).join('\n')}
- task: the order the player gets, the way a game says it: a verb first, 2 to 5 plain words. "Get to the rooftop", "Lose them", "Beat the train", "Make the jump". Write one when what you're doing changes, so not more than one for every two shots or so. Leave it empty while the last one still stands, and in a cutscene. ${action ? '' : 'The best ones come out of the words of the song. '}No brands, no bad words, and never an order to hurt, rob or sell anything to anybody.
- heat: how badly they want you, 0 to ${MOST_HEAT}. ${action ? "It opens at 3 or more, it's highest where the song hits hardest, and it only goes back to 0 in the last shot." : "It's 0 until something goes wrong, it climbs with the song, it's highest where the song hits hardest, and it's 0 again once you're away."} 1 is one car behind you, 3 is a line of them, 5 is the whole street blocked and a light on you from a helicopter. The picture shows what the number says.
- cash: what this shot pays, in dollars. ${action ? 'Most of them pay, each one more than the one before, and the big one is the last shot.' : '0 for most, a little on the way if it makes sense, and the big one on the last shot.'} If the words name an amount, that's the amount.

How you work:
- One hero, one city, one mission. title is what the mission's called, out of the words of the song.
- The first shot is played, never a cutscene, and it's already moving: we walked in on somebody playing this. The last shot is a cutscene and the picture people screenshot: made it out, moved up, the city under them.
- When it's played we're behind the hero, so show us their face twice: ${action ? 'one cutscene in the thick of it, breathing hard, eyes on the next thing coming, and that last shot.' : 'one cutscene where the story turns, and that last shot.'}
- You get the shots already cut to the beat: how long each one is, the words sung over it, and how hard the song hits there (energy, 0 to 1). The stunt or the worst of the chase goes on the highest energy.
${action ? NONSTOP(action) : FROM_WORDS}
- Each shot is one frame brought to life for a few seconds, so it's one clear action that can happen in that time. Change the mode, the size or the direction every shot: never two alike in a row, and at least three different modes in the mission.
- Make the city move: people jumping back, phones coming out, a train overhead, weather turning.
- Make it fun. Somewhere in it there's one thing people rewind for: the train that clears the trunk by an inch, the whole block losing it, cash that won't stop falling.
- Show the city off. It's a bright day, or low sun with long shadows, unless the song is dark or lives at night: then it's night with everything lit, neon and headlights and windows. One time of day from the first shot to the last, or let the sun go down once as the mission goes on.
- When the artist says what they drive, that's the ride in every shot that has one, and you describe it the same way in world. If they name a real make or model, it's one that only looks like its kind, with no badge and no brand.
${rules}

What you write:
- hero: how the hero looks, for a character designer: hair, face, skin tone, build, outfit, colors, and one thing you'd know them by from behind and from far away, because that's how we see them most. Two or three sentences.
- world: the city, the time of day, the weather, the light and the palette, and the hero's ride if they have one, so it's the same one every time. Two or three sentences.
- frame: what's on screen the instant the shot starts, seen from where that mode's camera is. Where "the hero" is in the picture and how big, the pose or the ride caught mid-motion, what's around them, where the light comes from. One or two sentences. Don't describe their looks or outfit again.
- motion: what happens from there in those seconds, in order: the move, what it does to the street around it, what the hair, the cloth or the car does. One or two sentences.
- camera: anything special the camera does in this one. A short phrase.
- beat: the same shot in one short plain line for the artist to read, like you're telling a friend.`;

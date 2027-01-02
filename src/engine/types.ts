import type { EditWish, ShownEdit } from './editWish';
// Core data model for a Showtime AI project.
// Pure types only: no React Native imports, so the engine runs in tests and on any server.

export type StageId = 'song' | 'shoot' | 'cut' | 'looks' | 'switch' | 'broll' | 'edit' | 'export';

export type StageStatus = 'locked' | 'current' | 'working' | 'needs_you' | 'done' | 'skipped';

/** Built-in looks. A section can also carry a custom look written by the artist. */
export type LocationKind = 'beach' | 'alley' | 'whiteVoid' | 'darkVoid' | 'hangingMic';

export type Vibe = 'Drill' | 'Trap' | 'Melodic' | 'Boom bap' | 'Dark';

export type Format = '16:9' | '9:16' | '1:1' | '4:5';

/** A snippet (about 30 seconds) or the full song from wherever the artist starts. */
export type VideoLength = 'snippet' | 'full';

export type SectionKind = 'intro' | 'verse' | 'hook' | 'bridge' | 'outro';

export interface Section {
  id: string;
  kind: SectionKind;
  label: string;
  /** Song time in seconds. */
  start: number;
  end: number;
  /**
   * A stretch of the video the director laid out by time, not a part the artist named.
   * Each scene gets its own look. Songs set up in the app use scenes; verse and hook still work underneath.
   */
  scene?: boolean;
}

export interface LyricWord {
  text: string;
  /** Song time in seconds when the word lands. */
  t: number;
}

/** A hook's file that was made while they were looking at it, before they signed in. */
export interface MadeAhead {
  of: string;
  size: number;
  mediaId: string;
  extension: string;
}

export interface LyricLine {
  sectionId: string;
  words: LyricWord[];
  /** What else it could be saying, the likeliest first. Gone once the artist has been over the words. */
  or?: string[];
}

export interface Song {
  id: string;
  title: string;
  durationSec: number;
  bpm: number;
  /** Song time of the first downbeat. The bar grid starts here. */
  downbeatSec: number;
  sections: Section[];
  lyrics: LyricLine[];
  analyzed: boolean;
  /** A demo beat that ships with the app, or the artist's own file. */
  source: 'demo' | 'import';
  /** Demo track id, or the media id of the imported audio file. */
  audioId?: string;
  /** Loudness peaks for drawing the waveform, 0 to 1. */
  peaks?: number[];
  /** Which beat finder mapped it (`BEAT_FINDER`). A song an older one mapped gets mapped again for its next video. */
  mappedBy?: number;
  /** A stretch of it taken apart, for a band to play (parts.ts). */
  parts?: SongParts;
  /** Where the words are right: listened to up close, or fixed by the artist. Hearing the whole song doesn't write over these. */
  known?: { start: number; end: number }[];
}

/** A stretch of a song taken apart: what the drums, the bass and everything else but the voice do in it, a file each on this device. */
export interface SongParts {
  from: number;
  to: number;
  drums: string;
  bass: string;
  other: string;
}

/** A video the artist showed their director while planning. Nothing of it is kept, only what the director saw in it. */
export interface ShownVideo {
  id: string;
  /** A link, a clip off their phone, or something they pointed the camera at. */
  from: 'link' | 'clip' | 'camera';
  url?: string;
  /** A small still of it. */
  thumb?: string;
  /** It's wider than it's tall. */
  wide?: boolean;
  /** Being watched right now. */
  watching?: boolean;
  /** Why it couldn't be. */
  error?: string;
  title?: string;
  by?: string;
  /** The link can play inside the app. */
  plays?: boolean;
  /** How it's shot, a line each, and the one thing that makes it work. */
  saw?: string[];
  hits?: string;
  /** Things in it they could have in theirs, and how. */
  picks?: { label: string; why: string }[];
  /** What there'd be to shoot to have it, in the order it comes. */
  takes?: ShownTake[];
  /** How it's edited, so theirs can be edited like it (editWish.ts). */
  edit?: ShownEdit;
}

/** One thing there is to shoot in a video they showed: a stretch of it with no cut. How it's shot, never what's in it. */
export interface ShownTake {
  /** Who it's on: the artist, the people around them (a cut to the band), or a place or a thing. */
  who: 'artist' | 'people' | 'else';
  seconds: number;
  /** How close it starts, and how close it ends. */
  from: Framing;
  to: Framing;
  move: CameraMove;
  /** What to do, said to whoever's holding the phone. */
  say: string;
  /** Who's playing, in a cut to the band. */
  player?: BandPlayer;
}

/** A song that sounds like the artist's, and what its video does. Inspiration for the plan, never a template. */
export interface SongRef {
  title: string;
  artist: string;
  /** Its music video, when it has one. */
  videoUrl?: string;
  /** What the video does: shots, pacing, places, color. */
  takeaways: string[];
  /** A demo stand-in, not a real song. */
  sample?: boolean;
  /** Why it's here: it sounds like the artist's song, or its words are about the same thing. */
  match?: 'sound' | 'words';
  /** For a lyrics match, the idea the two songs share. */
  why?: string;
}

/** The director's read of the song: genre, mood, how the energy moves, and songs it sounds like. */
export interface SongRead {
  source: 'demo' | 'live';
  bpm: number;
  key?: string;
  genres: string[];
  moods: { name: 'aggressive' | 'energetic' | 'uplifting' | 'dark' | 'sad' | 'romantic' | 'chill' | 'sexy' | 'scary'; score: number }[];
  /** Loudness over the song in even slices, 0 to 1. */
  energy: number[];
  energyLevel: 'low' | 'medium' | 'high';
  /** Whether the energy rises and falls a lot, or holds steady. */
  energyMoves: boolean;
  /** How much of the song the vocal carries. */
  voice: 'low' | 'medium' | 'high';
  /** What the song is about, from its words: "Coming up from nothing". */
  themes?: string[];
  similar: SongRef[];
  /** Who a live band would need to play this song, the loudest part first, and what each one plays in it. */
  band?: { player: BandPlayer; plays: string }[];
}

/** What the artist had in their hand: a real mic, something standing in for one, or nothing. */
export type Held = 'mic' | 'standIn' | 'nothing';

/** One finished frame of a take, and how many times it's been made. */
export interface HandLook {
  mediaId: string;
  tries: number;
}

/**
 * A stretch of a take that was switched outside the app and brought back. It starts on the take's own frame at
 * `start`, and plays in place of the take from there to `end`. The take itself stays as it was shot.
 */
export interface HandSwitch {
  id: string;
  takeId: string;
  start: number;
  end: number;
  mediaId: string;
}

export type TakeAngle = 'Wide' | 'Close-up' | 'Low angle' | 'Second outfit';
export type TakeScope = 'Full song' | 'Hook only';

export interface PlannedTake {
  angle: TakeAngle;
  scope: TakeScope;
}

export interface Take {
  id: string;
  n: number;
  /** Recorded in the app, uploaded from the camera roll, or part of a sample project. */
  source: 'record' | 'upload' | 'sample';
  label: string;
  /** The planned shot this take filled, used to vary the cut. */
  angle: TakeAngle;
  /** Performed for the hooks: the cut keeps it out of every other section. */
  hookOnly?: boolean;
  /** Song time where the take starts and ends. */
  start: number;
  end: number;
  /** Seconds into the video file where song time `start` lands. */
  mediaOffsetSec: number;
  fps: number;
  width: number;
  height: number;
  /** The footage itself. Sample takes have none. */
  mediaId?: string;
  /** Small still for lists and covers. */
  thumb?: string;
  /** Delay found when lining the take up with the song (Bluetooth, phone lag). */
  lagMs: number;
  /** How the take was lined up: by the recorder clock, or by matching its sound to the song. */
  sync: 'clock' | 'audio';
  /** Something the director noticed, e.g. drifting out of frame. */
  flag?: string;
  /** Recorded for this scene of the plan (0-based, in order). Scenes are shot one at a time. */
  scene?: number;
  /** The scene's framing when the take was shot. A scene shot at two framings gives the cut coverage. */
  framing?: Framing;
  /** The director watched it: keep it or run it back, with one note. */
  review?: TakeReview;
  /** The artist watched it back and said keep it. Whatever anybody else thought of it, it's the one. */
  kept?: boolean;
  /** Which bit of the setup this is, when it's shot in a few: walking up, counting money. */
  bit?: string;
  /** Where their face was, moment by moment, found on this device: what a close-up is centered on. Empty when nobody could be found. */
  faces?: FaceSeen[];
}

/** A face at one moment of a take: seconds into the file, and the middle of it, 0 to 1 from the left and the top. */
export interface FaceSeen {
  t: number;
  x: number;
  y: number;
}

/** The director watched a take: a keeper, or run it back, and one note in plain words. */
export interface TakeReview {
  verdict: 'keep' | 'again';
  note: string;
  at: number;
  /** The frame the note is about, saved on this device. */
  frameMediaId?: string;
  /** Where their face is in the picture, 0 to 1 from the left and the top: what a closer angle centers on. */
  face?: { x: number; y: number };
  /** The one thing to do better on the next one, in a few words. What they hear first when they shoot again. */
  fix?: string;
}

/** One of the artist's real spots, as the director saw it on the walkaround. */
export interface ScoutSpot {
  name: string;
  /** What's there, in a line: "Low ceiling, one lamp, concrete walls". */
  what: string;
  /** How the light is there right now. */
  light?: string;
  /** What the director would shoot there: "the dark verse", "the sky behind you for the balloon". */
  use?: string;
  /** What it looks like: a frame of their own walkaround. */
  photoId?: string;
}

/** The walkaround: the director looked at the artist's spots and pitched how to use them. */
export interface Scout {
  spots: ScoutSpot[];
  /** What the director said after looking, in its own words. */
  pitch: string;
  /** What the artist said while showing them around. */
  said?: string;
  at: number;
}

/** Uploaded footage that could not be lined up with the song. Used as cutaways. */
export interface Clip {
  id: string;
  label: string;
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  mediaId?: string;
  thumb?: string;
}

export interface CutSegment {
  id: string;
  sectionId: string;
  start: number;
  end: number;
  /** Empty when no take covers this part of the song. */
  takeId: string;
}

export interface RefImage {
  id: string;
  label: string;
  /** Uploaded by the artist or generated from a frame of a take. */
  source: 'upload' | 'generated';
  mediaId?: string;
  uri?: string;
  /**
   * The empty location, generated at the plan before anything is shot (no artist in it).
   * It is what the artist gets switched into, so it goes to SwitchX as the scene's first reference.
   */
  location?: boolean;
  /** What the image was generated from. */
  prompt?: string;
  /** Already on the provider (made by the studio server), so the switch doesn't upload it again. */
  remoteUri?: string;
  /**
   * Made because the artist asked for something different (a change, or a fresh set). The studio
   * server makes these with its backup image model, so a redo is a real second opinion.
   */
  retry?: boolean;
  /**
   * Which background option this is, from 1. The studio server paints odd and even options on two
   * different image models, so every set is a real choice between two takes on the place.
   */
  option?: number;
  /** It couldn't be made: what went wrong, said plainly. Retry clears it. */
  failed?: string;
}

/** Where a section takes place: what SwitchX is asked to build around the artist. */
export interface Look {
  /** What the real spot looks like, for a scene that's shot there. Only for the board. */
  photoId?: string;
  location: LocationKind | 'custom';
  /** What happens in the scene. SwitchX 3.0 follows this closely. */
  prompt: string;
  /** Up to four reference images. */
  refs: RefImage[];
  /** Background options generated for this scene before the shoot (no artist in them). The picked one is the location ref. */
  options?: RefImage[];
  /** The artist locked this scene's background. */
  locationLocked?: boolean;
  /** A touch-up opened this background again; the switch waits until it is locked. */
  reopened?: boolean;
  /**
   * Kept as shot: the scene stays where the artist really films it. No background to make, and the
   * switch never sees it. A switched video can keep some scenes real; one shot where you are keeps all.
   */
  real?: boolean;
  /** Where the artist films this scene: one of their real spots ("the backyard"). */
  spot?: string;
  /** How to shoot it at the spot so the switch sells it: where to stand, what to hold, where to look. */
  stage?: string;
}

/** How SwitchX decides what to keep from the source. */
export type AlphaMode = 'auto' | 'select' | 'fill' | 'custom';

export interface SwitchSettings {
  /** The SwitchX version in use. 3.0 when the key has it, the public API model otherwise. */
  model: string;
  /** Most frames the model takes in one shot: 360 on 3.0, 240 on the public API. */
  maxFrames: number;
  /** Most reference images per shot. */
  maxRefs: number;
  alphaMode: AlphaMode;
  /** Shortest side of the render. Explore at 720, finish higher. */
  resolution: 720 | 1080 | 2160;
}

export type ShotStatus = 'queued' | 'rendering' | 'ready' | 'approved' | 'failed';

export interface Shot {
  id: string;
  n: number;
  sectionId: string;
  takeId: string;
  /** Song-time range sent to the switch, including handles on both sides. */
  start: number;
  end: number;
  frames: number;
  fps: number;
  status: ShotStatus;
  /** 0 to 1 while rendering. */
  progress: number;
  /** Rendering time this shot needs in the simulation. */
  workMs: number;
  /** Set when the result needs a second look before approval. */
  flag?: string;
  /** Simulation only: the note this shot comes back with on its first render. */
  pendingFlag?: string;
  /** Live pipeline: the provider's job id and results. */
  remoteId?: string;
  renderUrl?: string;
  alphaUrl?: string;
  renderMediaId?: string;
  error?: string;
  /** Switched after the b-roll: performance for a cutaway that was dropped or didn't render. */
  fill?: boolean;
  /** Already rendered for an earlier version and still right: same take, same scene, same look. Costs nothing. */
  reused?: boolean;
}

/**
 * A finished switch render the project already paid for, kept when a touch-up reopens the switch.
 * An unchanged shot is never paid for twice.
 */
export interface SavedRender extends Shot {
  /** The look it was rendered with. It is reused only while the scene still has that look. */
  lookKey: string;
  /** The version it was first exported in. */
  madeFor?: number;
}

/**
 * One finished export. Every export is a new version, numbered in order and named for what it is,
 * so the artist can go back to any of them and the files never overwrite each other.
 */
export interface Version {
  id: string;
  /** 1, 2, 3 in the order they were exported. */
  n: number;
  /** What the artist calls it. Its files are named after it. */
  title?: string;
  part: 'snippet' | 'full';
  range: { start: number; end: number };
  at: number;
  /** What changed since the version before, in plain words. Empty for the first one. */
  changes: string[];
  formats: Format[];
  resolution: Resolution;
  /** How a 1440p or 4K one was finished. Unset on the smaller ones. */
  upscaler?: UpscaleLook;
  files?: { format: Format; mediaId: string; extension: string }[];
  /** They've put it on their phone. Unset on the ones from before anybody kept track. */
  onPhone?: boolean;
  /** What it was made from, to tell the next version what changed. */
  recipe: VersionRecipe;
}

// ---------- Anime snippets ----------

/** How it's drawn. The studio knows what each one means to the painters (server/src/anime.mjs). */
export type AnimeStyleId = 'cel' | 'gloss' | 'ink' | 'neon' | 'game';

/** The city a game snippet happens in. The studio knows what each one looks like (server/src/anime.mjs). */
export type GameCityId = 'song' | 'lake' | 'beach' | 'hills' | 'bridges' | 'south';

/** What you're doing in a shot of a game snippet. It decides where the camera is and what's on the game's screen. */
export type GameMode = 'scene' | 'sky' | 'foot' | 'drive' | 'chase' | 'stunt' | 'fight';

/** The one wild scene a game snippet can be from start to finish, when it doesn't follow the words. `any`: the director picks. */
export type GameActionId = 'any' | 'chase' | 'shootout' | 'rampage' | 'getaway' | 'race' | 'roofs' | 'air';

/** A shot of a game snippet in the game's own terms. */
export interface GamePlay {
  mode: GameMode;
  /** What the game tells you to do: "Lose them". Empty in a cutscene, or while the last one still stands. */
  task: string;
  /** How badly they want you, 0 to 5. */
  heat: number;
  /** Dollars this shot earns. */
  cash: number;
  /** A text that comes in as it starts: who it's from, and what they say. */
  from?: string;
  text?: string;
  /** What this part of the city's called, when they've just got there. */
  area?: string;
}

/** One shot of an anime snippet: a drawing, brought to life for as long as it's on screen. */
export interface AnimeShot {
  id: string;
  /** Song time, on the beat. */
  start: number;
  end: number;
  /** The words sung over it. */
  line?: string;
  /** The shot in one plain line, for the artist. */
  beat: string;
  /** What's drawn, what happens from there and how the camera moves, for the studio. */
  frame: string;
  motion: string;
  camera: string;
  /** Only in a game snippet: what's being played. */
  play?: GamePlay;
  /** The drawing. `thumb` is a small copy that's always there. */
  art?: { mediaId: string; thumb?: string };
  /** The drawing, moving. */
  clip?: { mediaId: string; url?: string };
  /** They kept the drawing as it is, with a slow push on it, instead of having it move. */
  held?: boolean;
  /** What's being made for it right now. */
  making?: 'words' | 'art' | 'clip';
  /** The motion's running on the studio, to pick back up after a reload. */
  remoteId?: string;
  error?: string;
  /** Goes up each time it's made again, so a new one isn't the old one handed back. */
  tries?: number;
  /** The next drawing, or the next motion, starts with the other painter or engine: a real second opinion. */
  second?: 'art' | 'clip';
  /** How it was before the last redo, in case that one was better. */
  before?: Pick<AnimeShot, 'beat' | 'frame' | 'motion' | 'camera' | 'play' | 'art' | 'clip' | 'held'>;
}

export interface AnimePlan {
  style: AnimeStyleId;
  seconds: number;
  /** What the artist sees when they hear it, in their words. */
  idea?: string;
  hero: {
    who: 'made' | 'me';
    /** What they asked for. */
    asked?: string;
    /** Their photo, for `me`: kept on this device, and sent only to draw them. */
    photoId?: string;
    /** They said it's them in it, and that they're 18 or older. */
    mine?: boolean;
    /** They've said who it is, so the story can be written around them. */
    picked?: boolean;
    /** It's made and waiting on their yes, before every shot gets made around it. */
    check?: boolean;
    /** How the hero looks, once it's written. */
    look?: string;
    art?: { mediaId: string; thumb?: string };
    making?: boolean;
    error?: string;
    tries?: number;
    /** The next one starts with the other painter. */
    second?: boolean;
  };
  title?: string;
  world?: string;
  /** In a game snippet: the city it's in. Without one, it's whatever fits the song. */
  city?: GameCityId;
  /** In a game snippet: what they drive in it, in their words. */
  ride?: string;
  /** In a game snippet: nonstop action, and what kind. Without it, every shot follows the words sung over it. */
  action?: GameActionId;
  /** In a game snippet: the game's screen over it, with the map, the mission and the money. On unless this is false. */
  hud?: boolean;
  /** In a game snippet: how the song reads on the radio in it. Without this it's the name of the file they uploaded. */
  radio?: { song?: string; artist?: string };
  /** What the director says about it. */
  note?: string;
  shots: AnimeShot[];
  /** Something's been drawn, so it's paid for, and what it's drawn from is settled. */
  begun?: boolean;
  /** What they asked for and are waiting on, so it carries on by itself if the page closes in the middle. */
  goal?: 'board' | 'hero' | 'art' | 'clip';
  /** They want to see every picture before any of them moves. Without it, each one moves as soon as it's in. */
  picturesFirst?: boolean;
  /** Storyboards it's had. Asked for again after one's in, it's a new one. */
  boards?: number;
  /** The storyboard is being written. */
  writing?: boolean;
  /** Why it stopped, when it wasn't about one shot. */
  error?: string;
}

/**
 * A clip made out of the shoot besides the video itself, kept under a title of its own (edits.ts).
 * `reveal`: the raw take, a flash, then the finished video of the same moment. `behind`: how it got shot.
 */
export interface SavedEdit {
  id: string;
  /** Raw to finished, how we shot it, a take that got sent back and the one after it, or a part of a longer video. */
  kind: 'reveal' | 'behind' | 'again' | 'reel';
  /** Which of the director's own picks it is (posts.ts). */
  post?: string;
  title: string;
  mediaId: string;
  extension: string;
  seconds: number;
  at: number;
}

/** The last few seconds of the call before a take rolled: the director calling it. On the device, with the video. */
export interface RollCall {
  mediaId: string;
  /** The scene it was for, from 0. */
  scene: number;
  seconds: number;
  at: number;
  /** Who called it. */
  name: string;
}

export interface VersionRecipe {
  range: { start: number; end: number };
  takeIds: string[];
  /** Section id to the look key it was switched with. */
  looks: Record<string, string>;
  broll: { id: string; shot: string }[];
  fx: string;
  cutSeed: number;
  /** An anime snippet's shots, in order: the file each one plays. */
  drawn?: string[];
  /** A game snippet with the game's screen over it: what's on the radio in it. */
  radio?: string;
  /** Pieces switched outside the app, by their file. */
  byHand?: string[];
  /** It opened on the raw take. */
  rawFirst?: true;
  /** The words that were on it, boiled down: only good for telling whether they changed. */
  words?: string;
}

export type BrollStatus = 'idea' | 'clip' | 'approved';
/** The b-roll engines the studio server can run. Never shown to the artist. */
export type BrollModel = 'muse' | 'magi' | 'omni' | 'h3';

export interface BrollIdea {
  id: string;
  lyric: string;
  /** The shot description sent to the video model. */
  shot: string;
  sectionId?: string;
  /** Song time where the cutaway lands, and how long it runs. */
  at?: number;
  durationSec: number;
  status: BrollStatus;
  keep: boolean;
  fromInbox?: boolean;
  /** The artist asked for this one (typed it, described it in the plan, or uploaded the clip). */
  mine?: boolean;
  /** Covers a stretch no take reaches, so the video never goes black there. */
  cover?: boolean;
  /** Turned off because the video had no room for it, not by the artist. Comes back when there is room. */
  bumped?: boolean;
  /** It was sent off and came back with nothing. Opening the b-roll again puts it back in. */
  failed?: boolean;
  model: BrollModel;
  /** How many bars it runs, when it isn't the usual two. */
  bars?: number;
  /** It has a place of its own, between two takes: it stays there, on or off. */
  pin?: boolean;
  /** One of the artist's own uploaded clips instead of a generated one. */
  clipId?: string;
  remoteId?: string;
  /** How often it was started over (it came back with nothing, or the artist wanted another): each one is a new job. */
  tries?: number;
  url?: string;
  mediaId?: string;
  /** How far into its own file it starts, when it was played to the song and slid onto the beat. */
  inAt?: number;
  /** The picture of the band's room it was made from. */
  roomId?: string;
  /** Premium sound effects for this cutaway, made from the clip itself and mixed under the song. */
  sfxMediaId?: string;
  sfxState?: 'making' | 'failed';
}

/**
 * Change any part: one stretch of the finished video (1 to 10 s) where a box the artist marked gets
 * redrawn from a prompt (swap the car, take out the sign, add smoke). Everything outside the box stays.
 * The changed clip replaces that stretch in the next export.
 */
export interface Fill {
  id: string;
  /** Song time. */
  start: number;
  end: number;
  /** The part to change, 0 to 1 of the frame. */
  box: { x: number; y: number; w: number; h: number };
  prompt: string;
  state: 'making' | 'ready' | 'failed';
  mediaId?: string;
  url?: string;
  error?: string;
  at: number;
  /** Older changes over the same moment. They stay in the video until this one works, then come back on Undo. */
  replaces?: string[];
  /** The changes this one replaced, kept for Undo. */
  replaced?: Fill[];
  /** Changes that are already in the picture this one was made from, so they come out together. */
  on?: string[];
  /** Made before the b-roll: cutaways go over it. */
  under?: boolean;
  /** One change that runs longer than a single pass holds is a few of these. */
  group?: string;
}

/** What a scene will look like switched: made from one take's frame and the locked background. */
export interface SwitchPreview {
  takeId: string;
  /** Which background image it was made with. */
  refId: string;
  state: 'making' | 'ready' | 'failed';
  mediaId?: string;
  at: number;
}

export type FxPackId = 'drill' | 'trapHype' | 'melodic' | 'boomBap' | 'dark' | 'copied';
export type FxIntensity = 'Clean' | 'Hype' | 'Unhinged';
export type FxEffectId =
  | 'punchIn'
  | 'shake'
  | 'flash'
  | 'rgbSplit'
  | 'glitch'
  | 'vhs'
  | 'stutter'
  | 'kineticLyrics'
  | 'textBehind'
  | 'glowOutline';

/** Effects copied from a video the artist uploaded: its color, its pace, its hits. */
export interface CopiedFx {
  title: string;
  feel: string;
  effects: FxEffectId[];
  density: number[];
  grade: { temp: number; tint: number; contrast: number; saturation: number; crush: number; grain: number; vignette: number };
  letterbox: boolean;
  /** Cuts per second in the source video. */
  cutsPerSec: number;
}

export interface FxPlan {
  pack?: FxPackId;
  /** Set when pack is 'copied'. */
  copied?: CopiedFx;
  intensity: FxIntensity;
  effects: Record<FxEffectId, boolean>;
  /** Premium sound effects on the cutaways, under the song. */
  sfx?: boolean;
  /** A scene shot in one take gets cut like there were more cameras on it: closer and back, on the bar. */
  angles?: boolean;
  /** Where it was shot where they are, the room goes dark behind them and a light hits it on the beat. */
  spotlight?: boolean;
  /** No room behind them at all: white from edge to edge, with money on the floor. Instead of the light. */
  white?: boolean;
}

/** One effect hit on the timeline. The player and the exporter both read these. */
export interface FxCue {
  /** Song time in seconds. */
  t: number;
  dur: number;
  fx: FxEffectId;
  /** 0 to 1. */
  amount: number;
}

export type Resolution = '720p' | '1080p' | '1440p' | '4K';

/** How 1440p and 4K are upscaled on the studio server: Topaz Proteus (clean) or Topaz Starlight (detail). */
export type UpscaleLook = 'clean' | 'detail';

export interface Job {
  id: string;
  stage: StageId;
  label: string;
  /** 0 to 1. */
  progress: number;
  elapsedMs: number;
  durationMs: number;
  /** Driven from outside the engine: a live provider call or a render on this device. */
  external?: boolean;
}

export type AttachmentKind = 'takePlan' | 'cutSummary' | 'plan' | 'shotsSummary' | 'wrap';

export interface Message {
  id: string;
  from: 'director' | 'user' | 'system';
  text: string;
  at: number;
  stage?: StageId;
  attachment?: AttachmentKind;
  /** A frame the line is about (the director's note on a take), saved on this device. */
  frameMediaId?: string;
  /** The take the line is about: once that take is settled, it's not said out loud anymore. */
  takeId?: string;
  /** Said by the built-in director because the live one didn't answer. */
  basic?: boolean;
  /** Said out loud on a call with the director, so it's never read out again. */
  call?: boolean;
}

export interface Idea {
  id: string;
  text: string;
  stage: StageId | 'brief';
  at: number;
}

/** How the artist wants to work. `ai`: the director pitches and runs it. `vision`: the artist brings the idea and agrees the plan with the director. */
export type CreativePath = 'ai' | 'vision';

/**
 * What the artist is making. `music`: a pro music video in scenes. `live`: one live performance,
 * filmed in one take (the booth freestyle, the lunch table, the block, the stage). `snippet`: one
 * short take made to stop the scroll.
 */
export type VideoMode = 'music' | 'live' | 'band' | 'snippet';

/** Who can be in a live band. */
export type BandPlayer = 'drums' | 'bass' | 'keys' | 'guitar' | 'strings' | 'horns' | 'percussion' | 'dj';

/** The mode, and for a live performance or a snippet, its setup: a preset or the artist's own. */
export interface FormatPick {
  mode: VideoMode;
  /** A preset setup id (`booth`, `walkup`...), or `custom` for the artist's own idea. */
  preset?: string;
  /** The artist's own idea, in their words, for `custom`. */
  custom?: string;
  /** For a setup on the artist's own street: the address or the place, in their words. */
  address?: string;
  /** For a live band: who's in it, when the artist changed it. Without it, it's who the song calls for. */
  band?: BandPlayer[];
  /** For a live band: cut to hands on the instruments, when the artist said. Without it, only when the band is built around them. */
  closeUps?: boolean;
}

/** A direction for the video, before it's locked into scenes. */
export interface PlanIdea {
  id: string;
  title: string;
  /** One or two lines the director would say to sell it. */
  pitch: string;
  /** Where it came from: the director's read of the song, the artist's own words, or a video they like. */
  source: 'song' | 'mine' | 'inspiration';
}

export type Framing = 'wide' | 'medium' | 'close';

/** How the artist is placed in the shot: on their feet, seated, hanging on to something, or leaning on something. */
export type Pose = 'stand' | 'sit' | 'hang' | 'lean';

/** Where the camera sits against the artist: below for power, level, or above looking down. */
export type ShotAngle = 'low' | 'level' | 'high';

/** What someone filming does during the scene. A phone on a stand stays still; the editor adds the moves. */
export type CameraMove = 'still' | 'push' | 'pull' | 'arc' | 'sway';

/** What the artist's doing in a bit, for the figure in the 3D guide. */
export type Doing = 'walkUp' | 'count' | 'leanBack' | 'headDown';

/** One bit of a setup that's shot in a few: the same part of the song, doing something else. */
export interface Bit {
  id: string;
  /** What it's called, in a word or two. */
  title: string;
  /** What to do, said before it rolls. */
  say: string;
  doing: Doing;
  /** Where they start and where they end up: across, and toward the phone, in meters from their mark. */
  from: readonly [number, number];
  to: readonly [number, number];
}

/** A scene's shot, picked on purpose by the director or the artist. The rest of the set guide follows from it. */
export interface ShotCall {
  framing: Framing;
  angle?: ShotAngle;
  /** How the artist is placed, when a format fixes it (a seat at the lunch table). */
  pose?: Pose;
  /** What someone filming does, when a format fixes it (circling for the spin). */
  move?: CameraMove;
  by: 'director' | 'artist';
  /** The director's reason, one sentence the artist reads on set. */
  why?: string;
  /** What to do with the phone all the way through it, when it follows a take of a video they showed. */
  say?: string;
  /** How close that take ends, when it's not how it starts. */
  to?: Framing;
  /** What the director had suggested before the artist picked their own. */
  suggested?: { framing: Framing; why: string };
}

/**
 * The set guide for one scene: where the artist stands, where the phone goes, how high, which lens.
 * Distances in meters on the floor plan; the artist's mark is the origin and the camera looks along -z.
 */
export interface SetGuide {
  scene: number;
  framing: Framing;
  pose: Pose;
  angle: ShotAngle;
  /** For someone filming. Propped up, the phone stays still. */
  move: CameraMove;
  /** Why this shot, in the director's words. */
  why: string;
  /** Who picked the shot: the director's read of the scene, or the artist. */
  by: 'director' | 'artist';
  /** What to do with the phone all the way through it, said to whoever's holding it, when it follows a take of a video they showed. */
  say?: string;
  /** How close it ends, when it's not how it starts. */
  to?: Framing;
  /** The phone's on a stand that turns with them, so the move is theirs to walk. */
  walk?: Walk;
  /** Why that stand holds still for this one. */
  hold?: string;
  /** The part of the artist in shot, in meters from the floor. */
  frame: [number, number];
  /** The lens button to tap: 1 is the main camera, 1.5 and 2 are zoom. */
  zoom: number;
  /** Phone position relative to the artist's mark. */
  camera: { x: number; z: number; height: number };
  /** Equivalent focal length, 24 is the phone's main camera at 1x. */
  lensMm: number;
  /** How much room to keep behind the artist. */
  backroomM: number;
  /** Where the main light sits, as a clock direction from the camera's view. */
  light: 'left' | 'right' | 'behind camera' | 'overhead';
  /** Plain steps, said once before the scene. */
  steps: string[];
  /** Stand-ins for what the scene needs you to hold, lean on or sit in (a broom for a mic stand). */
  props?: Prop[];
  /** The phone is held upright: the video is vertical. Unset is sideways. */
  upright?: boolean;
  /** Who plays behind them, so there's room left for everybody. */
  band?: BandPlayer[];
  /** What's around them once it's finished: nothing but white. */
  room?: 'white';
  /** The bit that's up, in a setup that's shot in a few. */
  bit?: Bit;
}

/** What the artist does on a stand that turns with them: it can't come closer or back up, so they do. */
export interface Walk {
  /** All of it, said before the take. */
  say: string;
  /** A few words of it, up while they do it. Left out, there's nothing to remember. */
  cue?: string;
  /** Where they start and where they end up: across, and toward the phone, in meters from their mark. */
  from: readonly [number, number];
  to: readonly [number, number];
  /** There and back again, for as long as it runs. */
  back?: boolean;
  /** Around the phone, always as far from it. */
  around?: boolean;
}

export type PropKind = 'bar' | 'stand' | 'mic' | 'seat' | 'wall' | 'table' | 'steps';

export interface Prop {
  kind: PropKind;
  /** What it stands in for, in the scene. */
  for: string;
  /** What to use at home and how. */
  say: string;
}

export type LibraryKind = 'location' | 'startFrame' | 'still' | 'broll';

/** Every image the session makes, so nothing generated gets lost. */
export interface LibraryItem {
  id: string;
  kind: LibraryKind;
  label: string;
  scene?: number;
  uri?: string;
  mediaId?: string;
  /** Location kind, so stand-in art can draw it when there's no file yet. */
  art?: LocationKind | 'custom';
  /** The reference image this item shows, so a generated picture lands on both. */
  refId?: string;
  at: number;
}

/** Built-in camera looks, each modeled on a camera music videos are shot on. */
export type CameraLookId = 'alexa' | 'venice' | 'fx3' | 'red' | 'canon' | 'pocket' | 'film500t' | 'film250d' | 'doublex' | 'natural';

/** `auto`: the director runs the pipeline and stops only where it needs the artist. `ask`: it stops at every step. */
export type Autonomy = 'auto' | 'ask';

/** What the connected studio server can run. Read from the server when the project goes live. */
export interface LiveCaps {
  /** The SwitchX version the key can run, e.g. `switchx-3.0`, or `switchx` for the public API. */
  model: string;
  maxFrames: number;
  maxRefs: number;
  resolutions: number[];
  broll: BrollModel[];
  /** The server can generate a reference frame for a look. */
  references: boolean;
  /** Claude answers in the chat. */
  director: boolean;
  /** The server can listen to the song for the director's read. */
  songRead?: boolean;
  /** False while scenes can't be switched into new places on this server. Everything else still runs live. */
  switch?: boolean;
  /** When that opens, in words ("early January"). Set while `switch` is false. */
  switchSoon?: string;
  /** It makes the picture of a band's room. The owner's only, until new places open. */
  room?: boolean;
  /** It takes a song apart. */
  split?: boolean;
  /** It changes one part of the picture. */
  fill?: boolean;
}

/** Something they hold in place of the real thing: a broom for a mic on a stand. */
export interface StandIn {
  real: string;
  as: string;
}

/** One thing on screen that should be something else (fixes.ts). */
export interface PlannedFix {
  id: string;
  what: string;
  /** What gets drawn there, when that isn't all of it. */
  draw?: string;
  /** It comes from a stand-in. */
  prop?: boolean;
  /** The change that was made for it, in as many passes as it took. */
  fillIds?: string[];
}

export interface Project {
  id: string;
  title: string;
  isSample: boolean;
  createdAt: number;
  autonomy: Autonomy;
  /** `demo`: AI renders are simulated on this device. `live`: they run on the studio server. */
  pipeline: 'demo' | 'live';
  /** Set while `pipeline` is `live`. */
  live?: LiveCaps;
  song?: Song;
  vibe?: Vibe;
  formats: Format[];
  /** The part of the song the video covers. Unset means the full song. */
  range?: { start: number; end: number };
  /** What the artist said they want to shoot, in their words. */
  brief?: string;
  /** Picked with the plan. The first take sets where the video starts. */
  length?: VideoLength;
  takePlan: PlannedTake[];
  takes: Take[];
  /** Pieces of the takes switched outside the app and brought back. */
  handSwitches?: HandSwitch[];
  /** For switching by hand: what they held, the room or the place in their own words, and the finished frame every piece is switched to look like. */
  byHand?: { held: Held; room?: string; words?: string; look?: HandLook; /** The finished frames of the takes after the first, by take. */ more?: Record<string, HandLook>; /** It's been saved to go out, so what's next is bringing it back. */ out?: true };
  /** The place with the band in it and nobody at the mic, as one picture. Every finished frame and every close-up of the band is made from it, so nobody changes between two shots. */
  room?: { mediaId: string; words: string; tries: number };
  /** What the director said right before each scene rolled, for "How we shot it" (behind.ts). */
  rollCalls?: RollCall[];
  /** An anime snippet: no shoot, every shot is drawn (anime.ts). */
  anime?: AnimePlan;
  clips: Clip[];
  shootLocked: boolean;
  cut: { segments: CutSegment[]; locked: boolean; seed: number };
  /** Section id to look. */
  looks: Record<string, Look>;
  /** The artist locked the plan, before the shoot. */
  planApproved: boolean;
  /** Reference frames for each look. */
  plates: 'none' | 'ready' | 'approved';
  switchSettings: SwitchSettings;
  shots: Shot[];
  broll: { ideas: BrollIdea[]; approved: boolean };
  fx: FxPlan;
  /** `builds` counts how many times the director has assembled the edit. */
  final: { builds: number; locked: boolean };
  exportState: {
    formats: Format[];
    resolution: Resolution;
    done: boolean;
    /** Dollars this export took, on the device's own count. */
    charged: number;
    /** What the video had paid before this render started, to go back to if it doesn't finish. */
    paidBefore?: number;
    /** For 1440p and 4K. Clean when unset. */
    upscaler?: UpscaleLook;
    /** Finished files rendered on this device. */
    files?: { format: Format; mediaId: string; extension: string }[];
    /** They took the director's credit off the end. */
    noCredit?: boolean;
    /** It opens on the take the way the camera saw it, then a flash into the finished picture. */
    rawFirst?: boolean;
    /** The version they've put on their phone. From there it's the next part of the song, not this one again. */
    saved?: number;
    /** The file, made before there was anybody to save it for. `of`: everything that's on it, `size`: its long side. */
    ahead?: MadeAhead;
  };
  skipped: StageId[];
  /** Picked right after the song. Unset on projects made before paths existed. */
  path?: CreativePath;
  /** What the artist is making: a pro music video, a live performance, or a snippet. Unset means a music video. */
  format?: FormatPick;
  /** Directions for the video: pitched from the song, the artist's own, or from a video they like. */
  planIdeas?: PlanIdea[];
  /** A link to a video the artist wants it to feel like. */
  inspiration?: string;
  /** The video they showed their director, and what the director saw in it (shown.ts). */
  shown?: ShownVideo;
  /** What they want from videos they showed, a few words each. */
  wants?: string[];
  /** How they want it edited, said in the plan. */
  edit?: EditWish;
  /** Theirs is shot like a video they showed: its takes, in order, laid over their song (follow.ts). */
  follow?: ShownTake[];
  /** The part of the song was picked in the plan, so the first take doesn't place the video. */
  partPicked?: boolean;
  /** What the song is about and its message, in the artist's words. Explicit is fine. */
  songAbout?: string;
  songMessage?: string;
  /** Things the video has to have, one per line ("at least one scene on the moon"). */
  mustHaves?: string;
  /** The artist's own reference images for the video, on either path. */
  planRefs?: RefImage[];
  /** How many background options to generate per scene, 1 to 4. */
  locationCount?: number;
  /** The camera look, applied on render. Footage is always saved ungraded. */
  cameraLook?: CameraLookId;
  /** They chose it, or said yes to the director's pick. */
  cameraPicked?: boolean;
  /** One set guide per scene, in scene order. Made when the plan locks. */
  guides?: SetGuide[];
  /**
   * Where the video happens: 'new' switches every scene into a world the director builds (the default);
   * 'real' keeps the artist where they actually shoot. No backgrounds to pick, no switch: the shoot goes
   * straight to the cut, b-roll and the edit.
   */
  backgrounds?: 'new' | 'real';
  /** The director's read of the song, made when the song is set. */
  songRead?: SongRead;
  /** The walkaround: the artist's real spots as the director saw them. */
  scout?: Scout;
  /** Scenes picked for retakes, in the order to shoot them (grouped by spot). */
  retakeOrder?: number[];
  /** Dollars this video has paid for itself (on the device's own count): one that grows pays only for what it adds. */
  paid?: number;
  /** The cutaways wait: the studio makes them once the video's paid for. */
  owes?: boolean;
  /** Started with one tap from the song: the director answered the plan's questions. */
  quickStart?: 'real' | 'new';
  /** One take of the part that hits, right where they are: planned on the spot, finished as soon as they keep it (hook.ts). */
  hook?: boolean;
  /** A hook with b-roll coming: once it's in, the edit's built and it's the post, with nothing else to press. */
  thenPost?: boolean;
  /** They opened the b-roll themselves: it's theirs to pick from, and nothing's made or skipped until they say. */
  brollOpen?: boolean;
  /** The bit they went back to shoot again, in a setup that's shot in a few (bits.ts). */
  bitNow?: string;
  /** They've done this before: the same spot, and the one thing to do better than on their last take. */
  lastTime?: { fix?: string };
  /** Change any part: redrawn stretches of the finished video. */
  fills?: Fill[];
  standIns?: StandIn[];
  /** What to make right once it's shot and switched, before the b-roll. */
  fixes?: PlannedFix[];
  /** They're leaving the ones that aren't done. */
  fixesLeft?: boolean;
  /** They said yes or no to cutaways. Unset, a live performance has none and everything else does. */
  wantsBroll?: boolean;
  /** Switch previews by scene: the artist's frame from the take put into the scene's background. */
  previews?: Record<number, SwitchPreview>;
  /** The live song read is under way, or didn't come back. */
  songReadState?: 'reading' | 'failed';
  /** The same for this video's own part of the song, listened to up close for the words on the screen. */
  partRead?: 'reading' | 'failed';
  /** Shots picked on purpose, by section id: the director's calls in the plan and the artist's changes. */
  shotCalls?: Record<string, ShotCall>;
  /** Scenes the artist is happy with, by scene number. */
  sceneLocks?: Record<number, boolean>;
  /** The storyboard was looked at, so the shoot is next. */
  boardSeen?: boolean;
  /** On set: what the artist and the director agreed on for a scene (0-based), before the camera rolls. */
  setUp?: { scene: number; spot?: boolean; phone?: boolean };
  /**
   * Who's holding the phone. `friend`: someone films the artist, and the director talks to both. `follows`: it's on a
   * stand or a gimbal that turns to keep their face in the picture. Neither is a phone on a stand that stays put.
   */
  crew?: { friend: boolean; name?: string; follows?: boolean };
  /** Every image this project generated. */
  library?: LibraryItem[];
  /** Every export, oldest first. */
  versions?: Version[];
  /** Clips made out of the shoot, each with its own title. Newest last. */
  edits?: SavedEdit[];
  /** Switch renders kept from earlier versions. */
  renders?: SavedRender[];
  job?: Job;
  /** How the last job ended: it came back, it didn't, or the artist called it off. */
  lastJob?: { stage: StageId; how: 'done' | 'failed' | 'stopped' };
  ideas: Idea[];
  messages: Message[];
}

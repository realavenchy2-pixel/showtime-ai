import { bandOf, cleanBand, player } from "./band";
import { cameraLook } from "./cameraLooks";
import { onFollowStand, onHeldStand, standFollows } from "./crew";
import { modeOf, formatSummary, presetOf } from "./formats";
import { locationPreset, locationTitle } from "./samples";
import { moodWords, readSong, referenceIdea, storyIdea, type HeardLine } from "./songread";
import { heardAll } from "./words";
import {
  buildGuide,
  callShot,
  FRAMING_NAME,
  sceneEnergy,
  suggestShot,
  zoomLabel,
  type SceneRead,
} from "./shots";
import type {
  Autonomy,
  CameraLookId,
  CreativePath,
  Format,
  Framing,
  LibraryItem,
  LocationKind,
  Look,
  PlanIdea,
  Project,
  RefImage,
  Section,
  SetGuide,
  ShotAngle,
  SongRead,
  ShotCall,
  Song,
  SwitchPreview,
  Take,
} from "./types";

export { propsFor } from "./shots";

// The production side of the plan: how the artist wants to work, the directions pitched for the
// video, the empty locations generated before the shoot, the set guide for every scene, shooting
// scene by scene, and the library of everything generated.
// Pure functions, no UI. `actions.ts` calls `prepareShoot` when the plan locks.

let counter = 0;
function uid(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

// ---------- Path ----------

/**
 * How the artist wants to work. "Let AI direct" runs on its own unless the artist asks to approve
 * each step; "Work with my vision" is hands-on, so every step waits for them.
 */
export function setPath(
  p: Project,
  path: CreativePath,
  approveEachStep = false,
): Project {
  const autonomy: Autonomy = path === "ai" && !approveEachStep ? "auto" : "ask";
  return { ...p, path, autonomy };
}

export function pathTitle(p: Pick<Project, "path" | "autonomy">): string {
  if (p.path === "vision") return "Your vision";
  return p.autonomy === "ask"
    ? "AI directs, you approve each step"
    : "AI directs";
}

// ---------- Scenes ----------

export interface Scene {
  /** 0-based, in order. */
  index: number;
  section: Section;
  look?: Look;
  /** It stays the way it's shot: no switch. */
  real?: boolean;
  /** One of a few takes in the same place, like the video they're following. */
  take?: boolean;
}

function rangeOf(p: Project): { start: number; end: number } {
  const song = p.song;
  if (!song) return { start: 0, end: 0 };
  return p.range ?? { start: 0, end: song.durationSec };
}

/** The scenes inside the video, in order. */
export function scenesOf(p: Project): Scene[] {
  const range = rangeOf(p);
  const sections = (p.song?.sections ?? []).filter(
    (s) => s.end > range.start + 0.01 && s.start < range.end - 0.01,
  );
  // A band or a live performance shot like a video they showed is a few takes in the one place: the place is no name for them.
  const takes = !!p.follow && modeOf(p) !== "music";
  return sections.map((section, index) => {
    const look = p.looks[section.id];
    return { index, section, look, ...(isRealLook(p, look) ? { real: true } : {}), ...(takes ? { take: true } : {}) };
  });
}

export function sceneName(scene: Scene): string {
  const look = scene.look;
  if (scene.take) return `Scene ${scene.index + 1} · Take ${scene.index + 1}`;
  const where = !look
    ? "Scene"
    : scene.real && look.spot
      ? look.spot
      : look.location === "custom"
        ? firstWords(look.prompt, 4)
        : locationTitle(look.location);
  return `Scene ${scene.index + 1} · ${where}`;
}

/** A few words of a longer line, cut where it still reads: for titles. */
export function firstWords(text: string, n: number): string {
  const kept = text
    .replace(/[.,!?].*$/, "")
    .trim()
    .split(/\s+/)
    .slice(0, n);
  // "By the window in" stops at the window.
  while (kept.length > 1 && /^(a|an|and|at|by|for|from|in|into|its|my|of|on|or|the|to|under|with|your)$/i.test(kept[kept.length - 1])) kept.pop();
  const words = kept.join(" ");
  return words
    ? words.charAt(0).toUpperCase() + words.slice(1)
    : "Your location";
}

// ---------- Plan ideas ----------

const SONG_IDEAS: Record<
  "fast" | "mid" | "slow",
  { title: string; pitch: string }[]
> = {
  fast: [
    {
      title: "Night city run",
      pitch:
        "Open on a rooftop at night with the skyline behind you, then the alley with wet brick and neon. Cutaways of the city and your chain.",
    },
    {
      title: "Exotic lot",
      pitch:
        "A parking lot full of exotic cars at night with security behind you, then a dark room with one hard light for the hook.",
    },
    {
      title: "Big stage",
      pitch:
        "A stage with the lights hitting you and a crowd you can feel, then the hanging mic in a black room for the verse.",
    },
  ],
  mid: [
    {
      title: "Rooftop to the room",
      pitch:
        "A rooftop at night for the hook, a white room with one light for the verse. Cutaways of the skyline.",
    },
    {
      title: "Warehouse grit",
      pitch:
        "A warehouse with corrugated metal walls in black and white, then the alley with neon for the hook.",
    },
    {
      title: "Sunset drive",
      pitch:
        "The beach at sunset for the verse, then a parking garage at night with headlights for the hook. Cutaways of the car.",
    },
  ],
  slow: [
    {
      title: "One light",
      pitch:
        "The hanging mic in a black room, one spotlight, nothing else. Slow push-ins on the hook.",
    },
    {
      title: "Golden hour",
      pitch:
        "The beach at golden hour for the verse, then a white room for the hook. Cutaways of the waves.",
    },
    {
      title: "Penthouse at night",
      pitch:
        "A penthouse with the city through the glass, then a dark room with a rim light for the hook.",
    },
  ],
};

function tempoBand(song: Song): "fast" | "mid" | "slow" {
  if (song.bpm >= 125) return "fast";
  if (song.bpm <= 95) return "slow";
  return "mid";
}

/**
 * The director listens to the song and pitches three directions: from the tempo, how many scenes
 * the video has, and where the hook lands. Claude replaces these when the studio server is on.
 */
export function pitchIdeas(p: Project): Project {
  const song = p.song;
  if (!song || p.planApproved) return p;
  const scenes = scenesOf(p).length;
  const hook = song.sections.find((s) => s.kind === "hook");
  const band = tempoBand(song);
  const tail = hook
    ? ` The hook at ${Math.floor(hook.start / 60)}:${String(Math.round(hook.start % 60)).padStart(2, "0")} gets the biggest look.`
    : "";
  const fromSong: PlanIdea[] = SONG_IDEAS[band].map((idea) => ({
    id: uid("idea"),
    title: idea.title,
    pitch: `${idea.pitch}${scenes > 1 ? ` ${scenes} scenes.` : ""}${tail}`,
    source: "song",
  }));
  // What videos for songs like this one do, as one more idea: the feel, never the shots.
  const fromRefs = p.songRead ? referenceIdea(p.songRead) : undefined;
  if (fromRefs)
    fromSong.push({ id: uid("idea"), title: "Like the songs it sounds like", pitch: fromRefs, source: "song" });
  // And how videos for songs about the same thing tell it: the lyrics match.
  const fromStory = p.songRead ? storyIdea(p.songRead) : undefined;
  if (fromStory) fromSong.push({ id: uid("idea"), title: "Tell the story your words tell", pitch: fromStory, source: "song" });
  const kept = (p.planIdeas ?? []).filter((i) => i.source !== "song");
  return { ...p, planIdeas: [...fromSong, ...kept] };
}

/** The live song read is under way: the card says so instead of showing the quick read. */
export function startSongRead(p: Project): Project {
  return p.songReadState === "reading" ? p : { ...p, songReadState: "reading" };
}

/** This song was heard already, for another video: its words and what they made of it come with it. */
export function setHeardSong(p: Project, from: Project): Project {
  if (!p.song || !from.song || !from.songRead || from.songRead.source !== "live") return p;
  const mine = p.song.lyrics.length > 0;
  const { lyrics, known } = mine ? p.song : from.song;
  return pitchIdeas({ ...p, song: { ...p.song, lyrics, ...(known ? { known } : {}) }, songRead: from.songRead, songReadState: undefined });
}

/**
 * The live read is back: genre, mood, key and the songs it sounds like with what their videos do.
 * The energy curve stays the app's own, from the waveform. The plan ideas are pitched again with it.
 */
export function setLiveSongRead(
  p: Project,
  live: {
    genres: string[];
    moods: { name: string; score: number }[];
    bpm?: number;
    key?: string;
    energyLevel: SongRead["energyLevel"];
    energyMoves: boolean;
    voice: SongRead["voice"];
    lyrics?: HeardLine[];
    themes?: string[];
    band?: { player: string; plays: string }[];
    similar: { title: string; artist: string; videoUrl?: string; takeaways?: string[]; match?: "sound" | "words"; why?: string }[];
  },
): Project {
  if (!p.song) return p;
  const known = new Set(["aggressive", "energetic", "uplifting", "dark", "sad", "romantic", "chill", "sexy", "scary"]);
  const read: SongRead = {
    source: "live",
    // Counted from the file, not by ear: the number they see is the one it's cut to.
    bpm: Math.round(p.song.bpm),
    key: live.key,
    genres: live.genres.length ? live.genres : (p.songRead?.genres ?? []),
    moods: live.moods
      .filter((m) => known.has(m.name))
      .map((m) => ({ name: m.name as SongRead["moods"][number]["name"], score: m.score })),
    energy: p.songRead?.energy ?? [],
    energyLevel: live.energyLevel,
    energyMoves: live.energyMoves,
    voice: live.voice,
    themes: live.themes?.length ? live.themes.slice(0, 3) : p.songRead?.themes,
    band: live.band?.flatMap((b) => {
      const id = cleanBand([b.player])?.[0];
      return id ? [{ player: id, plays: b.plays }] : [];
    }),
    similar: live.similar.map((r) => ({
      title: r.title,
      artist: r.artist,
      videoUrl: r.videoUrl,
      takeaways: r.takeaways ?? [],
      match: r.match === "words" ? "words" : "sound",
      ...(r.match === "words" && r.why ? { why: r.why } : {}),
    })),
  };
  // An uploaded song comes with no words: the ones heard fill them in, so the shot calls, the
  // scenes and the captions all read the real lyrics. Words the artist already has stay theirs, and so do
  // the ones that were listened to up close.
  const heard = live.lyrics?.length ? heardAll(p.song, live.lyrics) : p.song.lyrics;
  const song = heard === p.song.lyrics ? p.song : { ...p.song, lyrics: heard };
  return pitchIdeas({ ...p, song, songRead: read, songReadState: undefined });
}

/** The live read didn't come back: the quick read stays, and the plan goes on without it. */
export function songReadFailed(p: Project): Project {
  return { ...p, songReadState: "failed" };
}

/** One of the artist's own ideas, in their words. */
export function addMyIdea(p: Project, text: string): Project {
  const pitch = text.trim().slice(0, 600);
  if (!pitch || p.planApproved) return p;
  const idea: PlanIdea = {
    id: uid("idea"),
    title: firstWords(pitch, 5),
    pitch,
    source: "mine",
  };
  return { ...p, planIdeas: [...(p.planIdeas ?? []), idea] };
}

export function removeIdea(p: Project, id: string): Project {
  if (p.planApproved) return p;
  return { ...p, planIdeas: (p.planIdeas ?? []).filter((i) => i.id !== id) };
}

/**
 * A video the artist wants it to feel like. Without the studio server the director can't watch it,
 * so it pitches from what links usually are; with Claude on, the server describes the real video.
 */
export function setInspiration(p: Project, url: string): Project {
  const link = url.trim().slice(0, 500);
  if (p.planApproved) return p;
  const others = (p.planIdeas ?? []).filter((i) => i.source !== "inspiration");
  if (!link) return { ...p, inspiration: undefined, planIdeas: others };
  const idea: PlanIdea = {
    id: uid("idea"),
    title: "Like the video you shared",
    pitch:
      "Same energy as the video you shared: its locations, its pace, its color. I match the cuts to your song and keep your performance front and center.",
    source: "inspiration",
  };
  return { ...p, inspiration: link, planIdeas: [...others, idea] };
}

/** The idea the plan is built from. It becomes the brief the director reads into scenes. */
export function pickIdea(p: Project, id: string): Project {
  const idea = (p.planIdeas ?? []).find((i) => i.id === id);
  if (!idea || p.planApproved) return p;
  const brief =
    idea.source === "inspiration" && p.inspiration
      ? `${idea.pitch} Reference: ${p.inspiration}`
      : idea.pitch;
  return { ...p, brief: brief.slice(0, 1200) };
}

// ---------- The song, in the artist's words ----------

export function setSongAbout(
  p: Project,
  about: string,
  message: string,
): Project {
  if (p.planApproved) return p;
  // The demo's read hears what the song is about from the artist's own words too.
  const songRead =
    p.song && p.songRead?.source === "demo"
      ? readSong(p.song, p.vibe ?? "Trap", { samples: p.songRead.similar.some((r) => r.sample), said: `${about} ${message}` })
      : p.songRead;
  return {
    ...p,
    songAbout: about.slice(0, 1500),
    songMessage: message.slice(0, 600),
    songRead,
  };
}

export function setMustHaves(p: Project, text: string): Project {
  if (p.planApproved) return p;
  return { ...p, mustHaves: text.slice(0, 800) };
}

export function addPlanRef(
  p: Project,
  image: { label: string; uri?: string; mediaId?: string },
): Project {
  if (p.planApproved) return p;
  const ref: RefImage = {
    id: uid("ref"),
    label: image.label,
    source: "upload",
    uri: image.uri,
    mediaId: image.mediaId,
  };
  return { ...p, planRefs: [...(p.planRefs ?? []), ref].slice(0, 8) };
}

export function removePlanRef(p: Project, id: string): Project {
  if (p.planApproved) return p;
  return { ...p, planRefs: (p.planRefs ?? []).filter((r) => r.id !== id) };
}

/** Each must-have on its own: split on lines, semicolons and "and also". */
export function mustHaveList(p: Pick<Project, "mustHaves">): string[] {
  return (p.mustHaves ?? "")
    .split(/\n|;|\band also\b/i)
    .map((x) => x.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((x) => x.length > 2)
    .slice(0, 6);
}

/** Everything the artist told the director, as one brief: the vision or picked idea, what the song is about, the must-haves. */
export function composeBrief(p: Project): string {
  const parts = [
    p.brief?.trim(),
    p.songAbout?.trim() ? `The song is about: ${p.songAbout.trim()}` : "",
    p.songMessage?.trim() ? `The message: ${p.songMessage.trim()}` : "",
    mustHaveList(p).length ? `Must have: ${mustHaveList(p).join("; ")}.` : "",
    p.follow ? "Shoot mine like the video I showed you, take for take." : "",
    p.wants?.length ? `From the video I showed you I want: ${p.wants.join("; ")}.` : p.inspiration ? `Reference video: ${p.inspiration}` : "",
    p.planRefs?.length
      ? `The artist attached ${p.planRefs.length} reference image${p.planRefs.length === 1 ? "" : "s"}.`
      : "",
    scoutBrief(p),
    formatBrief(p),
  ];
  return parts.filter(Boolean).join(" ").slice(0, 3000);
}

/** What they're making, in one line for the brief. */
export function formatBrief(p: Pick<Project, "format" | "backgrounds" | "songRead" | "follow">): string {
  const f = formatSummary(p);
  if (!f || f.mode === "music") return "";
  const takes = p.follow ? "in a few takes, all in the same place" : "one take";
  const what =
    f.mode === "live" ? `a live performance, ${takes}` : f.mode === "band" ? `a live band performance, ${takes}` : p.follow ? "a snippet made to stop the scroll" : "a snippet, one short take made to stop the scroll";
  const band = f.band ? ` The band: ${f.band}.` : "";
  return `Making ${what}${f.setup ? `: ${f.setup}` : ""}.${band}${f.place ? ` The place: ${f.place}` : ""}`;
}

/** The artist's real spots from the walkaround, in one line for the brief. */
export function scoutBrief(p: Pick<Project, "scout">): string {
  const spots = p.scout?.spots ?? [];
  if (!spots.length) return "";
  const list = spots
    .slice(0, 8)
    .map((s) => `${s.name} (${[s.what, s.light].filter(Boolean).join("; ")})`)
    .join(", ");
  return `Real spots the director saw on the walkaround: ${list}.`;
}

/** "I know at least one scene I wanna be on the moon" reads as "on the moon". */
export function mustHavePlace(want: string): string {
  const place = want
    .trim()
    .replace(/[.!]+$/, "")
    .replace(
      /^(i know |i want |i wanna |i need |there'?s |there has to be |gotta have |at least )+/i,
      "",
    )
    .replace(
      /^(one|1|a) (scene|shot|part)( where)?( i'?m| i| me)?( wanna| want to| gotta| have to)?( be)?\s*/i,
      "",
    );
  return place || want.trim();
}

/**
 * Makes sure every must-have lands in a scene: if no scene's prompt mentions it, the hook (or the
 * last scene not already holding one) becomes that place.
 */
export function applyMustHaves(p: Project): Project {
  const wants = mustHaveList(p);
  if (!wants.length) return p;
  let looks = { ...p.looks };
  const taken = new Set<string>();
  const scenes = scenesOf(p);
  for (const want of wants) {
    const key = want
      .toLowerCase()
      .replace(
        /\b(at least|one|a|an|the|scene|i|want|wanna|to|be|in|on|of|me|my|know|have|has|gotta|got)\b/g,
        " ",
      )
      .split(/\s+/)
      .filter((w) => w.length > 2);
    const hit = scenes.find((sc) => {
      const look = looks[sc.section.id];
      return look && key.some((k) => look.prompt.toLowerCase().includes(k));
    });
    if (hit) {
      taken.add(hit.section.id);
      continue;
    }
    // A scene kept as shot stays where it is: a must-have place goes to a switched scene.
    const free = (sc: Scene) => !taken.has(sc.section.id) && !looks[sc.section.id]?.real;
    const target =
      scenes.find((sc) => sc.section.kind === "hook" && free(sc)) ??
      [...scenes].reverse().find(free);
    const look = target && looks[target.section.id];
    if (!target || !look) continue;
    taken.add(target.section.id);
    const place = mustHavePlace(want);
    looks = {
      ...looks,
      [target.section.id]: {
        ...look,
        location: "custom",
        prompt: `${place.charAt(0).toUpperCase()}${place.slice(1)}. The artist asked for this. The camera stays with the performer.`,
      },
    };
  }
  return { ...p, looks };
}

// ---------- The part of the song ----------

/** The loudest stretch of the song of about `seconds`, from the waveform: usually the hook. */
export function smartSnippetStart(song: Song, seconds: number): number {
  const peaks = song.peaks ?? [];
  if (peaks.length < 4 || song.durationSec <= seconds) return 0;
  const per = song.durationSec / peaks.length;
  const win = Math.max(1, Math.round(seconds / per));
  let best = 0;
  let bestSum = -1;
  let sum = 0;
  for (let i = 0; i < peaks.length; i++) {
    sum += peaks[i];
    if (i >= win) sum -= peaks[i - win];
    if (i >= win - 1 && sum > bestSum) {
      bestSum = sum;
      best = i - win + 1;
    }
  }
  return Math.round(best * per * 100) / 100;
}

// ---------- Shot list ----------

export interface ShotListItem {
  scene: Scene;
  /** The words sung in this scene, if the song has lyrics. */
  lyrics: string;
  where: string;
  guide?: SetGuide;
}

export function shotList(p: Project): ShotListItem[] {
  return scenesOf(p).map((scene) => {
    return {
      scene,
      lyrics: wordsIn(p.song, scene.section),
      where: scene.look?.prompt ?? "",
      guide: p.guides?.[scene.index],
    };
  });
}

// ---------- Locations, generated before the shoot ----------

// ---------- The look every background shares ----------

const VIBE_MOOD: Record<string, string> = {
  Drill: "cold, gritty street energy with hard shadows",
  Trap: "flashy, high-energy, neon and luxury",
  Melodic: "dreamy and emotional, soft glowing light",
  "Boom bap": "classic golden-era feel, warm and textured",
  Dark: "moody and low-key, deep shadows",
};

/** Themes from the artist's own words, as mood words an image model can paint. Never their words themselves. */
const THEMES: [RegExp, string][] = [
  [/\b(money|rich|bands?|cash|racks?|bag|paid|millions?|luxury|bentley|lambo|rolex|drip)\b/, "luxury and money"],
  [/\b(love|girl|heart|baby|her|romance|miss you)\b/, "intimate and romantic"],
  [/\b(struggle|pain|grind|broke|hustle|came up|come up|from nothing|trenches|block|streets?)\b/, "hungry come-up energy, gritty"],
  [/\b(party|club|turn up|lit|dance|celebrate|vibe)\b/, "party energy, lights and motion"],
  [/\b(lost|grief|rip|died|gone|miss|tears|sad)\b/, "somber and reflective"],
  [/\b(god|faith|pray|blessed|heaven|church)\b/, "hopeful, light breaking through"],
  [/\b(won|win|winning|made it|top|boss|king|queen|champion|legend)\b/, "triumphant, larger than life"],
  [/\b(enemies|opps|war|revenge|haters?|smoke)\b/, "tense and confrontational"],
];

/** The mood of the song for its backgrounds: its vibe and up to two themes from what the artist said it's about. */
export function songMood(p: Project): string {
  const said = `${p.songAbout ?? ""} ${p.songMessage ?? ""}`.toLowerCase();
  const themes = THEMES.filter(([re]) => re.test(said)).map(([, mood]) => mood).slice(0, 2);
  const vibe = p.vibe ? VIBE_MOOD[p.vibe] : undefined;
  return [vibe, ...themes].filter(Boolean).join("; ");
}

/**
 * What every background in a video shares: the camera the artist picked (how it sees light, lens and
 * texture) and the mood of the song. Added to every generated background, so the scenes match each
 * other and the camera look the video is graded with.
 */
export function backgroundStyle(p: Project): string {
  const camera = cameraLook(p.cameraLook).prompt;
  const mood = songMood(p);
  return [camera, mood ? `Mood: ${mood}.` : ""].filter(Boolean).join(" ");
}

/** The prompt for the empty location: the scene's world with nobody in it, framed for where the artist will stand. */
export function locationPrompt(look: Look, guide?: SetGuide, style = "", aspect: "9:16" | "16:9" = "16:9"): string {
  const base =
    look.location === "custom"
      ? look.prompt
      : locationPreset(look.location as LocationKind).prompt;
  const clean = base
    .replace(/The camera stays with the performer\.?/i, "")
    .trim();
  const framing = guide
    ? ` ${guide.framing === "wide" ? "Wide shot" : guide.framing === "medium" ? "Medium shot" : "Close shot"}${guide.angle === "low" ? " from a low angle" : guide.angle === "high" ? " from a high angle" : ""} at ${guide.camera.height.toFixed(1)} m camera height, ${guide.lensMm}mm lens.`
    : "";
  const styled = style ? ` ${style}` : "";
  return `${clean} Empty, nobody in the frame: leave clear space in the center where the artist will stand.${framing}${styled} Natural color, no heavy grade. Photoreal, ${aspect === "9:16" ? "vertical 9:16" : "16:9"}, sharp, high detail.`;
}

const MAX_OPTIONS = 4;
const DEFAULT_OPTIONS = 2;

export function optionCount(p: Project): number {
  return Math.max(
    1,
    Math.min(MAX_OPTIONS, Math.round(p.locationCount ?? DEFAULT_OPTIONS)),
  );
}

/** `retry`: the artist didn't like the last set, so the server makes these with its backup model. */
function makeOptions(
  p: Project,
  scene: Scene,
  look: Look,
  count: number,
  note?: string,
  retry = false,
  from = 0,
): RefImage[] {
  const guide = p.guides?.[scene.index];
  const base = locationPrompt(look, guide, backgroundStyle(p), locationAspect(p));
  // A top-up counts on from the options already there, so option 3 is never option 1 again.
  return Array.from({ length: count }, (_, k) => k + from).map((i) => ({
    id: uid("ref"),
    label: `${sceneName(scene)}, option ${i + 1}`,
    source: "generated" as const,
    location: true,
    prompt: note
      ? `${base} Change: ${note.trim().slice(0, 300)}`
      : `${base}${i > 0 ? ` Variation ${i + 1}: a different angle and light on the same place.` : ""}`,
    ...(retry ? { retry: true } : {}),
    // Option 1 and option 2 come from two different image models on the studio server.
    option: i + 1,
  }));
}

/** The picked option becomes the scene's location: first reference for the switch. */
function withPicked(
  look: Look,
  picked: RefImage | undefined,
  maxRefs: number,
): Look {
  const others = look.refs.filter((r) => !r.location);
  return {
    ...look,
    refs: picked ? [picked, ...others].slice(0, Math.max(1, maxRefs)) : others,
  };
}

function libraryFor(
  p: Project,
  scene: Scene,
  options: RefImage[],
  now: number,
  label?: string,
): LibraryItem[] {
  return options.map((o, i) => ({
    id: uid("lib"),
    kind: "location" as const,
    label: label ? `${label}, option ${i + 1}` : o.label,
    scene: scene.index,
    art: scene.look?.location,
    refId: o.id,
    at: now,
  }));
}

/**
 * Generates background options for every scene (2 by default, 1 to 4). They are made before
 * anything is shot, so they never show the artist; the one the artist picks and locks is exactly
 * where they get switched into. Simulated here; the studio server makes real ones.
 */
export function makeLocations(p: Project, now = Date.now()): Project {
  let looks = { ...p.looks };
  let library = [...(p.library ?? [])];
  for (const scene of scenesOf(p)) {
    const look = looks[scene.section.id];
    // A scene kept as shot has nothing to switch into.
    if (!look || look.real || look.options?.length || look.refs.some((r) => r.location))
      continue;
    const options = makeOptions(p, scene, look, optionCount(p));
    looks = {
      ...looks,
      [scene.section.id]: {
        ...withPicked(look, options[0], p.switchSettings.maxRefs),
        options,
      },
    };
    library = library.concat(libraryFor(p, scene, options, now));
  }
  return { ...p, looks, library };
}

function updateScene(
  p: Project,
  sceneIndex: number,
  fn: (look: Look, scene: Scene) => Look,
): Project {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene?.look || p.shots.length > 0) return p;
  return {
    ...p,
    looks: { ...p.looks, [scene.section.id]: fn(scene.look, scene) },
  };
}

/** New options for one scene, optionally with the artist's note ("make it rain"). The old ones stay in the library. */
export function reviseLocation(
  p: Project,
  sceneIndex: number,
  note?: string,
  now = Date.now(),
): Project {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene?.look || scene.look.locationLocked || p.shots.length > 0) return p;
  const options = makeOptions(p, scene, scene.look, optionCount(p), note, true);
  const next = updateScene(p, sceneIndex, (look) => ({
    ...withPicked(look, options[0], p.switchSettings.maxRefs),
    options,
  }));
  return {
    ...next,
    library: [
      ...(next.library ?? []),
      ...libraryFor(
        p,
        scene,
        options,
        now,
        note
          ? `${sceneName(scene)}, "${note.trim().slice(0, 40)}"`
          : `${sceneName(scene)}, new set`,
      ),
    ],
  };
}

/** Same thing with no note: a fresh set of options. */
export function remakeLocation(
  p: Project,
  sceneIndex: number,
  now = Date.now(),
): Project {
  return reviseLocation(p, sceneIndex, undefined, now);
}

export function pickLocationOption(
  p: Project,
  sceneIndex: number,
  refId: string,
): Project {
  return updateScene(p, sceneIndex, (look) => {
    if (look.locationLocked) return look;
    const picked = look.options?.find((o) => o.id === refId);
    return picked ? withPicked(look, picked, p.switchSettings.maxRefs) : look;
  });
}

/** 1 to 4 options per scene. Unlocked scenes get topped up or trimmed to match. */
export function setLocationCount(
  p: Project,
  count: number,
  now = Date.now(),
): Project {
  const n = Math.max(1, Math.min(MAX_OPTIONS, Math.round(count)));
  let next: Project = { ...p, locationCount: n };
  if (!p.planApproved || p.shots.length > 0) return next;
  for (const scene of scenesOf(next)) {
    const look = scene.look;
    if (!look || look.locationLocked || !look.options) continue;
    if (look.options.length > n) {
      const kept = look.options.slice(0, n);
      const pickedId = locationRef(look)?.id;
      const picked = kept.find((o) => o.id === pickedId) ?? kept[0];
      next = updateScene(next, scene.index, (l) => ({
        ...withPicked(l, picked, p.switchSettings.maxRefs),
        options: kept,
      }));
    } else if (look.options.length < n) {
      const extra = makeOptions(next, scene, look, n - look.options.length, undefined, false, look.options.length);
      next = updateScene(next, scene.index, (l) => ({
        ...l,
        options: [...(l.options ?? []), ...extra],
      }));
      next = {
        ...next,
        library: [
          ...(next.library ?? []),
          ...libraryFor(next, scene, extra, now),
        ],
      };
    }
  }
  return next;
}

export function lockLocation(p: Project, sceneIndex: number): Project {
  return updateScene(p, sceneIndex, (look) =>
    locationRef(look) ? { ...look, locationLocked: true } : look,
  );
}

/**
 * Lock every scene's background in one go: the one picked, or option 1 where nothing was picked.
 * A live option that hasn't come back as an image yet waits; scenes kept as shot need none.
 */
export function lockAllLocations(p: Project): Project {
  let next = p;
  for (const scene of scenesOf(p)) {
    const look = scene.look;
    if (!look || look.locationLocked || isRealLook(p, look) || !look.options?.length) continue;
    const picked = locationRef(look) ?? look.options[0];
    if (p.pipeline === "live" && !picked.uri && !picked.mediaId && !picked.remoteUri) continue;
    next = updateScene(next, scene.index, (l) => ({ ...withPicked(l, picked, p.switchSettings.maxRefs), locationLocked: true }));
  }
  return next;
}

/** Scenes whose background still has to be locked before the camera comes out. */
export function locationsToLock(p: Project): number {
  return scenesOf(p).filter((s) => s.look && !s.look.locationLocked && !isRealLook(p, s.look)).length;
}

export function unlockLocation(p: Project, sceneIndex: number): Project {
  return updateScene(p, sceneIndex, (look) => ({
    ...look,
    locationLocked: false,
  }));
}

export function isLocationLocked(p: Project, sceneIndex: number): boolean {
  return !!scenesOf(p)[sceneIndex]?.look?.locationLocked;
}

export function allLocationsLocked(p: Project): boolean {
  const scenes = scenesOf(p);
  return scenes.length > 0 && scenes.every((s) => !!s.look?.locationLocked);
}

/** Swaps a scene's background for one of the artist's own images. Quality in, quality out. */
export function setOwnLocation(
  p: Project,
  sceneIndex: number,
  image: { label: string; uri?: string; mediaId?: string },
  now = Date.now(),
): Project {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene?.look || scene.look.locationLocked || p.shots.length > 0) return p;
  const ref: RefImage = {
    id: uid("ref"),
    label: image.label,
    source: "upload",
    location: true,
    uri: image.uri,
    mediaId: image.mediaId,
  };
  const next = updateScene(p, sceneIndex, (look) => ({
    ...withPicked(look, ref, p.switchSettings.maxRefs),
    options: [ref, ...(look.options ?? [])].slice(0, MAX_OPTIONS + 1),
  }));
  const item: LibraryItem = {
    id: uid("lib"),
    kind: "location",
    label: `${sceneName(scene)}, your image`,
    scene: sceneIndex,
    uri: image.uri,
    mediaId: image.mediaId,
    refId: ref.id,
    at: now,
  };
  return { ...next, library: [...(next.library ?? []), item] };
}

/** Location images the studio server still has to make: generated, with a prompt, no picture yet. */
export function locationsToMake(p: Project): RefImage[] {
  const seen = new Set<string>();
  return Object.values(p.looks)
    .flatMap((look) => [...(look.options ?? []), ...look.refs])
    .filter((r) => {
      if (
        !r.location ||
        r.source !== "generated" ||
        !r.prompt ||
        r.uri ||
        r.mediaId ||
        r.failed ||
        seen.has(r.id)
      )
        return false;
      seen.add(r.id);
      return true;
    });
}

/** A generated location came back: show it, and hand the provider's copy to the switch. */
export function setLocationImage(
  p: Project,
  refId: string,
  image: { uri?: string; remoteUri?: string; mediaId?: string },
): Project {
  let found = false;
  const patch = (r: RefImage) => {
    // Only an image still waiting takes the result: a late answer never replaces a newer choice.
    if (r.id !== refId || r.uri || r.mediaId) return r;
    found = true;
    return { ...r, uri: image.uri, remoteUri: image.remoteUri, mediaId: image.mediaId, failed: undefined };
  };
  const looks = Object.fromEntries(
    Object.entries(p.looks).map(([id, look]) => [
      id,
      {
        ...look,
        refs: look.refs.map(patch),
        options: look.options?.map(patch),
      },
    ]),
  );
  if (!found) return p;
  const library = (p.library ?? []).map((i) =>
    i.refId === refId ? { ...i, uri: image.uri, mediaId: image.mediaId ?? i.mediaId } : i,
  );
  return { ...p, looks, library };
}

/** Patches one background option wherever it appears. */
function patchRef(p: Project, refId: string, fn: (r: RefImage) => RefImage): Project {
  let found = false;
  const patch = (r: RefImage) => {
    if (r.id !== refId) return r;
    found = true;
    return fn(r);
  };
  const looks = Object.fromEntries(Object.entries(p.looks).map(([id, look]) => [id, { ...look, refs: look.refs.map(patch), options: look.options?.map(patch) }]));
  return found ? { ...p, looks } : p;
}

/** A background couldn't be made: the option says so and offers a retry. */
export function setLocationFailed(p: Project, refId: string, why: string): Project {
  return patchRef(p, refId, (r) => (r.uri || r.mediaId ? r : { ...r, failed: why || "It didn't come back." }));
}

/** Try a failed background again. */
export function retryLocation(p: Project, refId: string): Project {
  return patchRef(p, refId, (r) => ({ ...r, failed: undefined }));
}

/** The shape backgrounds are made in: the video's main frame (its first format). */
export function locationAspect(p: Pick<Project, "formats">): "9:16" | "16:9" {
  return isUpright(p) ? "9:16" : "16:9";
}

/** The video is shot with the phone held upright: its main format is taller than it is wide. */
export function isUpright(p: Pick<Project, "formats">): boolean {
  return p.formats[0] === "9:16" || p.formats[0] === "4:5";
}

export function locationRef(look: Look | undefined): RefImage | undefined {
  return look?.refs.find((r) => r.location);
}

/** Said wherever the artist picks a location. */
export const REF_QUALITY_NOTE =
  "Your new background will only look as good as this image. If it looks off here, it will look off in the video, so remake it or use your own before you shoot.";

// ---------- Set guides ----------

/** The words sung in a part of the song, if the song has lyrics. */
export function wordsIn(song: Song | undefined, part: { start: number; end: number }): string {
  return (song?.lyrics ?? [])
    .flatMap((l) => l.words)
    .filter((w) => w.t >= part.start && w.t < part.end)
    .map((w) => w.text)
    .join(" ");
}

/**
 * What the director reads in one scene to call its shot: what happens in it, its lyrics, what the
 * song is about, how hard the song hits there, and the shots already called before it.
 */
export function readScene(
  p: Project | undefined,
  scene: Scene,
  before: Framing[] = [],
): SceneRead {
  const prompt = scene.look?.prompt ?? "";
  // The plan adds the artist's mood to every scene; it reads like what the song is about, not like this scene.
  const cut = prompt.indexOf(" Mood: ");
  const plan = cut >= 0 ? prompt.slice(0, cut) : prompt;
  const mood = cut >= 0 ? prompt.slice(cut + 7) : "";
  const kind = scene.section.scene ? undefined : scene.section.kind;
  if (!p?.song) {
    return { index: scene.index, count: scene.index + 1, kind, plan, words: "", about: mood, tempo: "mid", before };
  }
  const song = p.song;
  const range = rangeOf(p);
  const scenes = scenesOf(p);
  const energyOf = (sc: Scene) => sceneEnergy(song.peaks, song.durationSec, range, sc.section);
  const energy = energyOf(scene);
  const peak =
    energy !== undefined &&
    scenes.length > 1 &&
    scenes.every((sc) => sc.index === scene.index || (energyOf(sc) ?? 0) < energy);
  return {
    index: scene.index,
    count: scenes.length,
    kind,
    plan,
    words: wordsIn(song, scene.section),
    // The song's mood reads like what it's about: lightly, across every scene.
    about: [p.songAbout, p.songMessage, mood, p.songRead ? moodWords(p.songRead) : ""].filter((x) => x?.trim()).join(". "),
    energy,
    peak,
    tempo: tempoBand(song),
    vibe: p.vibe,
    before,
  };
}

/** From the player furthest back to the wall. */
const BAND_ROOM_M = 0.6;

/**
 * The set guide for one scene: the director calls the shot (or keeps the one picked on purpose),
 * and everything else follows from it: where to stand, where the phone goes, how high, which zoom.
 */
export function guideFor(
  scene: Scene,
  p?: Project,
  before: Framing[] = [],
): SetGuide {
  const pick = callShot(readScene(p, scene, before), p?.shotCalls?.[scene.section.id]);
  // Wides stay straight on; tighter shots sit a half step off center, sides alternating.
  const side = pick.framing === "wide" ? 0 : scene.index % 2 === 0 ? 0.4 : -0.4;
  const light: SetGuide["light"] =
    pick.framing === "wide" && pick.angle === "low"
      ? "behind camera"
      : scene.index % 2 === 0
        ? "left"
        : "right";
  // A band needs somewhere to be: everybody who plays gets room behind the artist.
  const band = p && modeOf(p) === "band" ? bandOf(p) : undefined;
  const behind = band && Math.max(...band.map((id) => player(id).at[1])) + BAND_ROOM_M;
  const { say, to } = p?.shotCalls?.[scene.section.id] ?? {};
  const setup = p ? presetOf(p) : undefined;
  const guide = {
    ...buildGuide(scene.index, pick, { side, light, real: p ? isRealLook(p, scene.look) : false, upright: !!p && isUpright(p), behind, say, phone: setup?.phone }),
    ...(band ? { band } : {}),
    ...(to ? { to } : {}),
    ...(setup?.behind === "white" ? { room: "white" as const } : {}),
  };
  // A live or snippet setup says how to set it up before the guide's own steps. Where the phone goes in it is
  // for one take that never moves: following a video they showed, the take says that itself.
  if (!setup) return guide;
  const steps = say ? setup.setup.map((s) => (s.match(/[^.]+\.?/g) ?? []).filter((x) => !/^\s*(phone\b|it never moves)/i.test(x)).join("").trim()).filter(Boolean) : setup.setup;
  // One that's shot in bits says all of it itself: where the phone goes, and what they do.
  return { ...guide, steps: setup.bits ? steps : [...steps, ...guide.steps] };
}

/**
 * A scene's guide for a stand that turns with their face. Where they really are, it follows them and they walk the
 * move. Going somewhere else, here or switched by hand, it holds still: a place that's made around them has to turn
 * exactly when the phone does, and that's where it gives itself away.
 */
export function forTheirStand(p: Project, sceneIndex: number, guide: SetGuide): SetGuide {
  const scene = scenesOf(p)[sceneIndex];
  const elsewhere = !!p.room || !!p.byHand || (!!scene && !isRealLook(p, scene.look));
  return elsewhere ? onHeldStand(guide) : onFollowStand(guide, scene ? scene.section.end - scene.section.start : 0);
}

export function makeGuides(p: Project): Project {
  const guides: SetGuide[] = [];
  for (const scene of scenesOf(p))
    guides.push(guideFor(scene, p, guides.map((g) => g.framing)));
  return { ...p, guides };
}

/**
 * A scene's shot can change until the scene is locked or the shoot is wrapped. A scene that already
 * has takes can change too: shot again at another framing, it gives the editor coverage.
 */
export function canChangeShot(p: Project, sceneIndex: number): boolean {
  return !!scenesOf(p)[sceneIndex] && !p.shootLocked && !isSceneLocked(p, sceneIndex);
}

/**
 * Picks a scene's shot on purpose: the director in the plan, or the artist. Before the plan locks
 * it waits for the set guides; after, the scene's guide is made again around it.
 */
export function setSceneShot(
  p: Project,
  sceneIndex: number,
  framing: Framing,
  opts: { by?: "director" | "artist"; angle?: ShotAngle; why?: string } = {},
): Project {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene || !canChangeShot(p, sceneIndex)) return p;
  const why = opts.why?.trim().slice(0, 200);
  const now = p.guides?.[sceneIndex] ?? p.shotCalls?.[scene.section.id];
  // A take that follows a video they showed is shot the way that one was, until they say different themselves.
  if (opts.by === "director" && now?.say) return p;
  if (now?.framing === framing && (!opts.angle || now.angle === opts.angle) && !why) return p;
  const by = opts.by ?? "artist";
  // The artist's pick never erases the director's: the suggestion stays marked, to come back to.
  const suggested = by === "artist" ? suggestedShot(p, sceneIndex) : undefined;
  const call: ShotCall = {
    framing,
    by: suggested?.framing === framing ? "director" : by,
    ...(opts.angle ? { angle: opts.angle } : {}),
    ...(why ? { why } : suggested?.framing === framing ? { why: suggested.why } : {}),
    ...(suggested ? { suggested } : {}),
  };
  const next: Project = {
    ...p,
    shotCalls: { ...(p.shotCalls ?? {}), [scene.section.id]: call },
    // The phone goes somewhere else now: whatever was set up for the old shot gets set again.
    ...(p.setUp?.scene === sceneIndex && p.setUp.phone ? { setUp: { ...p.setUp, phone: false } } : {}),
  };
  if (!p.guides?.length) return next;
  const guides = p.guides.slice();
  guides[sceneIndex] = guideFor(
    scene,
    next,
    guides.slice(0, sceneIndex).map((g) => g.framing),
  );
  return { ...next, guides };
}

/** What the director suggests for a scene, close or wide, from its words and how hard the song hits there. */
export function suggestedShot(p: Project, sceneIndex: number): { framing: Framing; why: string } | undefined {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene) return undefined;
  const call = p.shotCalls?.[scene.section.id];
  const guide = p.guides?.[sceneIndex];
  // The guide the director made is its suggestion, word for word, and for the stand they've got.
  if (!call?.suggested && guide?.by === "director")
    return { framing: guide.framing, why: standFollows(p) ? forTheirStand(p, sceneIndex, guide).why : guide.why };
  const before = (p.guides ?? []).slice(0, sceneIndex).map((g) => g.framing);
  return suggestShot(readScene(p, scene, before), call);
}

/** The recorder's label for a scene: "Scene 2 · Rooftop · take 3 · Close-up 2x". */
export function recordLabel(p: Project, sceneIndex: number): string | undefined {
  const scene = scenesOf(p)[sceneIndex];
  if (!scene) return undefined;
  const guide = p.guides?.[sceneIndex];
  return [
    scene.take ? `Take ${sceneIndex + 1}` : sceneName(scene),
    `${scene.take ? "try" : "take"} ${takesFor(p, sceneIndex).length + 1}`,
    guide ? `${FRAMING_NAME[guide.framing]} ${zoomLabel(guide)}` : "",
    // The pose is the one thing that's easy to forget once the song starts.
    guide?.pose === "sit" ? "seated" : guide?.pose === "hang" ? "hanging on" : guide?.pose === "lean" ? "leaning" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Everything the shoot needs, made when the plan locks: a set guide and an empty location for every scene. */
export function prepareShoot(p: Project, now = Date.now()): Project {
  if (!p.song) return p;
  // Shooting where you are: set guides, no backgrounds to make.
  if (isReal(p)) return makeGuides(p);
  return makeLocations(makeGuides(applyMustHaves(p)), now);
}

/** The artist shoots where they are: no new backgrounds, no switch. */
export function isReal(p: Pick<Project, "backgrounds">): boolean {
  return p.backgrounds === "real";
}

/** A scene the switch never sees: the whole video is shot where you are, or this scene is kept as shot. */
export function isRealLook(p: Pick<Project, "backgrounds">, look: Look | undefined): boolean {
  return isReal(p) || !!look?.real;
}

export function isRealScene(p: Project, sceneIndex: number): boolean {
  return isRealLook(p, scenesOf(p)[sceneIndex]?.look);
}

export function isRealSection(p: Project, sectionId: string): boolean {
  return isRealLook(p, p.looks[sectionId]);
}

/** No scene goes through the switch, so the switch step is skipped and nothing is sent to it. */
export function nothingToSwitch(p: Project): boolean {
  if (isReal(p)) return true;
  const scenes = scenesOf(p);
  return scenes.length > 0 && scenes.every((sc) => !!sc.look?.real);
}

/** One scene on the shoot timeline: where it happens, whether it's switched, and how far along it is. */
export interface TimelineScene {
  index: number;
  start: number;
  end: number;
  /** Where it happens, in a few words. */
  title: string;
  /** Goes through the switch into a new place. False: kept as shot. */
  switched: boolean;
  /** Where to film it. */
  spot?: string;
  framing?: Framing;
  takes: number;
  /** The artist locked the scene. */
  shot: boolean;
  /** Ready to shoot: its background is locked, or it's kept as shot. */
  ready: boolean;
}

/** The planned shoot in order, every scene marked switched or kept as shot. */
export function shootTimeline(p: Project): TimelineScene[] {
  return scenesOf(p).map((scene) => {
    const look = scene.look;
    const switched = !isRealLook(p, look);
    const where = !look
      ? "Not planned yet"
      : !switched && look.spot
        ? firstWords(look.spot, 5)
        : look.location === "custom"
          ? firstWords(look.prompt, 5)
          : locationTitle(look.location);
    return {
      index: scene.index,
      start: scene.section.start,
      end: scene.section.end,
      title: where,
      switched,
      spot: look?.spot,
      framing: p.guides?.[scene.index]?.framing ?? p.shotCalls?.[scene.section.id]?.framing,
      takes: takesFor(p, scene.index).length,
      shot: isSceneLocked(p, scene.index),
      ready: !switched || !!look?.locationLocked || !look?.options?.length,
    };
  });
}

/**
 * When scenes can be switched into new places, if they can't yet on the studio this video runs on
 * ("early January"). Undefined when the switch is open, and in the demo, where it's simulated.
 */
export function switchOpens(p: Pick<Project, "pipeline" | "live">): string | undefined {
  return p.pipeline === "live" && p.live?.switch === false ? p.live.switchSoon || "soon" : undefined;
}

/**
 * Switch backgrounds or shoot where you are. Asked first in the plan, since everything after it
 * depends on it: the backgrounds to pick, the set guide, and whether there's a switch at all.
 * Until the switch opens there's only one answer.
 */
export function setBackgrounds(p: Project, mode: "new" | "real"): Project {
  if (p.planApproved || p.backgrounds === mode || (mode === "new" && switchOpens(p))) return p;
  return { ...p, backgrounds: mode };
}

/**
 * The frame the video is shot for: phone upright or phone sideways. It goes first in the video's
 * formats, so the set guides, the preview and the export all follow it; the finished video still
 * exports to any other. Open until there's footage, or backgrounds made for the other shape.
 */
export function canChangeFormat(p: Project): boolean {
  return !p.job && p.takes.length === 0 && p.clips.length === 0 && (!p.planApproved || isReal(p));
}

export function setShootFormat(p: Project, format: Format): Project {
  if (p.formats[0] === format || !canChangeFormat(p)) return p;
  const next: Project = { ...p, formats: [format], exportState: { ...p.exportState, formats: [format] } };
  // Where the phone goes depends on how it's held.
  return p.guides?.length ? makeGuides(next) : next;
}

// ---------- Shooting scene by scene ----------

/**
 * A scene's takes: the ones shot for it. With none of its own, footage that runs straight through it
 * counts (a long take from the scene before, or a clip the artist brought in).
 */
export function takesFor(p: Project, sceneIndex: number): Take[] {
  const own = p.takes.filter((t) => t.scene === sceneIndex);
  if (own.length) return own;
  const scene = scenesOf(p)[sceneIndex];
  if (!scene) return own;
  const { start, end } = scene.section;
  return p.takes.filter((t) => Math.min(end, t.end) - Math.max(start, t.start) >= (end - start) * 0.9);
}

export function isSceneLocked(p: Project, sceneIndex: number): boolean {
  return !!p.sceneLocks?.[sceneIndex];
}

/** The artist is happy with a scene. The AI editor will pick the best take from what's there. */
export function lockScene(p: Project, sceneIndex: number): Project {
  if (p.shootLocked || takesFor(p, sceneIndex).length === 0) return p;
  return { ...p, sceneLocks: { ...(p.sceneLocks ?? {}), [sceneIndex]: true } };
}

export function unlockScene(p: Project, sceneIndex: number): Project {
  if (p.shootLocked || !p.sceneLocks?.[sceneIndex]) return p;
  const locks = { ...p.sceneLocks };
  delete locks[sceneIndex];
  return { ...p, sceneLocks: locks };
}

export function allScenesLocked(p: Project): boolean {
  const scenes = scenesOf(p);
  return scenes.length > 0 && scenes.every((s) => isSceneLocked(p, s.index));
}

/** The next scene still to shoot, in order. */
export function nextScene(p: Project): Scene | undefined {
  const scenes = scenesOf(p);
  // Retakes go in the order the director lined them up: everything at one spot, then the next.
  for (const i of p.retakeOrder ?? []) if (scenes[i] && !isSceneLocked(p, i)) return scenes[i];
  return scenes.find((s) => !isSceneLocked(p, s.index));
}

/**
 * The AI editor's pick for a scene: the take that covers the most of it, without a note from the
 * director, and the latest when they tie (artists get better as they go).
 */
export function bestTake(p: Project, sceneIndex: number): Take | undefined {
  return rankTakes(p, sceneIndex)[0];
}

/** A scene's takes, the AI editor's favorite first. */
function rankTakes(p: Project, sceneIndex: number): Take[] {
  const scene = scenesOf(p)[sceneIndex];
  const takes = takesFor(p, sceneIndex);
  if (!scene || takes.length === 0) return [];
  const { start, end } = scene.section;
  const cover = (t: Take) =>
    Math.max(0, Math.min(end, t.end) - Math.max(start, t.start)) /
    Math.max(0.001, end - start);
  // The director watched it: a keeper climbs, "run it back" drops like a flagged take.
  const review = (t: Take) => (t.review?.verdict === "keep" ? 5 : t.review?.verdict === "again" ? -25 : 0);
  const score = (t: Take) => (t.kept ? 1000 : 0) + cover(t) * 100 - (t.flag ? 30 : 0) + review(t) + t.n * 0.01;
  return takes.slice().sort((a, b) => score(b) - score(a));
}

/**
 * The takes that carry a scene in the cut: the AI editor's best take and, when the scene was shot
 * again at another framing, the best clean take of that framing too. The cut moves between them on the beat.
 */
export function coverageTakes(p: Project, sceneIndex: number): Take[] {
  const ranked = rankTakes(p, sceneIndex);
  const out: Take[] = [];
  const seen = new Set<string>();
  for (const take of ranked) {
    const key = take.bit ?? take.framing ?? "";
    if (seen.has(key) || (out.length > 0 && take.flag)) continue;
    seen.add(key);
    out.push(take);
  }
  return out;
}

/**
 * Screenshots pulled from each scene's best take, matched to the scene planned for it. Takes are
 * shot for one scene at a time, so the match is automatic. These become the start frames.
 */
export interface AutoStill {
  scene: number;
  takeId: string;
  /** Song time of the frame. */
  t: number;
  thumb?: string;
  /** The planned empty location it gets switched into. */
  location?: RefImage;
}

export function autoStills(p: Project): AutoStill[] {
  const out: AutoStill[] = [];
  for (const scene of scenesOf(p)) {
    // Start frames are for the switch: a scene kept as shot has nothing to match.
    if (isRealLook(p, scene.look)) continue;
    const take = bestTake(p, scene.index);
    if (!take) continue;
    const from = Math.max(scene.section.start, take.start);
    const to = Math.min(scene.section.end, take.end);
    out.push({
      scene: scene.index,
      takeId: take.id,
      t: Math.round(((from + to) / 2) * 100) / 100,
      thumb: take.thumb,
      location: locationRef(scene.look),
    });
  }
  return out;
}

/** A switch preview for this scene is due: none yet, or its take or background changed since. */
export function previewDue(p: Project, still: AutoStill): boolean {
  const have = p.previews?.[still.scene];
  if (!still.location) return false;
  if (!have) return true;
  if (have.state === 'making') return false;
  return have.takeId !== still.takeId || have.refId !== still.location.id;
}

export function setPreview(p: Project, scene: number, preview: SwitchPreview | undefined): Project {
  const previews = { ...(p.previews ?? {}) };
  if (preview) previews[scene] = preview;
  else delete previews[scene];
  return { ...p, previews };
}

// ---------- Camera look ----------

export function setCameraLook(p: Project, id: CameraLookId): Project {
  if (p.final.locked) return p;
  return { ...p, cameraLook: cameraLook(id).id, cameraPicked: true };
}

// ---------- Library ----------

export function addToLibrary(
  p: Project,
  item: Omit<LibraryItem, "id" | "at">,
  now = Date.now(),
): Project {
  return {
    ...p,
    library: [...(p.library ?? []), { ...item, id: uid("lib"), at: now }],
  };
}

/** The library, newest first, with the stills from the shoot added in. */
export function libraryView(p: Project): LibraryItem[] {
  const stills: LibraryItem[] = autoStills(p).map((s) => ({
    id: `still-${s.takeId}-${s.scene}`,
    kind: "still",
    label: `Scene ${s.scene + 1}, screenshot from your best take`,
    scene: s.scene,
    uri: s.thumb,
    at: 0,
  }));
  return [...(p.library ?? [])].sort((a, b) => b.at - a.at).concat(stills);
}

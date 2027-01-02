import { create } from "zustand";

import {
  addUserMessage,
  approvePlan,
  noteBasicGuidance,
  connectLive,
  resumeSwitch,
  setScout,
  setTakeReview,
  setVideoLength,
} from "@/engine/actions";
import { applyReply, replyLocally } from "@/engine/agent";
import { relineAnime } from "@/engine/anime";
import { lockPlan as lockPlanHere, planFromBrief } from "@/engine/brief";
import { bitsOf, guideNow } from "@/engine/bits";
import { noBroll } from "@/engine/fixes";
import { modeOf } from "@/engine/formats";
import {
  autoStills,
  isRealLook,
  locationAspect,
  locationsToMake,
  mustHaveList,
  previewDue,
  scenesOf,
  setLiveSongRead,
  setLocationFailed,
  setLocationImage,
  setPreview,
  songReadFailed,
  startSongRead,
} from "@/engine/production";
import { drawnKind, kindOf } from "@/engine/pricing";
import { songToSend } from "@/media/audio";
import { frameAt, framesFromVideo } from "@/media/frames";
import { mediaBlob, saveMedia } from "@/media/library";
import { useApp } from "@/engine/store";
import { recentChat, summarize } from "@/engine/summary";
import type { Project, UpscaleLook, VideoLength } from "@/engine/types";

import {
  askDirector,
  cleanUrl,
  makeReference,
  makeSwitchPreview,
  getCaps,
  openDirectorCall,
  reviewTakeLive,
  scoutSpots,
  putFile,
  readSongLive,
  readSongSent,
  songUpload,
  sameOriginServer,
  savedSession,
  savedServer,
  saveServer,
  StudioError,
  toLiveCaps,
  type DirectorCallToken,
  type DirectorRef,
  type ServerCaps,
  type ServerConfig,
} from "./client";
import { directorRef } from "./cast";
import { projectForDirector } from "./prices";
import { resumeAnime } from "./anime";
import { pickUp, runSfx, type RunnerHost } from "./runner";
import { plainWords } from "@/engine/whitelabel";

// The app's connection to the studio server: whether one is connected, what it can run,
// and the glue that sends live jobs and chat messages its way.

export type ServerStatus = "off" | "checking" | "on" | "locked" | "error";

interface ServerState {
  status: ServerStatus;
  config?: ServerConfig;
  caps?: ServerCaps;
  /** Why the last connection attempt did not work. */
  error?: string;
  /** Projects waiting on the director's answer. */
  thinking: Record<string, boolean>;
  /** The project whose latest take the director is watching back. */
  watching?: string;
}

export const useServer = create<ServerState>(() => ({
  status: "off",
  thinking: {},
}));

export const host: RunnerHost = {
  project: (id) => useApp.getState().projects[id],
  apply: (id, fn) => useApp.getState().apply(id, fn),
  all: () => Object.values(useApp.getState().projects),
};

/** Whether the studio takes songs apart right now. */
export const canSplit = (s: ServerState = useServer.getState()): boolean => s.status === "on" && !!s.caps?.split;

function liveConfig(): ServerConfig | undefined {
  const s = useServer.getState();
  return s.status === "on" ? s.config : undefined;
}

/**
 * True when a signed-in artist's balance on the server pays for this video, so the app charges
 * nothing itself. The owner's access code and the demo keep the app's own count.
 */
export function paidOnServer(p: Pick<Project, "pipeline"> | undefined): boolean {
  const s = useServer.getState();
  return !!p && p.pipeline === "live" && s.status === "on" && !!s.config?.session && !s.config.key;
}

/**
 * The server config for one video's live calls: a signed-in artist's first paid step charges it, for
 * what it is (engine/pricing.ts). Before there's a plan, a video is priced as one shot where they are.
 */
export function forProject(
  cfg: ServerConfig | undefined,
  p: (Pick<Project, "id" | "backgrounds"> & Partial<Project>) | undefined,
): ServerConfig | undefined {
  if (!cfg || !p) return cfg;
  return { ...cfg, project: p.id, kind: p.song && p.looks ? kindOf(p as Project) : p.anime ? drawnKind(p.anime.seconds) : p.backgrounds === "new" ? "switched" : "video" };
}

/** Brings projects in line with the server: new work goes live, interrupted switches resume, live jobs get picked up. */
function reconcile(): void {
  const server = useServer.getState();
  if (server.status === "checking") return;
  const cfg = liveConfig();
  const caps = cfg && server.caps ? toLiveCaps(server.caps) : undefined;
  const app = useApp.getState();
  for (const id of app.order) {
    const p = app.projects[id];
    if (!p || p.isSample) continue;
    if (caps && !p.job)
      app.apply(id, (x) => connectLive(x, caps));
    if (cfg && p.pipeline === "live" && !p.job)
      app.apply(id, (x) => resumeSwitch(x));
    const now = useApp.getState().projects[id];
    if (now?.job?.external) pickUp(host, forProject(cfg, now), now);
    if (cfg && now?.anime) resumeAnime(host, forProject(cfg, now)!, now);
  }
}

/** Puts a new video on the studio server right away, so its very first step already runs live. */
export function goLive(projectId: string): void {
  const server = useServer.getState();
  const cfg = liveConfig();
  const caps = cfg && server.caps ? toLiveCaps(server.caps) : undefined;
  if (caps) useApp.getState().apply(projectId, (x) => connectLive(x, caps));
}

let started = false;
let scheduled = false;

/** Call once when the app starts. */
export function startSession(): void {
  if (started) return;
  started = true;
  useApp.subscribe(() => {
    // Coalesce bursts of store updates into one pass.
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      reconcile();
    }, 50);
  });
  void connectServer();
}

/**
 * Connects to a studio server. With no argument it tries the saved one, then a server deployed with the web app.
 * Resolves with the new status.
 */
export async function connectServer(input?: {
  url: string;
  key?: string;
}): Promise<ServerStatus> {
  const candidates: ServerConfig[] = [];
  // A signed-in artist's session goes along wherever there's no access code.
  const session = savedSession();
  const withSession = (c: ServerConfig): ServerConfig =>
    c.key || !session ? c : { ...c, session };
  if (input)
    candidates.push(
      withSession({
        url: cleanUrl(input.url),
        key: input.key?.trim() || undefined,
      }),
    );
  else {
    const saved = savedServer();
    if (saved) candidates.push(withSession(saved));
    const here = sameOriginServer();
    if (here && here !== saved?.url)
      candidates.push(withSession({ url: here, key: saved?.key }));
  }
  if (candidates.length === 0 || !candidates[0].url) {
    useServer.setState({
      status: "off",
      config: undefined,
      caps: undefined,
      error: undefined,
    });
    return "off";
  }

  useServer.setState({ status: "checking", error: undefined });
  let last: { status: ServerStatus; error?: string; config?: ServerConfig } = {
    status: "off",
  };
  for (const config of candidates) {
    try {
      const caps = await getCaps(config);
      // The session is kept on its own; the saved server is just the address and any access code.
      saveServer({ url: config.url, key: config.key });
      useServer.setState({
        status: "on",
        config,
        caps,
        error: caps.switch?.error,
      });
      reconcile();
      return "on";
    } catch (err) {
      const locked =
        err instanceof StudioError && err.code === "BAD_ACCESS_CODE";
      last = {
        status: locked ? "locked" : "error",
        error:
          err instanceof Error
            ? err.message
            : "The studio server could not be reached.",
        config,
      };
      if (locked) break;
    }
  }
  // A silent first try (nothing typed in, nothing saved) that finds no server, or a server that
  // wants a sign-in from someone who isn't signed in, just means demo mode.
  const quiet = !input && !savedServer() && !session;
  useServer.setState(
    quiet
      ? { status: "off", config: undefined, caps: undefined, error: undefined }
      : {
          status: last.status,
          config: last.config,
          caps: undefined,
          error: last.error,
        },
  );
  reconcile();
  return quiet ? "off" : last.status;
}

export function disconnectServer(): void {
  saveServer(undefined);
  useServer.setState({
    status: "off",
    config: undefined,
    caps: undefined,
    error: undefined,
  });
}

/** True when Claude answers the chat for this project. */
export function directorIsLive(p: Project | undefined): boolean {
  const s = useServer.getState();
  return !!p && !p.isSample && s.status === "on" && !!s.caps?.director;
}

/** True when the director can look at the walkaround and the takes. */
export function directorCanSee(p: Project | undefined): boolean {
  return directorIsLive(p) && !!useServer.getState().caps?.director?.eyes;
}

/** True when the connected server can put the director on screen face to face. */
export function useDirectorFace(): boolean {
  return useServer((s) => s.status === "on" && !!s.caps?.director?.face);
}

/** The server config for this video, when the studio server is connected. */
export function studioFor(projectId: string): ServerConfig | undefined {
  return forProject(liveConfig(), useApp.getState().projects[projectId]);
}

/**
 * Gets one director on the line, about this video or before there is one. Hands back the server to
 * keep talking through, so a call that outlives a screen keeps its own.
 */
export async function openCall(projectId: string | undefined, who: DirectorRef, tall: boolean, about?: { live?: boolean; project?: Record<string, unknown>; known?: unknown }): Promise<{ cfg: ServerConfig; token: DirectorCallToken }> {
  const cfg = projectId ? studioFor(projectId) : liveConfig();
  if (!cfg) throw new StudioError("Sign in to talk to your director.", 401, "SIGN_IN");
  return { cfg, token: await openDirectorCall(cfg, { ...who, tall, ...about }) };
}

const previewing = new Set<string>();

/** An image as a data URL: data URLs pass through, saved media and links are read. */
async function asDataUrl(ref: { uri?: string; mediaId?: string }): Promise<string | undefined> {
  if (ref.uri?.startsWith('data:')) return ref.uri;
  const blob = ref.mediaId ? await mediaBlob(ref.mediaId) : ref.uri ? await fetch(ref.uri).then((r) => (r.ok ? r.blob() : undefined)).catch(() => undefined) : undefined;
  if (!blob) return undefined;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

/**
 * Switch previews: for each scene with a best take and a locked background, the artist's frame is
 * put into that background so they see themselves switched before anything renders. Made once per
 * take and background; a new best take or a new background makes a new one.
 */
export function makeSwitchPreviews(projectId: string): void {
  const cfg = studioFor(projectId);
  const p0 = useApp.getState().projects[projectId];
  if (!cfg || !p0 || !useServer.getState().caps?.preview || typeof document === "undefined") return;
  const apply = useApp.getState().apply;
  const aspect = locationAspect(p0);
  for (const still of autoStills(p0)) {
    const key = `${projectId}:${still.scene}`;
    if (previewing.has(key) || !previewDue(p0, still) || !still.location) continue;
    const take = p0.takes.find((t) => t.id === still.takeId);
    if (!take?.mediaId) continue;
    const base = { takeId: still.takeId, refId: still.location.id, at: Date.now() };
    previewing.add(key);
    apply(projectId, (p) => setPreview(p, still.scene, { ...base, state: "making" }));
    void (async () => {
      try {
        const blob = await mediaBlob(take.mediaId!);
        const person = blob ? await frameAt(blob, take.mediaOffsetSec + (still.t - take.start)) : undefined;
        const place = await asDataUrl(still.location!);
        if (!person || !place) throw new Error("missing");
        const out = await makeSwitchPreview(cfg, { person, place, aspect });
        const mediaId = await saveMedia(out.dataUrl, "ref");
        apply(projectId, (p) => setPreview(p, still.scene, { ...base, state: "ready", mediaId }));
      } catch {
        apply(projectId, (p) => setPreview(p, still.scene, { ...base, state: "failed" }));
      } finally {
        previewing.delete(key);
      }
    })();
  }
}

/** Sound effects can be made for this video's cutaways. */
export function canMakeSfx(projectId: string): boolean {
  return !!studioFor(projectId) && !!useServer.getState().caps?.sfx;
}

/** Makes sound effects for every kept cutaway that has a clip and no sound yet. */
export function makeSoundEffects(projectId: string): void {
  const cfg = studioFor(projectId);
  if (!cfg || !useServer.getState().caps?.sfx) return;
  void runSfx(host, cfg, projectId).catch(() => undefined);
}

function thinkingOn(projectId: string, on: boolean): void {
  useServer.setState((s) => ({ thinking: { ...s.thinking, [projectId]: on } }));
}

/**
 * The walkaround is done: the director looks at the frames (in order) and what the artist said,
 * then names their spots and pitches how to use them. Its pitch lands in the chat.
 */
export async function scoutWalkaround(projectId: string, images: string[], said?: string): Promise<boolean> {
  const cfg = studioFor(projectId);
  const project = useApp.getState().projects[projectId];
  if (!cfg || !project || !directorCanSee(project) || images.length === 0) return false;
  thinkingOn(projectId, true);
  try {
    const out = await scoutSpots(cfg, { project: summarize(project), images: images.slice(0, 16), said: said?.trim() || undefined });
    // What each spot looks like stays on this device, for the storyboard: shot where they are, that's what the shot is.
    const spots = await Promise.all(
      out.spots.map(async ({ frame, ...spot }) => {
        const still = frame ? images[frame - 1] : undefined;
        const photoId = still ? await fetch(still).then((r) => r.blob()).then((x) => saveMedia(x, "ref")).catch(() => undefined) : undefined;
        return { ...spot, ...(photoId ? { photoId } : {}) };
      }),
    );
    useApp.getState().apply(projectId, (p) => setScout(p, { spots, pitch: out.pitch, said }));
    return true;
  } catch {
    return false;
  } finally {
    thinkingOn(projectId, false);
  }
}

/**
 * A take just landed: the director looks at frames of it against how the scene was planned, then
 * says keep it or run it back. The note lands in the chat (and is said out loud when on a call).
 * Resolves with whether there was a verdict.
 * Web only for now: the phone app doesn't read frames from saved takes yet.
 */
export async function reviewTake(projectId: string, takeId: string): Promise<boolean> {
  const cfg = studioFor(projectId);
  const project = useApp.getState().projects[projectId];
  const take = project?.takes.find((t) => t.id === takeId);
  if (!cfg || !project || !take?.mediaId || !directorCanSee(project)) return false;
  // On a call, "you're watching it back" comes before the verdict does.
  useServer.setState({ watching: projectId });
  const done = () => useServer.setState((s) => (s.watching === projectId ? { watching: undefined } : s));
  const blob = await mediaBlob(take.mediaId);
  const images = blob ? await framesFromVideo(blob, 6, 640).catch(() => [] as string[]) : [];
  if (images.length === 0) {
    done();
    return false;
  }
  const scene = take.scene === undefined ? undefined : scenesOf(project)[take.scene];
  const guide = take.scene === undefined ? undefined : guideNow(project, take.scene);
  const bit = bitsOf(project).find((b) => b.id === take.bit);
  const plan = {
    framing: guide?.framing ?? take.framing,
    angle: guide?.angle,
    pose: guide?.pose,
    zoom: guide?.zoom,
    cameraHeight: guide?.camera.height,
    why: guide?.why,
    where: scene?.look?.prompt?.slice(0, 200),
    spot: scene?.look?.spot,
    switched: scene ? !isRealLook(project, scene.look) : undefined,
    stage: scene?.look?.stage,
    // One of a few quick shots of the same part: what they were told to do in this one.
    // Or the walk they brought to it, on a stand that turns with them.
    ...(bit ? { doing: `${bit.title}: ${bit.say}` } : guide?.walk ? { doing: guide.walk.say } : {}),
  };
  const n = take.scene === undefined ? take.n : project.takes.filter((t) => t.scene === take.scene).findIndex((t) => t.id === take.id) + 1;
  try {
    const out = await reviewTakeLive(cfg, {
      project: summarize(project),
      take: { n, scene: take.scene === undefined ? undefined : take.scene + 1, seconds: Math.round(take.end - take.start), plan },
      images,
      ...directorRef(),
    });
    // The exact frame a correction is about goes with the note.
    const pickedFrame = out.verdict && out.frame ? images[out.frame - 1] : undefined;
    const frameMediaId = pickedFrame ? await saveMedia(pickedFrame, "ref").catch(() => undefined) : undefined;
    useApp.getState().apply(projectId, (p) => setTakeReview(p, takeId, { verdict: out.verdict, note: out.note, fix: out.fix, frameMediaId, face: out.face }));
    return !!out.verdict;
  } catch {
    // The take stays; the director just didn't get a look at it.
    return false;
  } finally {
    done();
  }
}

const NO_LOOKS: UpscaleLook[] = [];

/** The Topaz looks the connected server can upscale 1440p and 4K with. Empty when there is no such server. */
export function useUpscaleLooks(): UpscaleLook[] {
  return useServer((s) => (s.status === "on" ? (s.caps?.upscale ?? NO_LOOKS) : NO_LOOKS));
}

/** The connected server, when it can upscale with `look`. */
export function upscaleServer(
  look: UpscaleLook,
  project?: Pick<Project, "id" | "backgrounds">,
): ServerConfig | undefined {
  const s = useServer.getState();
  return s.status === "on" && s.caps?.upscale?.includes(look)
    ? forProject(s.config, project)
    : undefined;
}

/**
 * The artist said something. Claude answers when the server has it; the built-in director answers
 * otherwise. `voice`: they said it out loud to the director's face, so the answer is written to be said.
 */
export function sendToDirector(projectId: string, input: string, opts: { voice?: boolean } = {}): void {
  const text = input.trim();
  if (!text) return;
  const app = useApp.getState();
  const cfg = forProject(liveConfig(), useApp.getState().projects[projectId]);
  const project = app.projects[projectId];
  if (!project) return;
  if (!cfg || !directorIsLive(project)) {
    app.send(projectId, text);
    return;
  }
  app.apply(projectId, (p) => addUserMessage(p, text));
  const setThinking = (on: boolean) =>
    useServer.setState((s) => ({
      thinking: { ...s.thinking, [projectId]: on },
    }));
  setThinking(true);
  const now = useApp.getState().projects[projectId];
  askDirector(cfg, {
    tone: directorTone(),
    project: projectForDirector(now),
    history: recentChat(now).slice(0, -1),
    text,
    voice: opts.voice,
    ...directorRef(),
  })
    .then(({ reply, commands, degraded }) =>
      useApp.getState().apply(projectId, (p) => (degraded ? noteBasicGuidance(replyLocally(p, text)) : applyReply(p, reply, commands))),
    )
    .catch(() =>
      useApp.getState().apply(projectId, (p) => noteBasicGuidance(replyLocally(p, text))),
    )
    .finally(() => {
      setThinking(false);
      makeLocations(projectId);
    });
}

/**
 * The director's live read of the artist's own song: the song goes up to the server's storage,
 * the server listens to it and finds and watches videos for songs like it. Once per song; if it
 * doesn't come back, the quick read made on the phone stays and nothing else waits on it.
 */
export function readSong(projectId: string): void {
  const cfg = forProject(liveConfig(), useApp.getState().projects[projectId]);
  const project = useApp.getState().projects[projectId];
  const song = project?.song;
  if (
    !cfg ||
    !project ||
    !song ||
    project.pipeline !== "live" ||
    !project.live?.songRead ||
    song.source !== "import" ||
    !song.audioId ||
    project.songRead?.source === "live" ||
    project.songReadState
  )
    return;
  const audioId = song.audioId;
  const apply = useApp.getState().apply;
  apply(projectId, startSongRead);
  (async () => {
    // A snippet needs the words and the feel, not what other videos did.
    const ask = { title: song.title, ...(project.anime ? { videos: false } : {}) };
    const small = await songToSend(song);
    const live = small ? await readSongSent(cfg, small, ask) : await readStored(cfg, audioId, ask);
    // Still the same song: the artist may have picked another one while it was being read.
    if (useApp.getState().projects[projectId]?.song?.audioId !== audioId) return;
    // The words are in: an anime snippet's shots get theirs.
    apply(projectId, (p) => relineAnime(setLiveSongRead(p, live)));
  })().catch(() => {
    if (useApp.getState().projects[projectId]?.song?.audioId === audioId) apply(projectId, songReadFailed);
  });
}

/** A song too long to send whole: it goes to storage first, and the studio reads it from there. */
async function readStored(cfg: ServerConfig, audioId: string, ask: { title?: string; videos?: boolean }) {
  const blob = await mediaBlob(audioId);
  if (!blob) throw new StudioError("The song file isn't on this device.", 0);
  const type = /^audio\//.test(blob.type) ? blob.type : "audio/mpeg";
  const ext = /wav/.test(type) ? "wav" : /mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : /flac/.test(type) ? "flac" : "mp3";
  const slot = await songUpload(cfg, { filename: `song.${ext}`, contentType: type });
  await putFile(cfg, slot.uploadUrl, blob, type);
  return readSongLive(cfg, { audioUrl: slot.fileUrl, mime: type, ...ask });
}

/**
 * Has the studio server paint the empty location for every scene that doesn't have a picture yet.
 * Without a server (or without an image key on it) the app shows drawn stand-ins.
 */
const makingLocations = new Set<string>();

/** True while this background option is being made. */
export function isMakingLocation(refId: string): boolean {
  return makingLocations.has(refId);
}

export function makeLocations(projectId: string): void {
  const cfg = forProject(liveConfig(), useApp.getState().projects[projectId]);
  const project = useApp.getState().projects[projectId];
  if (
    !cfg ||
    !project ||
    project.pipeline !== "live" ||
    !project.live?.references ||
    project.backgrounds === "real"
  )
    return;
  const apply = useApp.getState().apply;
  for (const ref of locationsToMake(project)) {
    // Each image is asked for once, however many screens call this.
    if (makingLocations.has(ref.id)) continue;
    makingLocations.add(ref.id);
    makeReference(cfg, {
      prompt: ref.prompt ?? "",
      aspect: locationAspect(project),
      retry: !!ref.retry,
      option: ref.option,
    })
      .then(async ({ uri, dataUrl }) => {
        // Kept in the media store, so the project itself stays small enough to save.
        const mediaId = await saveMedia(dataUrl, "ref").catch(() => undefined);
        apply(projectId, (p) => setLocationImage(p, ref.id, mediaId ? { mediaId, remoteUri: uri } : { uri: dataUrl, remoteUri: uri }));
      })
      .catch((err) => apply(projectId, (p) => setLocationFailed(p, ref.id, plainWords((err as Error)?.message || "It didn't come back."))))
      .finally(() => makingLocations.delete(ref.id));
  }
}

/**
 * The artist locks the plan. Claude reads the description into scenes when the server has it;
 * the built-in director does otherwise, or if Claude can't be reached.
 */
export function lockPlan(
  projectId: string,
  input: { brief: string; length: VideoLength; places?: string },
): void {
  const app = useApp.getState();
  const cfg = forProject(liveConfig(), useApp.getState().projects[projectId]);
  const project = app.projects[projectId];
  const brief = input.brief.trim();
  if (!project || project.planApproved) return;
  if (!cfg || !directorIsLive(project) || !brief) {
    app.apply(projectId, (p) => lockPlanHere(p, input));
    makeLocations(projectId);
    return;
  }
  app.apply(projectId, (p) =>
    addUserMessage({ ...setVideoLength(p, input.length), brief }, brief),
  );
  const setThinking = (on: boolean) =>
    useServer.setState((s) => ({
      thinking: { ...s.thinking, [projectId]: on },
    }));
  setThinking(true);
  // Shot like a video they showed, a band's cuts are its players. One more that nobody asked for would land in the
  // middle of a take.
  // How they said they want it edited beats what the plan would pick.
  const handsOnly = !!project.follow && modeOf(project) === "band" && !project.brief?.trim() && !mustHaveList(project).length;
  const now = useApp.getState().projects[projectId];
  askDirector(cfg, {
    tone: directorTone(),
    project: projectForDirector(now),
    history: [],
    text: brief,
    task: "plan",
    ...directorRef(),
  })
    .then(({ reply, commands, degraded }) => {
      if (degraded) throw new Error("The director didn't answer");
      useApp
        .getState()
        .apply(projectId, (p) => approvePlan(applyReply(p, reply, commands.filter((c) => !((handsOnly || noBroll(now)) && c.type === "addBroll") && !(p.edit?.like && c.type === "setFxPack") && !(p.edit?.hits && c.type === "setFxIntensity")))));
    })
    .catch(() =>
      useApp.getState().apply(projectId, (p) => {
        const places = (input.places ?? brief).trim();
        return noteBasicGuidance(approvePlan(places ? { ...planFromBrief(p, places), brief } : p));
      }),
    )
    .finally(() => {
      setThinking(false);
      // The plan is in either way: its backgrounds get made now, once each.
      makeLocations(projectId);
    });
}

/** One line for the Account screen and the studio header. */
export function serverLine(
  s: Pick<ServerState, "status" | "caps" | "error">,
): string {
  switch (s.status) {
    case "checking":
      return "Checking the studio server";
    case "locked":
      return "The access code is not right";
    case "error":
      return s.error ?? "The studio server could not be reached";
    case "on": {
      const sw = s.caps?.switch;
      if (!sw)
        return s.caps?.switchSoon
          ? `Connected. Putting artists somewhere new opens in ${s.caps.switchSoon}`
          : "Connected. The switch key is not set on the server yet";
      if (sw.error) return `Connected, but the switch says: ${plainWords(sw.error)}`;
      // White label: what's on, never whose model it is.
      const parts = [
        `Switch on, ${Math.floor((sw.maxFrames ?? 240) / 24)}-second shots`,
      ];
      if (s.caps?.broll.length) parts.push("b-roll on");
      if (s.caps?.references) parts.push("backgrounds on");
      if (s.caps?.director) parts.push("AI director on");
      return parts.join(", ");
    }
    default:
      return "Not connected. The switch and b-roll are simulated";
  }
}

/** Unfiltered: the director talks like a real one on set, explicit language and all. Off by default. */
export function directorTone(): 'unfiltered' | undefined {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('showtime:unfiltered') === '1' ? 'unfiltered' : undefined;
  } catch {
    return undefined;
  }
}

export function setUnfiltered(on: boolean): void {
  try {
    localStorage.setItem('showtime:unfiltered', on ? '1' : '0');
  } catch {}
}

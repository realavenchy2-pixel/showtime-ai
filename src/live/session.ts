import { create } from "zustand";

import {
  addUserMessage,
  approvePlan,
  connectLive,
  resumeSwitch,
  setVideoLength,
} from "@/engine/actions";
import { applyReply, replyLocally } from "@/engine/agent";
import { lockPlan as lockPlanHere, planFromBrief } from "@/engine/brief";
import {
  locationsToMake,
  setLiveSongRead,
  setLocationImage,
  songReadFailed,
  startSongRead,
} from "@/engine/production";
import { mediaBlob } from "@/media/library";
import { useApp } from "@/engine/store";
import { recentChat, summarize } from "@/engine/summary";
import type { Project, UpscaleLook, VideoLength } from "@/engine/types";

import {
  askDirector,
  cleanUrl,
  makeReference,
  getCaps,
  putFile,
  readSongLive,
  songUpload,
  sameOriginServer,
  savedSession,
  savedServer,
  saveServer,
  StudioError,
  toLiveCaps,
  type ServerCaps,
  type ServerConfig,
} from "./client";
import { pickUp, type RunnerHost } from "./runner";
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
}

export const useServer = create<ServerState>(() => ({
  status: "off",
  thinking: {},
}));

const host: RunnerHost = {
  project: (id) => useApp.getState().projects[id],
  apply: (id, fn) => useApp.getState().apply(id, fn),
};

function liveConfig(): ServerConfig | undefined {
  const s = useServer.getState();
  return s.status === "on" ? s.config : undefined;
}

/**
 * True when a signed-in artist's credits on the server pay for this video, so the app charges
 * nothing itself. The owner's access code and the demo keep the app's own credits.
 */
export function paidOnServer(p: Pick<Project, "pipeline"> | undefined): boolean {
  const s = useServer.getState();
  return !!p && p.pipeline === "live" && s.status === "on" && !!s.config?.session && !s.config.key;
}

/** The server config for one video's live calls: a signed-in artist's first paid step charges it. */
export function forProject(
  cfg: ServerConfig | undefined,
  p: Pick<Project, "id" | "backgrounds"> | undefined,
): ServerConfig | undefined {
  return cfg && p ? { ...cfg, project: p.id, real: p.backgrounds === "real" } : cfg;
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
    if (caps && !p.job && p.shots.length === 0)
      app.apply(id, (x) => connectLive(x, caps));
    if (cfg && p.pipeline === "live" && !p.job)
      app.apply(id, (x) => resumeSwitch(x));
    const now = useApp.getState().projects[id];
    if (now?.job?.external) pickUp(host, forProject(cfg, now), now);
  }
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

/** The artist said something. Claude answers when the server has it; the built-in director answers otherwise. */
export function sendToDirector(projectId: string, input: string): void {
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
    project: summarize(now),
    history: recentChat(now).slice(0, -1),
    text,
  })
    .then(({ reply, commands }) =>
      useApp.getState().apply(projectId, (p) => applyReply(p, reply, commands)),
    )
    .catch(() =>
      useApp.getState().apply(projectId, (p) => replyLocally(p, text)),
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
    const blob = await mediaBlob(audioId);
    if (!blob) throw new StudioError("The song file isn't on this device.", 0);
    const type = /^audio\//.test(blob.type) ? blob.type : "audio/mpeg";
    const ext = /wav/.test(type) ? "wav" : /mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : /flac/.test(type) ? "flac" : "mp3";
    const slot = await songUpload(cfg, { filename: `song.${ext}`, contentType: type });
    await putFile(cfg, slot.uploadUrl, blob, type);
    const live = await readSongLive(cfg, { audioUrl: slot.fileUrl, mime: type });
    // Still the same song: the artist may have picked another one while it was being read.
    if (useApp.getState().projects[projectId]?.song?.audioId !== audioId) return;
    apply(projectId, (p) => setLiveSongRead(p, live));
  })().catch(() => {
    if (useApp.getState().projects[projectId]?.song?.audioId === audioId) apply(projectId, songReadFailed);
  });
}

/**
 * Has the studio server paint the empty location for every scene that doesn't have a picture yet.
 * Without a server (or without an image key on it) the app shows drawn stand-ins.
 */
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
  for (const ref of locationsToMake(project)) {
    makeReference(cfg, {
      prompt: ref.prompt ?? "",
      aspect: "16:9",
      retry: !!ref.retry,
    })
      .then(({ uri, dataUrl }) =>
        useApp
          .getState()
          .apply(projectId, (p) =>
            setLocationImage(p, ref.id, { uri: dataUrl, remoteUri: uri }),
          ),
      )
      .catch(() => {});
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
  const now = useApp.getState().projects[projectId];
  askDirector(cfg, {
    project: summarize(now),
    history: [],
    text: brief,
    task: "plan",
  })
    .then(({ reply, commands }) =>
      useApp
        .getState()
        .apply(projectId, (p) => approvePlan(applyReply(p, reply, commands))),
    )
    .catch(() =>
      useApp.getState().apply(projectId, (p) => {
        const places = (input.places ?? brief).trim();
        return approvePlan(places ? { ...planFromBrief(p, places), brief } : p);
      }),
    )
    .finally(() => setThinking(false));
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
      if (!sw) return "Connected. The switch key is not set on the server yet";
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

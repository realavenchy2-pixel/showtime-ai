import type { AgentCommand } from '@/engine/agent';
import type { Known, Memory } from '@/engine/memory';
import type { PlanNotes } from '@/engine/planTalk';
import type { VideoKind } from '@/engine/pricing';
import type { HeardLine } from '@/engine/songread';
import { SWITCHX } from '@/engine/switchx';
import type { BrollModel, GamePlay, LiveCaps, ScoutSpot, ShownVideo, UpscaleLook } from '@/engine/types';

import type { Place, SetCall } from './setCalls';

// Talks to the studio server (server/README.md). The server holds the provider keys;
// this app only ever holds the server's address and an access code, or a signed-in artist's session.

export interface ServerConfig {
  url: string;
  /** Access code, when the server asks for one: the owner and testers. */
  key?: string;
  /** A signed-in artist's session. Their balance pays for live work. */
  session?: string;
  /** The video a live call is for: its first paid step charges it. */
  project?: string;
  /** What that video is charged as (engine/pricing.ts). */
  kind?: VideoKind;
}

/** Who's asking, and for which video. */
export function authHeaders(cfg: ServerConfig): Record<string, string> {
  return {
    ...(cfg.key ? { 'x-showtime-key': cfg.key } : cfg.session ? { authorization: `Bearer ${cfg.session}` } : {}),
    ...(cfg.project ? { 'x-showtime-project': cfg.project } : {}),
    ...(cfg.kind ? { 'x-showtime-kind': cfg.kind } : {}),
  };
}

export interface ServerCaps {
  ok: boolean;
  /** The owner: signed in with their own email, or with the access code. Never charged. */
  admin?: boolean;
  /** The director's voice that listens and talks at once is there for them (liveDirector.web.ts). */
  liveVoice?: boolean;
  /** When the switch opens, while it's not on yet ("early January"). */
  switchSoon?: string;
  switch: { provider: string; mode?: string; model?: string; maxFrames?: number; maxRefs?: number; resolutions?: number[]; note?: string; error?: string } | null;
  broll: BrollModel[];
  /** Premium sound effects for cutaways. Missing on older servers. */
  sfx?: boolean;
  /** Change any part of the finished video. Missing on older servers. */
  fill?: boolean;
  /** Take a song apart: the drums, the bass, the voice and the rest. Missing on older servers. */
  split?: boolean;
  /** Previews of the artist switched into a scene's background. Missing on older servers. */
  preview?: boolean;
  /** eyes: it can look at the walkaround and the takes. face: it can talk face to face. watches: a clip they show it. links: a link too. moving: a clip is watched as the video it is, not as stills. Missing on older servers. */
  director: { model: string; smartModel?: string; eyes?: boolean; face?: boolean; watches?: boolean; links?: boolean; moving?: boolean } | null;
  references: boolean;
  /** Topaz looks the server can upscale 1440p and 4K with. Missing on servers from before the upscale. */
  upscale?: UpscaleLook[];
  /** Original anime drawn to a part of a song. Missing on older servers. */
  anime?: boolean;
  /** The song read: listening, and finding and watching similar videos. Missing on older servers. */
  songRead?: { listen: boolean; videos: boolean } | null;
  locked: boolean;
}

export class StudioError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const KEY = 'showtime:server';
const SESSION = 'showtime:session';

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function savedServer(): ServerConfig | undefined {
  try {
    const raw = storage()?.getItem(KEY);
    const cfg = raw ? (JSON.parse(raw) as ServerConfig) : undefined;
    return cfg?.url ? cfg : undefined;
  } catch {
    return undefined;
  }
}

export function saveServer(cfg: ServerConfig | undefined): void {
  try {
    if (cfg) storage()?.setItem(KEY, JSON.stringify(cfg));
    else storage()?.removeItem(KEY);
  } catch {
    // Not saved; the connection still works for this session.
  }
}

export function savedSession(): string | undefined {
  try {
    return storage()?.getItem(SESSION) || undefined;
  } catch {
    return undefined;
  }
}

export function saveSession(session: string | undefined): void {
  try {
    if (session) storage()?.setItem(SESSION, session);
    else storage()?.removeItem(SESSION);
  } catch {
    // Kept for this visit only.
  }
}

/** Where a server lives when it is deployed together with the web app (Vercel serves both). */
export function sameOriginServer(): string | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  const { origin, hostname } = window.location;
  // GitHub Pages and local previews are static: there is no server behind them.
  if (!origin.startsWith('http') || hostname.endsWith('github.io')) return undefined;
  return `${origin}/api`;
}

export function cleanUrl(input: string): string {
  let url = input.trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url;
}

async function call<T>(cfg: ServerConfig, method: string, path: string, body?: unknown, timeoutMs = 30000, more?: Record<string, string>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const file = typeof Blob !== 'undefined' && body instanceof Blob ? body : undefined;
  try {
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': file ? file.type : 'application/json' } : {}), ...authHeaders(cfg), ...more },
      body: file ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) throw new StudioError('That address did not answer like a studio server.', res.status, 'NOT_A_SERVER');
    const data = (await res.json()) as T & { error?: { message?: string; code?: string } };
    if (!res.ok) throw new StudioError(data?.error?.message ?? `The studio server answered ${res.status}.`, res.status, data?.error?.code);
    return data;
  } catch (err) {
    if (err instanceof StudioError) throw err;
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new StudioError(aborted ? 'The studio server took too long to answer.' : 'The studio server could not be reached.', 0, aborted ? 'TIMEOUT' : 'UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }
}

export function getCaps(cfg: ServerConfig): Promise<ServerCaps> {
  return call<ServerCaps>(cfg, 'GET', '/v1/capabilities', undefined, 12000);
}

/**
 * What a project adopts when it goes live. The switch is one part of it: without one the rest (the
 * director, the song read, b-roll, the edit) still runs live and the video is shot where the artist
 * is. Undefined only when the server can't run anything at all.
 */
export function toLiveCaps(caps: ServerCaps): LiveCaps | undefined {
  const sw = caps.switch && !caps.switch.error && caps.switch.model && caps.switch.maxFrames ? caps.switch : undefined;
  if (!sw && !caps.director && !caps.broll?.length && !caps.songRead?.listen) return undefined;
  return {
    model: sw?.model ?? SWITCHX.model,
    maxFrames: sw?.maxFrames ?? SWITCHX.maxFrames,
    maxRefs: sw?.maxRefs ?? 1,
    resolutions: sw?.resolutions?.length ? sw.resolutions : [720, 1080],
    broll: caps.broll ?? [],
    references: !!caps.references,
    director: !!caps.director,
    songRead: !!caps.songRead?.listen,
    fill: !!caps.fill,
    ...(sw ? {} : { switch: false, switchSoon: caps.switchSoon ?? 'a few weeks' }),
    ...(caps.admin && caps.anime ? { room: true } : {}),
    ...(caps.split ? { split: true } : {}),
  };
}

export interface RemoteJob {
  id: string;
  status: 'queued' | 'rendering' | 'ready' | 'failed';
  progress?: number;
  renderUrl?: string;
  alphaUrl?: string;
  url?: string;
  dataUrl?: string;
  /** A song that was taken apart: a link for each part of it. */
  parts?: Record<'drums' | 'bass' | 'other' | 'vocals', string>;
  error?: string;
  model?: string;
}

export function createUpload(cfg: ServerConfig, filename: string): Promise<{ uploadUrl: string; uri: string }> {
  return call(cfg, 'POST', '/v1/uploads', { filename });
}

/** Sends a file to its upload slot: straight to storage when the browser may, through the server otherwise. */
export async function putFile(cfg: ServerConfig, uploadUrl: string, blob: Blob, contentType: string): Promise<void> {
  try {
    const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': contentType }, body: blob });
    if (res.ok) return;
  } catch {
    // Storage that does not accept browser uploads: go through the server.
  }
  const res = await fetch(`${cfg.url}/v1/uploads/proxy?url=${encodeURIComponent(uploadUrl)}`, {
    method: 'PUT',
    headers: { 'content-type': contentType, ...authHeaders(cfg) },
    body: blob,
  });
  if (!res.ok) throw new StudioError('The file could not be uploaded.', res.status, 'UPLOAD_FAILED');
}

export function startSwitch(
  cfg: ServerConfig,
  job: { sourceUri: string; prompt: string; referenceUris: string[]; alphaMode: string; resolution: number; idempotencyKey: string; seconds?: number; meterKey?: string },
): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/switch', job, 60000);
}

/** What this video costs and what's paid, in dollars, from the server's ledger: the one price to show. */
export interface Quote {
  /** What it's been charged as so far: `real` is shot where they are, `video` in new places. */
  kind: 'real' | 'video' | 'anime' | null;
  free: boolean;
  paid: number;
  due: number;
  /** The size and detail picked, when they were asked about. */
  extras: number;
  /** What a bigger size, and max detail on top, would add to this export. */
  size: number;
  detail: number;
  switchedSeconds: number;
  balance: number;
  /** The owner: nothing is charged. */
  owner?: boolean;
}

/**
 * `adding`: seconds about to be switched again (a new background on a scene), on top of what's been switched.
 * `factor` and `look`: the upscale this export would ask for, so its price comes back too. `finished`: the
 * seconds of video it makes, every shape counted.
 */
export function quoteVideo(cfg: ServerConfig, input: { kind: VideoKind; seconds: number; adding?: number; factor?: number; look?: UpscaleLook; finished?: number }): Promise<Quote> {
  return call(cfg, 'POST', '/v1/quote', input);
}

/** Charges a video made on the device as it exports, once. The first one is free. */
export function chargeVideoNow(cfg: ServerConfig): Promise<{ charged?: boolean; kind?: 'real' | 'video' | 'anime'; free?: boolean; balance?: number; owner?: boolean }> {
  return call(cfg, 'POST', '/v1/videos/charge', {});
}

export function switchStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/switch/${encodeURIComponent(id)}`);
}

/** What somebody in the band plays along to: a picture of the room they're in, that part of the song in storage, and where its beat falls. */
export interface Played {
  room: string;
  audioUrl: string;
  bpm: number;
  beats: { t: number; one: boolean }[];
}

export function startBroll(cfg: ServerConfig, job: { model: BrollModel; prompt: string; durationSec: number; aspect: string; played?: Played; jobId: string }): Promise<RemoteJob> {
  // Omni straight from Google answers with the finished clip, so this call can run for minutes.
  return call(cfg, 'POST', '/v1/broll', job, 280000);
}

export function brollStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/broll/${encodeURIComponent(id)}`);
}

/** The artist's frame put into a scene's background. Both are data URLs. */
export function makeSwitchPreview(cfg: ServerConfig, input: { person: string; place: string; aspect: string }): Promise<{ dataUrl: string }> {
  return call(cfg, 'POST', '/v1/preview', input, 280000);
}

// ---------- Anime snippets ----------

export interface AnimeBoard {
  title: string;
  hero: string;
  world: string;
  note: string;
  /** `play`: only in a game, what's being played in it. */
  shots: { beat: string; frame: string; motion: string; camera: string; play?: GamePlay }[];
  /** The photo couldn't be used, and what to send instead. The hero is a made-up one. */
  photoProblem?: string;
}

/** The storyboard for one part of a song. `photo`: the artist, as a JPEG data URL, when the hero is them. */
export function writeBoard(cfg: ServerConfig, input: Record<string, unknown> & { photo?: string }): Promise<AnimeBoard> {
  return call(cfg, 'POST', '/v1/anime/board', input, 170000);
}

/** One shot of it, written again. */
export function rewriteBoardShot(
  cfg: ServerConfig,
  input: Record<string, unknown> & { hero: string; world: string; board: AnimeBoard['shots']; change: { n: number; said?: string } },
): Promise<{ shot: AnimeBoard['shots'][number]; note: string }> {
  return call(cfg, 'POST', '/v1/anime/board', input, 120000);
}

/** The hero, or one shot's first frame with that hero in it. Every picture goes and comes as a data URL. */
export function drawPicture(cfg: ServerConfig, input: Record<string, unknown> & { what: 'hero' | 'shot'; jobId: string; redo?: boolean }): Promise<{ dataUrl: string }> {
  return call(cfg, 'POST', '/v1/anime/draw', input, 285000);
}

/** Brings one frame to life. `brollStatus` says where it stands. */
export function startMotion(cfg: ServerConfig, input: { still: string; motion: string; camera: string; seconds: number; aspect: string; jobId: string; backup?: boolean }): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/anime/move', input, 120000);
}

/**
 * The owner's, for switching it by hand: the room with the band in it and nobody at the mic (`what: 'room'`), or one
 * frame of a take (`photo`) with the new place already around them, made from that picture of the room when there is one.
 */
export function drawLook(cfg: ServerConfig, input: { what?: 'room'; photo?: string; room?: string; words: string; held?: string; aspect: string; redo?: boolean; jobId: string }): Promise<{ dataUrl: string }> {
  return call(cfg, 'POST', '/v1/look', input, 280000);
}

/** Redraw a marked part of a stretch already in fal storage. `mask`: PNG data URL, white where to change. */
export function startFill(cfg: ServerConfig, job: { videoUrl: string; mask: string; prompt: string; seconds: number; jobId: string }): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/fill', job, 60000);
}

export function fillStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/fill/${encodeURIComponent(id)}`);
}

/** Sound effects made from one finished b-roll clip (its provider link). */
export function startSfx(cfg: ServerConfig, job: { videoUrl: string; prompt?: string; durationSec: number; jobId: string }): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/sfx', job);
}

export function sfxStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/sfx/${encodeURIComponent(id)}`);
}

/**
 * `option`: which background option this is; option 1 and option 2 are painted by two different
 * image models. `retry`: the artist asked for something different.
 */
export function makeReference(cfg: ServerConfig, input: { prompt: string; aspect: string; retry?: boolean; option?: number }): Promise<{ uri: string; dataUrl: string }> {
  return call(cfg, 'POST', '/v1/references', input, 120000);
}

/** `voice`: the artist is talking to the director face to face, so the reply is written to be said. */
export function askDirector(
  cfg: ServerConfig,
  input: { project: Record<string, unknown>; history: { from: string; text: string }[]; text?: string; task?: 'chat' | 'edit' | 'plan'; voice?: boolean; tone?: 'unfiltered' } & DirectorRef,
): Promise<{ reply: string; commands: AgentCommand[]; degraded?: boolean }> {
  // The plan is the long one: the director thinks it through.
  return call(cfg, 'POST', '/v1/director', input, input.task === 'plan' ? 170000 : 60000);
}

/** The walkaround: frames of the artist's spots (JPEG data URLs, in order) and what they said. */
export function scoutSpots(cfg: ServerConfig, input: { project: Record<string, unknown>; images: string[]; said?: string }): Promise<{ spots: (ScoutSpot & { frame?: number })[]; pitch: string }> {
  return call(cfg, 'POST', '/v1/director/scout', input, 120000);
}

/** A take just landed: frames of it and how the scene was planned. */
export function reviewTakeLive(
  cfg: ServerConfig,
  input: { project: Record<string, unknown>; take: Record<string, unknown>; images: string[] } & DirectorRef,
): Promise<{ verdict: 'keep' | 'again' | null; note: string; fix?: string; frame?: number; face?: { x: number; y: number } }> {
  return call(cfg, 'POST', '/v1/director/review', input, 90000);
}

/** A signed slot for a clip the artist shows their director. Storage lets go of it within the hour. */
export function clipUpload(cfg: ServerConfig, input: { filename: string; contentType: string }): Promise<{ uploadUrl: string; fileUrl: string }> {
  return call(cfg, 'POST', '/v1/director/watch/upload', input);
}

/** A video the artist shows them: a link, a clip that's been put up, or stills of one in pairs. What works in it, what they could take, and how it's shot. `filmed`: it's off another screen. `cuts`: where it was measured to cut. `byShot`: the stills are how each shot starts and ends. */
export function watchVideo(
  cfg: ServerConfig,
  input: { project: Record<string, unknown>; url?: string; clipUrl?: string; mime?: string; filmed?: boolean; images?: string[]; seconds?: number; said?: string; cuts?: number[]; byShot?: boolean },
): Promise<Pick<ShownVideo, 'title' | 'by' | 'plays' | 'saw' | 'hits' | 'picks' | 'takes' | 'edit'>> {
  return call(cfg, 'POST', '/v1/director/watch', input, 200000);
}

/** One director the artist can pick: a name, a face, a voice and what they're like. */
export interface CastMember {
  id: string;
  name: string;
  /** What they're like, in a few words ("The blunt one"), and the one line that sells them. */
  style?: string;
  line?: string;
  /** A still of their face, up close. The links expire after about an hour. */
  image?: string;
  /** A few seconds of them idle, for the lineup, and its first frame. */
  video?: string;
  poster?: string;
  /** A few seconds of their voice. */
  sample?: string;
  /** The face, voice and attitude they're made of, for an artist who wants to start from them. */
  from?: { face: string; voice: string; style: string };
}

/** The lineup. Public: anyone can see who they'd be working with before signing in. */
export function getCast(cfg: ServerConfig): Promise<{ cast: CastMember[] }> {
  return call(cfg, 'GET', '/v1/director/cast', undefined, 20000);
}

/** What an artist can build a director of their own from. Public, like the lineup. */
export interface DirectorOptions {
  /** `name` is what they go by until the artist types one, and `voice` the one that fits them. */
  faces: { id: string; name: string; voice: string; image?: string; poster?: string; video?: string }[];
  voices: { id: string; label: string; low: boolean; sample?: string }[];
  styles: { id: string; label: string; line: string }[];
}

export function getDirectorOptions(cfg: ServerConfig): Promise<DirectorOptions> {
  return call(cfg, 'GET', '/v1/director/options', undefined, 25000);
}

/** The director an artist made: a face, a voice and an attitude off the lists, and what they typed. */
export interface OwnDirector {
  face: string;
  voice: string;
  style: string;
  name: string;
  /** How hard they want to be pushed. Unset is in between. */
  push?: 'easy' | 'hard';
  /** What the director calls them. */
  callMe?: string;
  /** Anything else about how they should be, in the artist's words. */
  note?: string;
}

/** Which director is talking. The one the artist made goes along with it: it's kept on their device. */
export interface DirectorRef {
  castId?: string;
  own?: OwnDirector;
}

/** A one-time way in to talk to a director face to face. */
export interface DirectorCallToken {
  sessionToken: string;
  callId: string;
  castId: string;
  name: string;
  /** They can laugh and act surprised: the words can carry cues. */
  expressive: boolean;
  /** How long this call can run. */
  seconds: number;
  /** When it's up, there's time left today to call right back. */
  more?: boolean;
  /** They listen and talk at the same time (liveDirector.web.ts). `sessionToken` is only for their face, and there may not be one. */
  live?: boolean;
  /** What to say when something happens, for one of those. */
  asks?: Record<string, string>;
}

/** Puts the voice on a call that's open: what this page offers, and the answer to it. */
export function openVoice(cfg: ServerConfig, input: DirectorRef & { callId: string; sdp: string; project?: Record<string, unknown>; known?: unknown; tone?: 'unfiltered'; history: LiveTurnInput['history'] }): Promise<{ sdp: string }> {
  return call(cfg, 'POST', '/v1/director/voice', input, 15000);
}

/** The director's face again, in the middle of a call that lost it. */
export function anotherFace(cfg: ServerConfig, input: DirectorRef & { callId: string; tall?: boolean }): Promise<{ sessionToken: string }> {
  return call(cfg, 'POST', '/v1/director/face', input, 15000);
}

/** `tall`: the screen is upright, like a phone, so the picture should be too. */
export function openDirectorCall(cfg: ServerConfig, input: DirectorRef & { tall?: boolean; live?: boolean; project?: Record<string, unknown>; known?: unknown }): Promise<DirectorCallToken> {
  return call(cfg, 'POST', '/v1/director/call', input, 20000);
}

/** The call is over: it counts for what it ran. Goes out even while the page is closing. */
export function endDirectorCall(cfg: ServerConfig, input: { callId: string; seconds: number; pace?: string; why?: string }): void {
  void fetch(`${cfg.url}/v1/director/call/end`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(cfg) },
    body: JSON.stringify(input),
    keepalive: true,
  }).catch(() => undefined);
}

export interface LiveTurnInput extends DirectorRef {
  /** The video the call is about. None before the first one. */
  project?: Record<string, unknown>;
  history: { from: 'user' | 'director'; text: string; cut?: boolean }[];
  text?: string;
  kind: 'chat' | 'open' | 'again' | 'resume' | 'look' | 'nudge' | 'event' | 'heard' | 'showing' | 'shown' | 'board' | 'bye';
  tone?: 'unfiltered';
  cues?: boolean;
  /** What the artist's camera shows right now, as a JPEG data URL. */
  image?: string;
  /** Who they're talking to, when they've met before or there's a name. */
  known?: Known;
  /** Seconds until this call ends, so a short one gets somewhere. */
  left?: number;
  /** Another voice does the talking, and handed this one off. */
  behind?: boolean;
}

/**
 * What the director says, piece by piece as it's thought up, then what comes with it: changes to the
 * video, what it wrote down in the plan, what it called on set, and what it wants to know next time.
 */
export type LivePiece = { text: string } | { commands: AgentCommand[]; plan?: PlanNotes; set?: SetCall; go?: Place; remember?: { name?: string; note?: string }; silent?: boolean };

/** How long the director may think before the first word. */
const FIRST_WORD_MS = 20_000;

/** One turn of a call, streamed line by line, so the director starts talking before the answer is done. */
export async function* directorLive(cfg: ServerConfig, input: LiveTurnInput, signal: AbortSignal): AsyncGenerator<LivePiece> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  let timer = setTimeout(stop, FIRST_WORD_MS);
  try {
    const res = await fetch(`${cfg.url}/v1/director/live`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders(cfg) },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      const data = (await res.json().catch(() => undefined)) as { error?: { message?: string; code?: string } } | undefined;
      throw new StudioError(data?.error?.message ?? `The studio server answered ${res.status}.`, res.status, data?.error?.code);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer);
      timer = setTimeout(stop, FIRST_WORD_MS);
      rest += decoder.decode(value, { stream: true });
      let at: number;
      while ((at = rest.indexOf('\n')) >= 0) {
        const line = rest.slice(0, at).trim();
        rest = rest.slice(at + 1);
        if (!line) continue;
        const piece = JSON.parse(line) as { text?: string; commands?: AgentCommand[]; plan?: PlanNotes; set?: SetCall; go?: Place; remember?: { name?: string; note?: string }; silent?: boolean; error?: boolean; end?: boolean };
        if (piece.error) throw new StudioError('The director lost the thread.', 502, 'LIVE_DROPPED');
        if (piece.end) return;
        if (piece.text !== undefined) yield { text: piece.text };
        else if (piece.commands) yield { commands: piece.commands, plan: piece.plan, set: piece.set, go: piece.go, remember: piece.remember, ...(piece.silent ? { silent: true } : {}) };
      }
    }
  } catch (err) {
    if (err instanceof StudioError) throw err;
    throw new StudioError(controller.signal.aborted ? 'The director took too long to answer.' : 'The studio server could not be reached.', 0, controller.signal.aborted ? 'TIMEOUT' : 'UNREACHABLE');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    // Leaving early (cut off, hung up) stops the thinking on the server too.
    controller.abort();
  }
}

/** One service behind the app, as the owner's checkup found it. */
export interface ServiceCheck {
  id: string;
  name: string;
  does: string;
  fix: string;
  state: 'ok' | 'billing' | 'key' | 'missing' | 'error' | 'test' | 'small' | 'off' | 'soon';
  detail: string;
}

/** The owner only: does every service behind the app work, and is it paid for? Costs a few cents. */
export function runCheckup(cfg: ServerConfig): Promise<{ services: ServiceCheck[] }> {
  return call(cfg, 'GET', '/v1/checkup', undefined, 90000);
}

/** Downloads a finished render through the server, so the player can read its pixels. */
export async function fetchRender(cfg: ServerConfig, url: string): Promise<Blob> {
  if (url.startsWith('data:')) return (await fetch(url)).blob();
  const res = await fetch(`${cfg.url}/v1/fetch?url=${encodeURIComponent(url)}`, { headers: authHeaders(cfg) });
  if (!res.ok) throw new StudioError('The finished shot could not be downloaded.', res.status, 'DOWNLOAD_FAILED');
  return res.blob();
}

/** A signed slot in the server's storage for the artist's song. */
export function songUpload(cfg: ServerConfig, input: { filename: string; contentType: string }): Promise<{ uploadUrl: string; fileUrl: string }> {
  return call(cfg, 'POST', '/v1/song/upload', input);
}

/** A stretch of the song, already uploaded, taken apart. */
export function splitSong(cfg: ServerConfig, job: { audioUrl: string; seconds: number; jobId: string }): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/song/split', job);
}

export function splitStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/song/split/${encodeURIComponent(id)}`);
}

/** What the song read sends back: the app adds the energy curve from its own waveform. */
export interface LiveSongRead {
  genres: string[];
  moods: { name: string; score: number }[];
  bpm?: number;
  key?: string;
  energyLevel: 'low' | 'medium' | 'high';
  energyMoves: boolean;
  voice: 'low' | 'medium' | 'high';
  /** The words as heard, each line with when it starts. */
  lyrics?: HeardLine[];
  themes?: string[];
  /** Who a live band would need to play it. */
  band?: { player: string; plays: string }[];
  similar: { title: string; artist: string; videoUrl?: string; takeaways?: string[]; match?: 'sound' | 'words'; why?: string }[];
}

/**
 * The words of one part of a song, listened to up close. `wav` is that part with some of the song around it: `from` and
 * `to` say where in it the part is, and the times that come back count from there. The title goes along, because it's
 * usually in the hook. It's the one thing the studio does before somebody signs in.
 */
export function hearWords(cfg: ServerConfig, wav: Blob, ask: { from: number; to: number; title?: string; again?: boolean }): Promise<{ lines: HeardLine[] }> {
  return call(cfg, 'POST', `/v1/song/words?from=${ask.from.toFixed(2)}&to=${ask.to.toFixed(2)}${ask.again ? '&again=1' : ''}`, wav, 50000, called(ask.title));
}

/** What the song's called, for whoever listens to it. A header only takes plain letters, so it goes in encoded. */
function called(title?: string): Record<string, string> | undefined {
  const name = title?.trim();
  return name && name !== 'Untitled' ? { 'x-showtime-song': encodeURIComponent(name.slice(0, 80)) } : undefined;
}

/**
 * Listens to the uploaded song, then finds and watches videos for songs like it. Takes up to a few minutes.
 * `videos: false`: only listen, no looking for videos like it.
 */
export function readSongLive(cfg: ServerConfig, input: { audioUrl: string; mime: string; title?: string; videos?: boolean }): Promise<LiveSongRead> {
  return call(cfg, 'POST', '/v1/song/read', input, 290000);
}

/** The same, with the song in the request: it isn't put in storage anywhere. */
export function readSongSent(cfg: ServerConfig, song: Blob, input: { title?: string; videos?: boolean }): Promise<LiveSongRead> {
  return call(cfg, 'POST', `/v1/song/read${input.videos === false ? '?videos=0' : ''}`, song, 290000, called(input.title));
}

/** A signed slot in the server's storage for a rendered video; the file goes straight there, not through the server. */
export function upscaleUpload(cfg: ServerConfig, input: { filename: string; contentType: string }): Promise<{ uploadUrl: string; fileUrl: string }> {
  return call(cfg, 'POST', '/v1/upscale/upload', input);
}

/** Starts a Topaz upscale of a file already in fal storage. `factor` is how many times bigger, 1 to 4. */
export function startUpscale(cfg: ServerConfig, job: { videoUrl: string; factor: number; look: UpscaleLook; exportId?: string; seconds?: number; jobId: string }): Promise<RemoteJob> {
  return call(cfg, 'POST', '/v1/upscale', job, 60000);
}

export function upscaleStatus(cfg: ServerConfig, id: string): Promise<RemoteJob> {
  return call(cfg, 'GET', `/v1/upscale/${encodeURIComponent(id)}`);
}

/** Nobody wants it anymore: stops it where it's being made, and what it took comes back if it hadn't started. */
export function stopUpscale(cfg: ServerConfig, id: string): Promise<{ stopped: boolean }> {
  return call(cfg, 'DELETE', `/v1/upscale/${encodeURIComponent(id)}`, undefined, 8000);
}

// ---------- Accounts and payments ----------

export interface AccountOptions {
  accounts: boolean;
  /** `sameTab`: Google will bring somebody back in the tab they left in. Missing until its list has this app's address on it. */
  signIn: { email: boolean; google?: string; sameTab?: boolean };
  payments: boolean;
  /** Whether scenes can be switched into new places yet, and when they can. Missing on older servers. */
  switch?: { on: boolean; when?: string };
  /** Anime snippets can be made here. Missing on older servers. */
  anime?: boolean;
  /** 1440p and 4K can be made right now. Missing on older servers. */
  bigger?: boolean;
  /** The director can be talked to right now. Missing on older servers. */
  talk?: boolean;
}

export interface AccountUser {
  email?: string;
  /** Their first name, off a Google sign-in: what the director calls them until they say what they go by. */
  name?: string;
  /** What the director remembers about them (engine/memory.ts), as their account has it. */
  memory?: Memory;
  /** What they have to spend, in dollars. */
  balance: number;
  /** The free first hook is still there to make. */
  freeVideo?: boolean;
  /** This is the owner's own account: everything is open and nothing is charged. */
  owner?: boolean;
}

/** What one payment is: the exact amount in whole dollars, or one of the bigger loads (engine/pricing.ts). */
export type Payment = { item: 'add'; amount: number } | { item: 'add24' | 'add50' | 'add100' };

export function accountOptions(url: string): Promise<AccountOptions> {
  return call({ url }, 'GET', '/v1/account/options', undefined, 12000);
}

export function emailSignIn(url: string, email: string): Promise<{ ok: true }> {
  return call({ url }, 'POST', '/v1/auth/email', { email });
}

export function verifySignIn(url: string, token: string): Promise<{ session: string; user: AccountUser }> {
  return call({ url }, 'POST', '/v1/auth/verify', { token });
}

export function googleSignIn(url: string, credential: string): Promise<{ session: string; user: AccountUser }> {
  return call({ url }, 'POST', '/v1/auth/google', { credential });
}

/** What the director remembers about them, all of it at once. */
export function putMemory(cfg: ServerConfig, memory: Memory): Promise<{ memory: Memory }> {
  return call(cfg, 'PUT', '/v1/me/memory', { memory });
}

export function getMe(cfg: ServerConfig): Promise<{ user: AccountUser; payments: boolean }> {
  return call(cfg, 'GET', '/v1/me', undefined, 12000);
}

export function signOutServer(cfg: ServerConfig): Promise<{ ok: true }> {
  return call(cfg, 'POST', '/v1/auth/signout', {});
}

export function checkoutUrl(cfg: ServerConfig, payment: Payment): Promise<{ url: string }> {
  return call(cfg, 'POST', '/v1/billing/checkout', payment);
}

/** Back from checkout: whether that payment went through, and whether it's on the balance. */
export function paymentStatus(cfg: ServerConfig, id: string): Promise<{ paid: boolean; ready: boolean; user: AccountUser }> {
  return call(cfg, 'GET', `/v1/billing/session?id=${encodeURIComponent(id)}`, undefined, 20000);
}

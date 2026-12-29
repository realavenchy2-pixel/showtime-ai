import { create } from 'zustand';

import { advance, createProject, exportCost, exportVideo, type NewProjectInput } from './actions';
import { respond, runAgent } from './agent';
import { settleAnime } from './anime';
import { settleShown } from './shown';
import { buildSampleProjects } from './sampleProjects';
import type { Project } from './types';
import { upgradeGuide } from './shots';
import { readSong } from './songread';
import { recordVersion } from './versions';

// App state. Projects change only through the engine's pure transitions; after each one the
// director takes whatever steps it can on its own. Real projects are saved on the device.

interface Saved {
  v: 2;
  projects: Project[];
  /** Dollars. Saves from before 2026-12-26 have `credits` instead, which aren't dollars and aren't read. */
  balance?: number;
  /** The welcome and the examples have been seen once. */
  seenWelcome?: boolean;
  /** Opened from the preview link: a reviewer walking through the demo, no paywall. */
  preview?: boolean;
}

/** Pretend dollars for the demo and the preview link: enough to make a few videos. Nothing paid runs there. */
export const DEMO_BALANCE = 200;

const KEY = 'showtime:v2';

interface AppState {
  projects: Record<string, Project>;
  order: string[];
  /** What a signed-in artist has to spend, in dollars, as the studio last said. Pretend in the demo. */
  balance: number;
  seenWelcome: boolean;
  preview: boolean;
  markWelcomed: () => void;
  /** The preview link: start at the welcome, with pretend money to make videos. */
  startPreview: () => void;
  createProject: (input: NewProjectInput) => string;
  removeProject: (id: string) => void;
  /** Applies a pure project transition from the engine, then lets the director carry on. */
  apply: (id: string, fn: (p: Project) => Project) => void;
  /** The artist said something in the chat. */
  send: (id: string, text: string) => void;
  /** Starts the simulated export. Returns `unpaid` when the balance is short. */
  exportVideo: (id: string) => 'started' | 'unpaid';
  /** Takes what an export that renders on this device costs. */
  chargeExport: (id: string) => number | null;
  addToBalance: (n: number) => void;
  /** Advances every running simulated job by `dtMs`. */
  tick: (dtMs: number) => void;
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function load(): Saved | undefined {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return undefined;
    const saved = JSON.parse(raw) as Saved;
    return saved?.v === 2 && Array.isArray(saved.projects) ? saved : undefined;
  } catch {
    return undefined;
  }
}

function seed(): Pick<AppState, 'projects' | 'order' | 'balance' | 'seenWelcome' | 'preview'> {
  const samples = buildSampleProjects();
  const saved = load();
  // A job that was rendering on this device when the app closed can't be resumed; simulated ones can.
  const mine = (saved?.projects ?? [])
    .map((p) => (p.job?.external ? { ...p, job: undefined } : p))
    .map(settleAnime)
    .map(settleShown)
    // Whoever was listening went away with the page: it gets listened to again when it's needed.
    .map((p) => (p.songReadState === 'reading' || p.partRead ? { ...p, partRead: undefined, songReadState: p.songReadState === 'reading' ? undefined : p.songReadState } : p))
    // Exported before versions existed: that export is v1.
    .map((p) => (p.exportState.done && !p.versions?.length ? recordVersion(p, p.createdAt) : p))
    // Set guides from before shot calls get a pose, an angle and a move; their framing and distances stay.
    .map((p) => (p.guides?.length ? { ...p, guides: p.guides.map(upgradeGuide) } : p))
    // Songs set before the director's read get one.
    .map((p) => (p.song && !p.songRead ? { ...p, songRead: readSong(p.song, p.vibe ?? 'Trap', { samples: p.pipeline !== 'live' }) } : p));
  const all = [...mine, ...samples];
  return {
    projects: Object.fromEntries(all.map((p) => [p.id, p])),
    order: all.map((p) => p.id),
    balance: saved?.balance ?? DEMO_BALANCE,
    seenWelcome: !!saved?.seenWelcome,
    preview: !!saved?.preview,
  };
}

export const useApp = create<AppState>((set, get) => ({
  ...seed(),

  createProject: (input) => {
    const p = runAgent(createProject(input));
    set((s) => ({ projects: { ...s.projects, [p.id]: p }, order: [p.id, ...s.order] }));
    return p.id;
  },

  removeProject: (id) => {
    set((s) => {
      const projects = { ...s.projects };
      delete projects[id];
      return { projects, order: s.order.filter((x) => x !== id) };
    });
  },

  apply: (id, fn) => {
    const p = get().projects[id];
    if (!p) return;
    const changed = fn(p);
    if (changed === p) return;
    const next = runAgent(changed);
    set((s) => ({ projects: { ...s.projects, [id]: next } }));
  },

  send: (id, text) => {
    if (!text.trim()) return;
    get().apply(id, (p) => respond(p, text));
  },

  exportVideo: (id) => {
    const p = get().projects[id];
    if (!p) return 'unpaid';
    const cost = exportCost(p);
    if (get().balance < cost) return 'unpaid';
    set((s) => ({ balance: s.balance - cost }));
    get().apply(id, (x) => exportVideo(x, cost));
    return 'started';
  },

  chargeExport: (id) => {
    const p = get().projects[id];
    if (!p) return null;
    const cost = exportCost(p);
    if (get().balance < cost) return null;
    set((s) => ({ balance: s.balance - cost }));
    return cost;
  },

  markWelcomed: () => set({ seenWelcome: true }),
  startPreview: () => set((s) => ({ preview: true, seenWelcome: false, balance: Math.max(s.balance, DEMO_BALANCE) })),

  addToBalance: (n) => set((s) => ({ balance: s.balance + n })),

  tick: (dtMs) => {
    const { projects } = get();
    let changed = false;
    const next: Record<string, Project> = { ...projects };
    for (const id of Object.keys(projects)) {
      const p = projects[id];
      if (!p.job || p.job.external) continue;
      const advanced = advance(p, dtMs);
      next[id] = advanced.job ? advanced : runAgent(advanced);
      changed = true;
    }
    if (changed) set({ projects: next });
  },
}));

// Save real projects (not the samples) a moment after they change. At most one save every 600 ms,
// always of the newest state: a running job ticks many times a second, and a save that waited for
// the ticks to stop would never happen, so closing the app mid-job lost everything since it started.
function saveNow(state: AppState): void {
  const saved: Saved = {
    v: 2,
    projects: state.order.map((id) => state.projects[id]).filter((p) => p && !p.isSample),
    balance: state.balance,
    seenWelcome: state.seenWelcome,
    preview: state.preview || undefined,
  };
  try {
    const s = storage();
    if (!s) return;
    s.setItem(KEY, JSON.stringify(saved, slim));
    if (useSaveStatus.getState().status !== 'saved') useSaveStatus.setState({ status: 'saved' });
  } catch {
    // Storage is full or blocked. The session still works, but the artist has to know it won't
    // survive a reload, and gets a backup to download.
    if (useSaveStatus.getState().status !== 'failed') useSaveStatus.setState({ status: 'failed' });
  }
}

/** An image kept in the media store is saved by its id, never again as a big data URL. */
function slim(this: Record<string, unknown>, key: string, value: unknown): unknown {
  if (key === 'uri' && typeof value === 'string' && value.startsWith('data:') && typeof this.mediaId === 'string') return undefined;
  return value;
}

/** Whether the newest save reached this device's storage. */
export const useSaveStatus = create<{ status: 'unknown' | 'saved' | 'failed' }>(() => ({ status: 'unknown' }));

/** The projects as a file the artist can keep: plans, edits and settings (the footage stays in the browser's media store). */
export function backupBlob(): Blob {
  const state = useApp.getState();
  const projects = state.order.map((id) => state.projects[id]).filter((p) => p && !p.isSample);
  return new Blob([JSON.stringify({ v: 2, at: new Date().toISOString(), projects }, slim)], { type: 'application/json' });
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
useApp.subscribe(() => {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    saveNow(useApp.getState());
  }, 600);
});

// In a browser, whatever changed in the last moment is saved when the page goes away.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined') {
  const flush = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    saveNow(useApp.getState());
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

export function useProject(id: string | undefined): Project | undefined {
  return useApp((s) => (id ? s.projects[id] : undefined));
}

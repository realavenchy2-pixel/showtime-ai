import { Asset } from 'expo-asset';

import type { MediaKind } from './types';
import { markUnsaved, settleUnsaved, useUnsaved } from './unsaved';

// Where footage and songs live in the browser: IndexedDB, so takes survive a reload. If the browser
// won't store something (it's full, or a private window), it stays in memory and the artist is told it's
// only in this tab (unsaved.ts). "Saved" always means it's really on the device.

/** A file the way it's stored: itself, or its bytes where the browser won't take files (a private Safari tab). */
type Stored = Blob | { bytes: ArrayBuffer; type: string };

const DB_NAME = 'showtime-media';
const STORE = 'blobs';

const memory = new Map<string, Blob>();
const urls = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | undefined;

function db(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        // Phones close it when the page has been in the back for a while: the next use opens it again.
        req.result.onclose = () => (dbPromise = undefined);
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }).then((d) => {
    if (!d) dbPromise = undefined;
    return d;
  });
  return dbPromise;
}

/** Runs one transaction, opening the storage again if the connection turned out to be dead. */
async function tx<T>(run: (d: IDBDatabase, done: (value: T) => void) => void, otherwise: T): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const d = await db();
    if (!d) return otherwise;
    try {
      return await new Promise<T>((resolve) => run(d, resolve));
    } catch {
      dbPromise = undefined;
    }
  }
  return otherwise;
}

const read = <T>(id: string): Promise<T | undefined> =>
  tx<T | undefined>((d, done) => {
    const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(id) as IDBRequest<T | undefined>;
    req.onsuccess = () => done(req.result);
    req.onerror = () => done(undefined);
  }, undefined);

/**
 * Writes, and says whether it's on disk. A request can succeed and the whole transaction still be thrown
 * out when the storage is full, so only the transaction finishing counts.
 */
const write = (run: (store: IDBObjectStore) => void): Promise<boolean> =>
  tx<boolean>((d, done) => {
    const t = d.transaction(STORE, 'readwrite', { durability: 'strict' });
    t.oncomplete = () => done(true);
    t.onabort = () => done(false);
    run(t.objectStore(STORE));
  }, false);

// ---------- A take while it's still rolling ----------

// Every second of it goes to disk as it's written, so a phone that kills the tab mid-take can't lose it.
const ROLLING = 'showtime:rolling';

export interface Rolling {
  key: string;
  projectId: string;
  scene?: number;
  type: string;
  width: number;
  height: number;
  fps: number;
  /** Where the song was when the first frame was written. */
  songAt: number;
  /** Pieces on disk so far. */
  parts: number;
}

export function markRolling(take: Rolling | undefined): void {
  try {
    if (take) localStorage.setItem(ROLLING, JSON.stringify(take));
    else localStorage.removeItem(ROLLING);
  } catch {
    // Then it's only in this tab until it's saved, like before.
  }
}

export function rollingTake(): Rolling | undefined {
  try {
    const x = JSON.parse(localStorage.getItem(ROLLING) ?? 'null') as Rolling | null;
    return x?.key && x.projectId && x.parts > 0 ? x : undefined;
  } catch {
    return undefined;
  }
}

export const savePart = (key: string, n: number, blob: Blob): Promise<boolean> => write((s) => s.put(blob, `rolling-${key}-${n}`));

export async function readParts(take: Rolling): Promise<Blob | undefined> {
  const parts: Blob[] = [];
  for (let n = 0; n < take.parts; n++) {
    const part = await read<Blob>(`rolling-${take.key}-${n}`);
    if (!part) break;
    parts.push(part);
  }
  return parts.length ? new Blob(parts, { type: take.type }) : undefined;
}

export const dropParts = (key: string, parts: number): Promise<boolean> =>
  write((s) => {
    for (let n = 0; n <= parts; n++) s.delete(`rolling-${key}-${n}`);
  });

let asked = false;
/** Asks the browser not to clear this out by itself when space runs low. Firefox would stop and ask the artist, so not there. */
function askToKeep(): void {
  if (asked || typeof navigator === 'undefined' || /Firefox/i.test(navigator.userAgent ?? '')) return;
  asked = true;
  void navigator.storage?.persist?.().catch(() => false);
}

/** Leaving would lose it, so the browser checks with them first. Only while something's at stake. */
const holdOn = (e: Event) => e.preventDefault();
useUnsaved.subscribe((s) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.removeEventListener('beforeunload', holdOn);
  if (s.items.length) window.addEventListener('beforeunload', holdOn);
});

/** More than this isn't worth a phone holding twice. It's a couple of minutes of footage. */
const BYTES_MAX = 160 * 1024 * 1024;

/**
 * A private Safari tab won't store a file, but it takes the bytes of one and holds them until it's closed: enough for a
 * take to be there after signing in or paying in the same tab. A full phone turns the bytes down like it did the file.
 */
async function keepBytes(id: string, blob: Blob): Promise<boolean> {
  if (blob.size > BYTES_MAX) return false;
  try {
    const bytes = await blob.arrayBuffer();
    return await write((s) => s.put({ bytes, type: blob.type } satisfies Stored, id));
  } catch {
    return false;
  }
}

/** Asked once, after there's something to lose: the browser won't clear their videos to make room. It can say no, and nothing changes. */
let begged = false;
function keepThem(): void {
  if (begged) return;
  begged = true;
  void navigator.storage?.persist?.().catch(() => undefined);
}

export async function saveMedia(source: Blob | string, kind: MediaKind): Promise<string> {
  keepThem();
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  const id = `${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  memory.set(id, blob);
  askToKeep();
  // Once it is safely on disk, the in-memory copy only costs RAM.
  if (await write((s) => s.put(blob, id))) memory.delete(id);
  else markUnsaved(id, kind, await keepBytes(id, blob));
  return id;
}

/** Another go at storing everything that's only in this tab. Returns how many still are. */
export async function storeAgain(): Promise<number> {
  for (const { id } of useUnsaved.getState().items) {
    const blob = memory.get(id);
    if (blob && !(await write((s) => s.put(blob, id)))) continue;
    memory.delete(id);
    settleUnsaved(id);
  }
  return useUnsaved.getState().items.length;
}

export async function mediaBlob(id: string): Promise<Blob | undefined> {
  const here = memory.get(id);
  if (here) return here;
  const stored = await read<Stored>(id);
  if (!stored || stored instanceof Blob) return stored;
  // Made once: every copy of it is the whole take again.
  const blob = new Blob([stored.bytes], { type: stored.type });
  memory.set(id, blob);
  return blob;
}

/** A URL a <video> or <audio> element can play. Cached, so the same id always gives the same URL. */
export async function mediaUrl(id: string): Promise<string | undefined> {
  const cached = urls.get(id);
  if (cached) return cached;
  const blob = await mediaBlob(id);
  if (!blob) return undefined;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}

/** The URL for `id` if it has been asked for before. */
export function mediaUrlNow(id: string): string | undefined {
  return urls.get(id);
}

// ---------- What was worked out about a file ----------

/** Something small that took a while to work out about a file, kept next to it. It goes when the file does. */
export const keepBeside = (id: string, bytes: Uint8Array): Promise<boolean> => write((s) => s.put(bytes, `${id}:beside`));
export const keptBeside = (id: string): Promise<Uint8Array | undefined> => read<Uint8Array>(`${id}:beside`);

export async function removeMedia(id: string): Promise<void> {
  memory.delete(id);
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
  settleUnsaved(id);
  await write((s) => {
    s.delete(id);
    s.delete(`${id}:beside`);
  });
}

const DEMO_AUDIO: Record<string, number> = {
  'out-the-mud': require('../../assets/audio/out-the-mud.mp3'),
  'late-night': require('../../assets/audio/late-night.mp3'),
  'windy-city': require('../../assets/audio/windy-city.mp3'),
};

export function demoAudioUrl(trackId: string): string | undefined {
  const mod = DEMO_AUDIO[trackId];
  return mod ? Asset.fromModule(mod).uri : undefined;
}

/**
 * Hands a finished file to the artist: the share sheet on phones, a download everywhere else. Closing the
 * sheet is a no, so nothing downloads behind their back.
 */
export async function saveToDevice(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try {
      await nav.share({ files: [file], title: filename });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
      // Sharing files is blocked here: it downloads instead.
    }
  }
  download(blob, filename);
  return 'downloaded';
}

/**
 * Several at once. A phone gets one share sheet with all of them, so one tap puts the lot in the camera roll;
 * everywhere else they download one after the other.
 */
export async function saveAllToDevice(items: { blob: Blob; filename: string }[]): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const files = items.map((x) => new File([x.blob], x.filename, { type: x.blob.type }));
  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
  if (nav.canShare?.({ files }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try {
      await nav.share({ files });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
    }
  }
  for (const x of items) {
    download(x.blob, x.filename);
    // A browser drops downloads that start on top of each other.
    await new Promise((r) => setTimeout(r, 350));
  }
  return 'downloaded';
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // An iPhone asks first, and copies it out while they look on: take it away early and the download stalls.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

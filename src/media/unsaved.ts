import { create } from 'zustand';

import type { MediaKind } from './types';

// Footage that only exists in this tab, because the browser couldn't put it in its storage: it's full, or
// it's a private window. The artist hears about it and can keep the original, or have another go.

export interface Unsaved {
  id: string;
  kind: MediaKind;
  at: number;
  /**
   * A private Safari tab: it's here for as long as the tab is, so it gets through a trip to Google or to checkout and
   * back. Without this, leaving the page at all loses it.
   */
  tab?: boolean;
}

export const useUnsaved = create<{ items: Unsaved[] }>(() => ({ items: [] }));

/** What nobody can make again: what the artist shot, brought or finished. A picture the app made can be made again. */
const ORIGINALS: MediaKind[] = ['take', 'clip', 'song', 'export'];

export function markUnsaved(id: string, kind: MediaKind, tab?: boolean): void {
  if (!ORIGINALS.includes(kind)) return;
  useUnsaved.setState((s) => ({ items: [...s.items.filter((x) => x.id !== id), { id, kind, at: Date.now(), ...(tab ? { tab } : {}) }] }));
}

/** What wouldn't be here after going to another page and coming back, like signing in or paying. */
export const lostByLeaving = (items: Unsaved[]): Unsaved[] => items.filter((x) => !x.tab);

/** It's on the device now, one way or another, or it was thrown away. */
export function settleUnsaved(id: string): void {
  useUnsaved.setState((s) => (s.items.some((x) => x.id === id) ? { items: s.items.filter((x) => x.id !== id) } : s));
}

export const isUnsaved = (id: string | undefined): boolean => !!id && useUnsaved.getState().items.some((x) => x.id === id);

const NAME: Partial<Record<MediaKind, string>> = { take: 'take', clip: 'clip', song: 'song', export: 'finished video' };

/** "This take is only in this tab", "3 files are only in this tab". */
export function unsavedLine(items: Unsaved[]): string {
  return items.length === 1 ? `This ${NAME[items[0].kind] ?? 'file'} is only in this tab` : `${items.length} files are only in this tab`;
}

/** "showtime-take-1804.mp4": when it was shot, so a few of them are easy to tell apart. */
export function originalName(item: Unsaved, type: string): string {
  const at = new Date(item.at);
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
  const kind = type.split(';')[0].trim();
  const ext = ({ 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav' } as Record<string, string>)[kind] ?? (kind.startsWith('audio/') ? 'mp3' : 'mp4');
  return `showtime-${item.kind === 'export' ? 'video' : item.kind}-${time}.${ext}`;
}

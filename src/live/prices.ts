import { exportTotal, type ExportPrice } from '@/engine/pricing';
import { summarize } from '@/engine/summary';
import type { Project } from '@/engine/types';

// What each video's export costs, as the artist's screen shows it, so the director says that number and
// not one of its own.

const shown = new Map<string, { credits: number; why?: string }>();

/** The export price that's on screen, or none while it's still being worked out. */
export function showPrice(projectId: string, price: ExportPrice | undefined, why?: string): void {
  if (price) shown.set(projectId, { credits: exportTotal(price), ...(why ? { why } : {}) });
  else shown.delete(projectId);
}

/** A video as the director sees it, with what exporting it costs once the artist has been shown that. */
export function projectForDirector(p: Project): Record<string, unknown> {
  const exportPrice = shown.get(p.id);
  return { ...summarize(p), ...(exportPrice ? { exportPrice } : {}) };
}

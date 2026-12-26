import { showToast } from '@/components/Toast';
import { useApp } from '@/engine/store';
import { frameAt } from '@/media/frames';
import { dropParts, markRolling, readParts, rollingTake, saveMedia } from '@/media/library.web';

import { addRecorded } from './footage';

/** Shorter than this there was nothing to lose. */
const WORTH_SEC = 3;

/** How much of it really made it to disk: a browser writes in pieces of its own size. */
async function lengthOf(blob: Blob): Promise<number> {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  try {
    return await input.computeDuration();
  } catch {
    return 0;
  } finally {
    input.dispose();
  }
}

/** The tab died while a take was rolling. What was shot is on disk, so it goes back where it belongs. Once, as the app opens. */
export async function rescueTake(): Promise<void> {
  const kept = rollingTake();
  if (!kept) return;
  markRolling(undefined);
  try {
    const p = useApp.getState().projects[kept.projectId];
    const blob = p && !p.shootLocked ? await readParts(kept) : undefined;
    const seconds = blob ? await lengthOf(blob) : 0;
    if (blob && seconds >= WORTH_SEC) {
      const mediaId = await saveMedia(blob, 'take');
      const thumb = await frameAt(blob, 1).catch(() => undefined);
      const from = Math.max(p!.range?.start ?? 0, kept.songAt);
      useApp.getState().apply(kept.projectId, (x) => addRecorded(x, { mediaId, durationSec: seconds, width: kept.width, height: kept.height, fps: kept.fps, songStartSec: kept.songAt, lagMs: 0, sync: 'clock', thumb }, from, false, kept.scene));
      showToast('Your last take got cut off. I saved what you shot.');
    }
  } finally {
    void dropParts(kept.key, kept.parts);
  }
}

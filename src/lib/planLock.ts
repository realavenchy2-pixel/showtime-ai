import { showToast } from '@/components/Toast';
import { suggestedLength } from '@/engine/actions';
import { priceLine } from '@/engine/pricing';
import { composeBrief } from '@/engine/production';
import { useApp } from '@/engine/store';
import { shortOfCredits } from '@/live/account';
import { lockPlan, useServer } from '@/live/session';

import { haptic } from './haptics';
import { openPaywall } from './paying';

/**
 * Locks the plan from everything the artist said, typed or out loud: the vision or idea, what the song
 * is about, the must-haves. `spoken` is a plan made on a call, where the vision is theirs whichever way
 * they started. Returns whether it's being written.
 */
export function lockPlanNow(projectId: string, opts: { spoken?: boolean } = {}): boolean {
  // The newest copy: the artist may have just typed into the plan.
  const p = useApp.getState().projects[projectId];
  if (!p || p.planApproved || p.job || useServer.getState().thinking[projectId]) return false;
  // A live video takes its credit when its paid work starts: check there's one before locking.
  if (shortOfCredits(p)) {
    showToast(`${priceLine(p)}. Get credits to lock the plan.`);
    openPaywall({ back: `/project/${projectId}`, doing: 'plan' });
    return false;
  }
  haptic.confirm();
  lockPlan(projectId, {
    brief: composeBrief(p),
    places: opts.spoken || p.path === 'vision' ? (p.brief ?? '') : '',
    length: p.length ?? suggestedLength(p),
  });
  return true;
}

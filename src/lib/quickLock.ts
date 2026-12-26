import { router } from 'expo-router';
import { useEffect } from 'react';

import { quickBrief } from '@/engine/quickstart';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { owed } from '@/live/account';
import { lockPlan } from '@/live/session';

import { openPaywall } from './paying';

/** The one-tap plan: everything is answered already, so the director writes it now. */
export function lockQuickPlan(projectId: string): void {
  const p = useApp.getState().projects[projectId];
  if (p) lockPlan(projectId, { brief: quickBrief(p), length: 'snippet', places: '' });
}

/**
 * Back from signing in on the way to a one-tap plan (`?go=1`): the video goes live with the new
 * account and the plan locks on its own, so the artist picks up exactly where they were.
 */
export function useQuickLock(go: string | undefined, project: Project | undefined): void {
  const id = project?.id;
  const ready = go === '1' && !!project && project.pipeline === 'live' && !!project.quickStart && !project.planApproved;
  useEffect(() => {
    if (!ready || !id) return;
    router.setParams({ go: undefined });
    const due = owed(useApp.getState().projects[id]);
    if (due) {
      // Back from paying, the plan is filled in and waits: money is never spent without a tap.
      openPaywall({ back: `/project/${id}`, doing: 'plan', due });
      return;
    }
    lockQuickPlan(id);
  }, [ready, id]);
}

import { router } from 'expo-router';

import { friendFilms } from '@/engine/crew';
import { nextActions } from '@/engine/director';
import { keepOnHook, keptPage } from '@/engine/hook';
import { approvePhone, approveSpot, nextOnSet, onSet } from '@/engine/onSet';
import { planReady , fillPlan } from '@/engine/planTalk';
import { currentStage } from '@/engine/stages';
import { useApp } from '@/engine/store';
import { letCallGo, setShowing, setView, useCall } from '@/live/call';
import type { SetCall } from '@/live/setCalls';

import { haptic } from './haptics';
import { lockPlanNow } from './planLock';
import { runAction } from './useRunAction';

// What happens when the director (or the artist, with a tap) calls it: the same calls by voice and by hand.

/**
 * Opens the recorder with the take already on its way: it counts in, the song plays, it stops at the end
 * of the scene and comes back. Nobody has to walk to the phone.
 */
export function rollTake(projectId: string): void {
  const { projects, apply } = useApp.getState();
  const p = projects[projectId];
  const now = p && onSet(p);
  if (!p || p.shootLocked || !p.planApproved || now?.step === 'wrap') return;
  if (!now) return router.push(`/project/${projectId}/record`);
  // Rolling is a yes to the spot and the frame.
  apply(projectId, approvePhone);
  // A friend films on the back camera, and so does whoever turned it around on the call.
  const back = friendFilms(p) || (useCall.getState().status !== 'off' && useCall.getState().facing === 'environment');
  router.push(`/project/${projectId}/record?scene=${now.scene}&roll=1${back ? '&cam=back' : ''}`);
}

/**
 * The next step, whatever it is: keep this scene and set up the next one, lock the plan, or the one button on the
 * screen. `takeId`: the take they were watching when they said keep it.
 */
export function nextStep(projectId: string, takeId?: string): void {
  const { projects, apply } = useApp.getState();
  const p = projects[projectId];
  if (!p) return;
  const now = onSet(p);
  if (now && now.step !== 'background') {
    if (nextOnSet(p, takeId) === p) return;
    haptic.success();
    apply(projectId, (x) => nextOnSet(x, takeId));
    // The shoot's over, so the video itself is what to look at while it's cut. A hook's done already: it plays, on the
    // whole screen, with nobody on a call over it. One that's shot in bits stays on the set until the last one's in.
    if (p.hook) {
      if (useApp.getState().projects[projectId]?.shootLocked) watchHook(projectId);
    } else if (now.step === 'wrap') router.dismissTo(`/project/${projectId}`);
    return;
  }
  if (currentStage(p)?.id === 'looks' && !p.planApproved) {
    if (planReady(p)) lockPlanNow(projectId, { spoken: true });
    return;
  }
  const next = nextActions(p).primary;
  if (!next) return;
  setView('mini');
  runAction(projectId, next);
}

function watchHook(projectId: string): void {
  letCallGo();
  setView('mini');
  router.dismissTo(`/project/${projectId}`);
  router.push(`/project/${projectId}/${keptPage(useApp.getState().projects[projectId])}`);
}

/** The bits that are in are enough: the hook's cut from those. */
export function cutHookNow(projectId: string): void {
  haptic.success();
  useApp.getState().apply(projectId, (p) => keepOnHook(p, undefined, true));
  if (useApp.getState().projects[projectId]?.shootLocked) watchHook(projectId);
}

export function runSet(call: SetCall, projectId: string): void {
  const { apply } = useApp.getState();
  switch (call) {
    case 'show_video':
      return setShowing(true);
    case 'lock_plan':
      // They said go. What nobody said gets picked, so a yes is always a yes.
      apply(projectId, fillPlan);
      return void lockPlanNow(projectId, { spoken: true });
    case 'spot_good':
      return apply(projectId, approveSpot);
    case 'phone_good':
      return apply(projectId, approvePhone);
    case 'roll':
      return rollTake(projectId);
    case 'next':
      return nextStep(projectId);
  }
}

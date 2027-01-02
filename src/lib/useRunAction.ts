import { router } from 'expo-router';

import { approvePlan, buildEdit, finishShooting, generateBroll, lockEdit, makePlates, skipStage, startSwitch } from '@/engine/actions';
import type { NextAction } from '@/engine/director';
import { leaveFixes } from '@/engine/fixes';
import { keepOnHook, keptPage, wrapHook } from '@/engine/hook';
import { videoPrice } from '@/engine/pricing';
import { currentStage } from '@/engine/stages';
import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';

import { openPaywall } from './paying';

/** Turns a director action into navigation or an engine command. */
export function runAction(projectId: string, action: NextAction): void {
  const { apply } = useApp.getState();
  if (action.open) {
    router.push(`/project/${projectId}/${action.open}`);
    return;
  }
  haptic.confirm();
  switch (action.run) {
    case 'finishShooting':
      return apply(projectId, finishShooting);
    case 'keepHook':
      apply(projectId, wrapHook);
      return router.push(`/project/${projectId}/${keptPage(useApp.getState().projects[projectId])}`);
    case 'keepBit':
      apply(projectId, (p) => keepOnHook(p));
      // The last one makes it a video. With another one to shoot, it's back to the camera.
      return router.push(`/project/${projectId}/${useApp.getState().projects[projectId]?.shootLocked ? keptPage(useApp.getState().projects[projectId]) : 'record?scene=0'}`);
    case 'approvePlan':
      return apply(projectId, approvePlan);
    case 'makePlates':
      return apply(projectId, makePlates);
    case 'startSwitch':
      return apply(projectId, (p) => startSwitch(p));
    case 'generateBroll':
      return apply(projectId, (p) => generateBroll(p));
    case 'payForBroll': {
      const { balance, projects } = useApp.getState();
      const due = videoPrice(projects[projectId]);
      if (balance < due) return openPaywall({ back: `/project/${projectId}`, doing: 'cutaways', due });
      return apply(projectId, (p) => generateBroll(p));
    }
    case 'buildEdit':
      return apply(projectId, (p) => buildEdit(p));
    case 'lockEdit':
      return apply(projectId, lockEdit);
    case 'leaveFixes':
      return apply(projectId, leaveFixes);
    case 'skip':
      return apply(projectId, (p) => {
        const stage = currentStage(p);
        return stage ? skipStage(p, stage.id) : p;
      });
  }
}

export function useRunAction(projectId: string) {
  return (action: NextAction) => runAction(projectId, action);
}

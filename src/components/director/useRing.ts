import { router } from 'expo-router';
import { useEffect } from 'react';

import { ring } from '@/live/call';

import { useTalk } from './useTalk';

/** Back from signing in to talk to the director (`?ring=1`): the director calls, once. */
export function useRing(asked: string | undefined, projectId?: string): void {
  const { can, signIn } = useTalk();
  const go = asked === '1' && can && !signIn;
  useEffect(() => {
    if (!go) return;
    router.setParams({ ring: undefined });
    ring(projectId);
  }, [go, projectId]);
}

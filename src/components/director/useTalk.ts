import { router } from 'expo-router';

import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { useAccount } from '@/live/account';
import { callSupported, setView, startCall, useCall } from '@/live/call';
import { pickDirector, useDirector } from '@/live/cast';
import { useDirectorFace } from '@/live/session';
import { useTalking } from '@/live/talking';

import { stopSample } from './sample';

export interface Talk {
  /** There's a director to talk to: the studio has a face, this browser can put it on, and talking isn't turned off. */
  can: boolean;
  /** They could be called if talking were on. */
  possible: boolean;
  /** They have to sign in first. */
  signIn: boolean;
  /** On the line about this right now. */
  onCall: boolean;
  /**
   * Calls them, about a video or before there is one. Call it straight from a tap. `fresh`: a new call
   * even when they're on the line, because who they are just changed.
   */
  talk: (projectId?: string, castId?: string, opts?: { fresh?: boolean }) => void;
}

/** One way to get the director on the line, from any screen. */
export function useTalk(): Talk {
  const director = useDirector();
  const face = useDirectorFace();
  const out = useAccount((a) => a.status === 'out');
  const awake = useAccount((a) => a.options?.talk !== false);
  const onCall = useCall((s) => s.status === 'live' || s.status === 'connecting');
  const supported = callSupported();
  const talking = useTalking();
  const preview = useApp((s) => s.preview);
  // Their faces are there for everyone; talking takes an account, so the minutes have an owner. The
  // preview link is for reviewers: nothing paid runs there and nobody's asked to sign in.
  const signIn = !face && out && !!director && !preview;
  const possible = supported && !!director && awake && (face || signIn);
  return {
    can: possible && talking,
    possible,
    signIn,
    onCall,
    talk: (projectId, castId, opts) => {
      haptic.select();
      stopSample();
      // Getting on with a director is a start: after the call, or after signing in, it's home, not the first screen again.
      useApp.getState().markWelcomed();
      if (castId) pickDirector(castId);
      if (signIn) {
        const back = projectId ? `/project/${projectId}?ring=1` : '/?ring=1';
        router.push(`/signin?next=${encodeURIComponent(back)}`);
        return;
      }
      const call = useCall.getState();
      if (!opts?.fresh && (call.status === 'live' || call.status === 'connecting') && call.projectId === projectId && (!castId || castId === call.castId)) return setView('full');
      // A sample shows how it works; the director only calls about the artist's own videos.
      const about = projectId && !useApp.getState().projects[projectId]?.isSample ? projectId : undefined;
      void startCall({ projectId: about, castId: castId ?? director?.id });
    },
  };
}

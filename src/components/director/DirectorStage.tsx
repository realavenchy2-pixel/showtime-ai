import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';

import { showToast } from '@/components/Toast';
import { stayAwake } from '@/lib/awake';
import { goTo } from '@/lib/goTo';
import { runSet } from '@/lib/runSet';
import { useCall } from '@/live/call';
import { onGoTo, onSetCall } from '@/live/setCalls';

import { CallBubble } from './CallBubble';
import { CallScreen } from './CallScreen';
import { CallWrap } from './CallWrap';
import { Ringing } from './Ringing';

/** Screens that use the camera or need every inch of the phone: no floating face there. */
const BUSY = /\/(record|scout)$/;

/**
 * The director over the whole app: the call when it's on, their face floating while the artist
 * works, and the wrap-up after. Mounted once, above every screen, so moving around never drops a call.
 */
export function DirectorStage() {
  const status = useCall((s) => s.status);
  const view = useCall((s) => s.view);
  const path = usePathname();
  // Lock it, roll, next: what the director calls out loud happens here, above every screen.
  useEffect(() => onSetCall(runSet), []);
  useEffect(() => onGoTo(goTo), []);
  // On the line, the phone stays awake: nobody's touching the screen while they talk.
  const onLine = status === 'connecting' || status === 'live';
  useEffect(() => (onLine ? stayAwake('call') : undefined), [onLine]);
  // No call, right before a hook: the recorder's where they shoot it either way.
  const toCamera = useCall((s) => s.toCamera);
  useEffect(() => {
    if (!toCamera) return;
    useCall.setState({ toCamera: undefined });
    router.push(`/project/${toCamera.id}/record?scene=0`);
    if (toCamera.why) showToast(toCamera.why, { top: true });
  }, [toCamera]);
  if (status === 'off' || status === 'paused') return null;
  if (status === 'ringing') return <Ringing />;
  if (status === 'ended') return <CallWrap />;
  if (view === 'mini' && status !== 'error') return BUSY.test(path) ? null : <CallBubble />;
  return <CallScreen />;
}

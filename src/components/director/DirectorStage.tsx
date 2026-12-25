import { usePathname } from 'expo-router';
import { useEffect } from 'react';

import { stayAwake } from '@/lib/awake';
import { useCall } from '@/live/call';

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
  // On the line, the phone stays awake: nobody's touching the screen while they talk.
  const onLine = status === 'connecting' || status === 'live';
  useEffect(() => (onLine ? stayAwake('call') : undefined), [onLine]);
  if (status === 'off' || status === 'paused') return null;
  if (status === 'ringing') return <Ringing />;
  if (status === 'ended') return <CallWrap />;
  if (view === 'mini' && status !== 'error') return BUSY.test(path) ? null : <CallBubble />;
  return <CallScreen />;
}

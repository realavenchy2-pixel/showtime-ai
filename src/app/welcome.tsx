import { useEffect, useState } from 'react';

import { FrontDoor } from '@/components/FrontDoor';
import { firstFace } from '@/lib/firstFace';
import { useCast, useDirector } from '@/live/cast';

/** The lineup gets this long to be asked for before the first screen goes on without it. */
const LINEUP_MS = 1800;

/** First open: a take turning into a video, with the director in the corner. */
export default function WelcomeScreen() {
  const director = useDirector();
  const state = useCast((s) => s.state);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LINEUP_MS);
    return () => clearTimeout(timer);
  }, []);
  // Nova's here before the lineup is, so the corner is never empty, or one thing and then another.
  const arriving = !director && (state === 'loading' || (state === 'idle' && !waited));
  return <FrontDoor director={director ?? (arriving ? firstFace() : undefined)} arriving={arriving} />;
}

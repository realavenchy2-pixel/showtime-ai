import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { FrontDoor } from '@/components/FrontDoor';
import { addressOf } from '@/lib/credit';
import { firstFace } from '@/lib/firstFace';
import { firstName } from '@/lib/names';
import { pickDirector, useCast } from '@/live/cast';

/** The lineup gets this long to say who that is. */
const WAIT_MS = 2500;

/**
 * showtimeai.app/nova: the address on the end of every video. Whoever just watched one gets the front door right
 * away, a take turning into a video, with the one who directed it in the corner. Any other word goes home.
 */
export default function DirectorLink() {
  const { director } = useLocalSearchParams<{ director: string }>();
  const address = String(director ?? '').toLowerCase();
  const lineup = useCast((s) => s.lineup);
  const state = useCast((s) => s.state);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const who = lineup.find((c) => addressOf(firstName(c.name)) === address);
  const id = who?.id;
  const nobody = !who && (state === 'ready' || state === 'failed' || waited);
  // Nova's still comes with the app, so she's there at once. Anybody else's corner waits for their picture.
  const nova = address === 'nova';
  useEffect(() => {
    if (id) pickDirector(id);
  }, [id]);
  useEffect(() => {
    // No lineup to find her in: it's still her link, so it's the first screen and not home.
    if (nobody) router.replace(nova ? '/welcome' : '/');
  }, [nobody, nova]);
  return <FrontDoor director={who ?? (nova ? firstFace() : undefined)} arriving={!who} />;
}

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { addressOf } from '@/lib/credit';
import { firstName } from '@/lib/names';
import { pickDirector, useCast } from '@/live/cast';
import { color } from '@/theme/tokens';

/** The lineup gets this long to say who that is. */
const WAIT_MS = 2500;

/**
 * showtimeai.app/nova: the address on the end of every video. It opens on that director, so whoever just
 * watched one meets the person who directed it. Any other word goes to the front door.
 */
export default function DirectorLink() {
  const { director } = useLocalSearchParams<{ director: string }>();
  const lineup = useCast((s) => s.lineup);
  const state = useCast((s) => s.state);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const who = lineup.find((c) => addressOf(firstName(c.name)) === String(director ?? '').toLowerCase());
  const done = !!who || state === 'ready' || state === 'failed' || waited;
  useEffect(() => {
    if (!done) return;
    if (who) pickDirector(who.id);
    router.replace(who ? '/welcome' : '/');
  }, [done, who]);
  return <View style={{ flex: 1, backgroundColor: color.stage }} />;
}

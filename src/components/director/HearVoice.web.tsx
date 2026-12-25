import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { Pause, Volume2 } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import type { CastMember } from '@/live/client';
import { color, radius, space } from '@/theme/tokens';

/** A few seconds of the director's voice, before anyone gets on a call. */
export function HearVoice({ member }: { member: CastMember }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  // Another director, or gone from the screen: the voice stops.
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [member.id],
  );
  if (!member.sample) return null;
  const toggle = () => {
    if (playing) {
      audio.current?.pause();
      return setPlaying(false);
    }
    const el = new Audio(member.sample);
    audio.current?.pause();
    audio.current = el;
    el.onended = () => setPlaying(false);
    el.onpause = () => setPlaying(false);
    void el.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  };
  const Icon = playing ? Pause : Volume2;
  return (
    <Press onPress={toggle} style={styles.pill} accessibilityLabel={playing ? `Stop ${member.name}'s voice` : `Hear ${member.name}'s voice`}>
      <Icon size={16} color={color.chalk} />
      <T v="callout">{playing ? 'Stop' : 'Hear them'}</T>
    </Press>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
});

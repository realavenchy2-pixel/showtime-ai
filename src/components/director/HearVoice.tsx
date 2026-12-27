import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { Pause, Volume2 } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import type { CastMember } from '@/live/client';
import { color, radius, space } from '@/theme/tokens';

import { canHear, stopSample, toggleSample, useSample } from './sample';

/** A few seconds of the director's voice, before anyone gets on a call. */
export function HearVoice({ member }: { member: CastMember }) {
  const { sample } = member;
  const playing = useSample() === sample && !!sample;
  // Another director, or gone from the screen: the voice stops.
  useEffect(() => stopSample, [sample]);
  if (!sample || !canHear) return null;
  const Icon = playing ? Pause : Volume2;
  return (
    <Press onPress={() => toggleSample(sample)} style={styles.pill} accessibilityLabel={playing ? `Stop ${member.name}'s voice` : `Hear ${member.name}'s voice`}>
      <Icon size={16} color={color.chalk} />
      <T v="callout">{playing ? 'Stop' : `Hear ${firstName(member.name)}`}</T>
    </Press>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
});

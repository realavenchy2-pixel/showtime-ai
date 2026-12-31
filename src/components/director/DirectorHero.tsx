import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { T } from '@/components/T';
import type { CastMember } from '@/live/client';
import { color, radius, space } from '@/theme/tokens';

import { AudioLines } from '@/components/icons';
import { isLiveOne } from '@/live/cast';

import { DirectorLoop } from './DirectorFace';
import { HearVoice } from './HearVoice';

/** One director, big and moving: their name, their own line, and their voice a tap away. */
export function DirectorHero({ member, children, style, top }: { member: CastMember; children?: ReactNode; style?: StyleProp<ViewStyle>; top?: ReactNode }) {
  return (
    <View style={[styles.card, style]}>
      <DirectorLoop member={member} style={StyleSheet.absoluteFill} />
      {isLiveOne(member.id) ? (
        <View style={[StyleSheet.absoluteFill, styles.wave]}>
          <AudioLines size={96} color={color.success} strokeWidth={2} />
        </View>
      ) : null}
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.92)']} locations={[0, 0.3, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.top}>
        {/* Said up front: these are AI directors, however real they look. */}
        <View style={styles.tag}>
          <T v="micro">AI director</T>
        </View>
        {top ?? <HearVoice member={member} />}
      </View>
      <View style={styles.bottom}>
        <View style={styles.words}>
          <T v="title" accessibilityRole="header">
            {member.name}
          </T>
          {member.line ? <T v="body">{member.line}</T> : null}
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: '100%', aspectRatio: 4 / 5, maxHeight: 460, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  top: { position: 'absolute', left: space.m, right: space.m, top: space.m, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { paddingHorizontal: space.s, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  bottom: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.m },
  words: { gap: 2 },
  wave: { alignItems: 'center', justifyContent: 'center', paddingBottom: 72 },
});

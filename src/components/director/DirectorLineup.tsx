import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { haptic } from '@/lib/haptics';
import { pickDirector, useCast, useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorLoop } from './DirectorFace';
import { HearVoice } from './HearVoice';

/**
 * Meet your director: one of them big and moving, what they're like in their own line, and the rest
 * of the lineup a tap away. Picking one changes who's on every screen.
 */
export function DirectorLineup({ children, short }: { children?: ReactNode; short?: boolean }) {
  const cast = useCast((s) => s.cast);
  const director = useDirector();
  if (!director) return null;
  return (
    <View style={styles.wrap}>
      <View style={[styles.card, short && styles.short]}>
        <DirectorLoop member={director} style={StyleSheet.absoluteFill} />
        <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.92)']} locations={[0, 0.3, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.top}>
          {/* Said up front: these are AI directors, however real they look. */}
          <View style={styles.tag}>
            <T v="micro">AI director</T>
          </View>
          <HearVoice key={director.id} member={director} />
        </View>
        <View style={styles.bottom}>
          <View style={styles.words}>
            <T v="title" accessibilityRole="header">
              {director.name}
            </T>
            {director.line ? (
              <T v="body">{director.line}</T>
            ) : null}
          </View>
          {children}
        </View>
      </View>
      {cast.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Pick your director">
          {cast.map((m) => {
            const on = m.id === director.id;
            return (
              <Press
                key={m.id}
                onPress={() => {
                  haptic.select();
                  pickDirector(m.id);
                }}
                style={styles.member}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${m.name}${m.style ? `, ${m.style.toLowerCase()}` : ''}`}>
                <View style={[styles.face, on && styles.faceOn]}>{m.image ? <Image source={{ uri: m.image }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" /> : null}</View>
                <T v="caption" c={on ? 'chalk' : 'smoke'} numberOfLines={1}>
                  {m.name.split(' ')[0]}
                </T>
              </Press>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  card: { width: '100%', aspectRatio: 4 / 5, maxHeight: 460, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  short: { aspectRatio: undefined, height: 268 },
  top: { position: 'absolute', left: space.m, right: space.m, top: space.m, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tag: { paddingHorizontal: space.s, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  bottom: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.m },
  words: { gap: 2 },
  row: { gap: space.m, paddingRight: space.l },
  member: { width: 64, alignItems: 'center', gap: 4 },
  face: { width: 58, height: 58, borderRadius: 29, overflow: 'hidden', borderWidth: 2, borderColor: color.hairline, backgroundColor: color.flat },
  // Picked is white; pink stays on the one thing to do now.
  faceOn: { borderColor: color.chalk },
});

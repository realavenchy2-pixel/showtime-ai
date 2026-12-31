import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AudioLines, Plus, SlidersHorizontal } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { isLiveOne, pickDirector, useCast, useDirector, useLineup } from '@/live/cast';
import { color, space } from '@/theme/tokens';

import { DirectorHero } from './DirectorHero';
import { playTag } from './tag';

/**
 * Meet your director: one of them big and moving, what they're like in their own line, and the rest
 * of the lineup a tap away. Picking one changes who's on every screen. The first spot is for making
 * their own.
 */
export function DirectorLineup({ children, short, onMake = () => router.push('/director') }: { children?: ReactNode; short?: boolean; onMake?: () => void }) {
  const cast = useLineup();
  const made = useCast((s) => !!s.own);
  const director = useDirector();
  if (!director) return null;
  const Icon = made ? SlidersHorizontal : Plus;
  return (
    <View style={styles.wrap}>
      <DirectorHero member={director} style={short ? styles.short : undefined}>
        {children}
      </DirectorHero>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        <Press onPress={onMake} style={styles.member} accessibilityLabel={made ? 'Change the director you made' : 'Make your own director'}>
          <View style={[styles.face, styles.make]}>
            <Icon size={22} color={color.chalk} />
          </View>
          <T v="caption" c="smoke" numberOfLines={1}>
            {made ? 'Change' : 'Make one'}
          </T>
        </Press>
        <View style={styles.faces} accessibilityRole="radiogroup" accessibilityLabel="Pick your director">
          {cast.map((m) => {
            const on = m.id === director.id;
            return (
              <Press
                key={m.id}
                onPress={() => {
                  haptic.select();
                  pickDirector(m.id);
                  playTag(m.id);
                }}
                style={styles.member}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${m.name}${m.style ? `, ${m.style.toLowerCase()}` : ''}`}>
                <View style={[styles.face, isLiveOne(m.id) && styles.make, on && styles.faceOn]}>{m.image ? <Image source={{ uri: m.image }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" /> : isLiveOne(m.id) ? <AudioLines size={28} color={color.success} strokeWidth={2.4} /> : null}</View>
                <T v="caption" c={on ? 'chalk' : 'smoke'} numberOfLines={1}>
                  {isLiveOne(m.id) ? m.name : firstName(m.name)}
                </T>
              </Press>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  short: { aspectRatio: undefined, height: 268 },
  row: { gap: space.m, paddingRight: space.l },
  faces: { flexDirection: 'row', gap: space.m },
  member: { width: 66, alignItems: 'center', gap: 4 },
  face: { width: 58, height: 58, borderRadius: 29, overflow: 'hidden', borderWidth: 2, borderColor: color.hairline, backgroundColor: color.flat },
  // Picked is white; pink stays on the one thing to do now.
  faceOn: { borderColor: color.chalk },
  make: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed', borderColor: color.hairlineStrong },
});

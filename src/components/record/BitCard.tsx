import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { videoRange } from '@/engine/actions';
import { bitCount, bitUp, guideNow, partLine } from '@/engine/bits';
import { presetOf } from '@/engine/formats';
import { hookCall } from '@/engine/hook';
import type { Light } from '@/engine/light';
import type { Project } from '@/engine/types';
import { SHOES } from '@/engine/whiteRoom';
import { haptic } from '@/lib/haptics';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { DirectorAvatar } from '../director/DirectorAvatar';
import { Press } from '../Press';
import { SetGuide3D } from '../SetGuide3D';
import { T } from '../T';

/** Before each bit: which one it is and what to do in it. With one in, they can stop right there. */
export function BitCard({ project, light, moving, onMove, onShow, onEnough }: { project: Project; light?: Light; moving: boolean; onMove: () => void; onShow: () => void; onEnough: () => void }) {
  const count = bitCount(project);
  const bit = bitUp(project);
  if (!count || !bit) return null;
  // Light that would ruin the take comes before what to do in it.
  const bad = !!light && light !== 'good';
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <DirectorAvatar size={40} />
        <View style={styles.flex}>
          <T v="micro" c="smoke">{`${count.n} of ${count.of}`}</T>
          <T v="label">{bit.title}</T>
        </View>
        <Press
          onPress={() => {
            haptic.select();
            onShow();
          }}
          hitSlop={6}
          style={styles.chip}
          accessibilityLabel={`See ${bit.title.toLowerCase()} in 3D`}>
          <T v="callout">Show me</T>
        </Press>
      </View>
      <T v="callout" accessibilityLiveRegion="polite">
        {bad ? hookCall(project, light) : bit.say}
      </T>
      {count.done ? (
        <Press onPress={onEnough} hitSlop={6} style={styles.enough} accessibilityLabel="That's enough, cut it now">
          <T v="callout" c="smoke">
            {`${count.done} in. That's a video already: `}
            <T v="callout">cut it now</T>
          </T>
        </Press>
      ) : (
        <Press onPress={onMove} hitSlop={6} style={styles.enough} accessibilityLabel={moving ? 'Use this part of the song' : `The part is ${partLine(videoRange(project))}. Pick another one`}>
          <T v="callout" c="smoke">
            {`${partLine(videoRange(project))} of the song. `}
            <T v="callout">{moving ? 'Use this part' : 'Change it'}</T>
          </T>
        </Press>
      )}
    </View>
  );
}

const COUNT: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five' };

/** How it's set up: the room in 3D with the bit that's up moving in it, and the few things to do before it rolls. */
export function BitSetUp({ project, scene, onClose }: { project: Project; scene: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const guide = guideNow(project, scene);
  const preset = presetOf(project);
  const count = bitCount(project);
  const bit = guide?.bit;
  if (!guide || !preset || !bit) return null;
  const first = !project.takes.length;
  return (
    <View style={styles.sheet} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={[styles.page, { paddingTop: insets.top + space.l, paddingBottom: space.l }]}>
        <T v="title" accessibilityRole="header">
          {first ? preset.title : bit.title}
        </T>
        <T v="body" c="smoke">
          {first ? `${COUNT[count?.of ?? 1] ?? count?.of} quick shots, same part of the song every time. The phone never moves. You do.` : bit.say}
        </T>
        <SetGuide3D key={bit.id} guide={guide} height={280} />
        {first ? (
          preset.setup.map((step, i) => (
            <View key={i} style={styles.step}>
              <T v="label" c="smoke" style={styles.n}>
                {String(i + 1)}
              </T>
              <T v="body" style={styles.flex}>
                {step}
              </T>
            </View>
          ))
        ) : null}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.l }]}>
        <Button label={first ? "I'm set up" : 'Got it'} onPress={onClose} />
      </View>
    </View>
  );
}

/** Where their shoes go in the picture, so what's drawn around them is on the floor they're standing on. */
export function ShoesLine() {
  return (
    <View style={[styles.shoes, { top: `${SHOES * 100}%` }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.dash} />
      <View style={styles.tag}>
        <T v="micro">Shoes here</T>
      </View>
      <View style={styles.dash} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.s, width: '100%', maxWidth: 420, padding: space.m, borderRadius: radius.m, backgroundColor: 'rgba(7,7,10,0.78)', borderWidth: 1, borderColor: color.hairlineStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  flex: { flex: 1, minWidth: 0 },
  chip: { minHeight: 36, paddingHorizontal: space.m, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  enough: { minHeight: 32, justifyContent: 'center' },
  sheet: { ...StyleSheet.absoluteFill, backgroundColor: color.stage, zIndex: 20 },
  page: { width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto', paddingHorizontal: gutter, gap: space.l },
  step: { flexDirection: 'row', gap: space.m },
  n: { width: 18 },
  foot: { width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto', paddingHorizontal: gutter, paddingTop: space.m },
  shoes: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: '14%' },
  dash: { flex: 1, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.75)' },
  tag: { paddingHorizontal: space.s, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.scrim },
});

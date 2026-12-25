import { StyleSheet, View } from 'react-native';

import { sceneName, type Scene } from '@/engine/production';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { Check } from './icons';
import { Press } from './Press';
import { T } from './T';

/**
 * One scene at a time: which one is up, which are locked in, and a tap to go look at any of them.
 * `done` says what "locked in" means here: its background, or its takes.
 */
export function SceneSteps({ scenes, index, done, onGo }: { scenes: Scene[]; index: number; done: (i: number) => boolean; onGo: (i: number) => void }) {
  const locked = scenes.filter((s) => done(s.index)).length;
  if (scenes.length < 2) return null;
  return (
    <View style={styles.wrap}>
      <View style={styles.row} accessibilityRole="tablist">
        {scenes.map((s) => {
          const on = s.index === index;
          const ok = done(s.index);
          return (
            <Press
              key={s.section.id}
              onPress={() => {
                haptic.select();
                onGo(s.index);
              }}
              style={[styles.step, on && styles.on]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${sceneName(s)}${ok ? ', locked in' : ''}`}>
              <View style={[styles.fill, ok && styles.done]} />
              <View style={styles.label}>
                {ok ? <Check size={12} color={color.success} strokeWidth={3} /> : null}
                <T v="micro" c={on ? 'chalk' : 'ash'}>{`Scene ${s.index + 1}`}</T>
              </View>
            </Press>
          );
        })}
      </View>
      <T v="caption" c="smoke">
        {locked === scenes.length ? 'Every scene is locked in.' : locked === 0 ? `${scenes.length} scenes. One at a time, get each one right.` : `${locked} of ${scenes.length} locked in.`}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.s },
  row: { flexDirection: 'row', gap: 6 },
  step: { flex: 1, minHeight: 44, justifyContent: 'center', gap: 6, paddingHorizontal: space.xs, borderRadius: radius.s },
  on: { backgroundColor: color.flat },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.hairlineStrong },
  // Locked is done: green, never pink.
  done: { backgroundColor: color.success },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
});

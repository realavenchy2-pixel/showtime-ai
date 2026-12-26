import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Check } from '@/components/icons';
import { CAMERA_LOOKS } from '@/engine/cameraLooks';
import type { CameraLookId } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { Press } from '../Press';
import { T } from '../T';
import { LookFrame } from './LookFrame';
import { DIAL_STOP, useDial } from './useDial';

const CARD = 148;

/**
 * Pick a camera the way you'd turn a dial. Every card is the same frame through that camera's look (their
 * own frame, once they've shot one), so the difference is the look, not the picture. Footage is saved
 * ungraded, so this can change after the shoot.
 */
export function CameraLookPicker({ value, onChange, frame }: { value?: CameraLookId; onChange: (id: CameraLookId) => void; frame?: string }) {
  const dial = useDial({ value, stop: CARD, gap: space.m, onPick: onChange });
  const look = CAMERA_LOOKS[dial.middle];
  const reduced = useReducedMotion();
  const shut = useSharedValue(0);
  const blink = useAnimatedStyle(() => ({ opacity: shut.get() }));
  const { shots } = dial;
  useEffect(() => {
    if (shots && !reduced) shut.set(withSequence(withTiming(0.9, { duration: 40 }), withTiming(0, { duration: 150 })));
  }, [shots, reduced, shut]);

  return (
    <View style={styles.wrap} onLayout={dial.onLayout}>
      <ScrollView {...dial.wheel}>
        {CAMERA_LOOKS.map((l, i) => {
          const on = l.id === value;
          const middle = i === dial.middle;
          return (
            <View key={l.id} style={DIAL_STOP}>
              <Press
                onPress={() => dial.choose(i)}
                style={[styles.card, on && styles.cardOn, !middle && styles.aside]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${l.name}. ${l.feel}`}>
                <LookFrame look={l} frame={frame} />
                {middle ? <Animated.View pointerEvents="none" style={[styles.shut, blink]} /> : null}
                {on ? (
                  <View style={styles.check}>
                    <Check size={14} color={color.stage} strokeWidth={3} />
                  </View>
                ) : null}
              </Press>
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.info} accessibilityLiveRegion="polite">
        <T v="heading">{look.name}</T>
        <T v="callout" style={styles.center}>
          {look.feel}
        </T>
        <T v="caption" c="smoke" style={styles.center}>
          {`${look.science ? `Inspired by ${look.inspiredBy}` : look.inspiredBy}. ${look.usedFor}.`}
        </T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  card: { width: CARD, aspectRatio: 4 / 5, borderRadius: radius.m, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: color.flat },
  cardOn: { borderColor: color.chalk },
  aside: { opacity: 0.55 },
  shut: { ...StyleSheet.absoluteFill, backgroundColor: color.stage },
  check: { position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: color.chalk, alignItems: 'center', justifyContent: 'center' },
  info: { alignItems: 'center', gap: 2, minHeight: 88 },
  center: { textAlign: 'center' },
});

import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { color } from '@/theme/tokens';

import { Press } from '../Press';

const RING = 2 * Math.PI * 42;

/** The red button. A white ring to start, a square to stop, and while it rolls the ring fills up and breathes on the beat. */
export function RecordButton({ state, progress = 0, bpm = 120, size = 92, label, onPress }: { state: 'ready' | 'counting' | 'rolling' | 'off'; progress?: number; bpm?: number; size?: number; label: string; onPress?: () => void }) {
  const rolling = state === 'rolling';
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (rolling) {
      const beatMs = 60000 / bpm;
      pulse.set(withRepeat(withSequence(withTiming(1.07, { duration: 70, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: Math.max(80, beatMs - 70), easing: Easing.out(Easing.cubic) })), -1));
    } else {
      cancelAnimation(pulse);
      pulse.set(withTiming(1, { duration: 120 }));
    }
  }, [bpm, pulse, rolling]);
  const breathing = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));
  const live = state === 'ready' || rolling;
  const scale = size / 92;
  return (
    <Animated.View style={breathing}>
      <Press onPress={onPress} disabled={!onPress} accessibilityLabel={label} style={[styles.button, { width: size, height: size }]}>
        <Svg width={size} height={size} viewBox="0 0 92 92" style={StyleSheet.absoluteFill}>
          <Circle cx={46} cy={46} r={42} stroke="rgba(242,240,236,0.35)" strokeWidth={4} fill="none" />
          {rolling ? (
            <Circle cx={46} cy={46} r={42} stroke={color.chalk} strokeWidth={4} fill="none" strokeDasharray={`${RING * progress} ${RING}`} strokeLinecap="round" transform="rotate(-90 46 46)" />
          ) : (
            <Circle cx={46} cy={46} r={42} stroke={live ? color.chalk : color.ash} strokeWidth={4} fill="none" />
          )}
        </Svg>
        <View style={[{ width: 68 * scale, height: 68 * scale, borderRadius: 34 * scale, backgroundColor: color.rec }, rolling && { width: 32 * scale, height: 32 * scale, borderRadius: 7 }, !live && styles.off]} />
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
  off: { backgroundColor: color.rig },
});

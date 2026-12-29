import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { color, radius, space } from '@/theme/tokens';

import { T } from './T';

interface ToastState {
  text: string | null;
  key: number;
  /** At the top, when what's next is a button at the bottom. */
  top: boolean;
  show: (text: string, top: boolean) => void;
  clear: () => void;
}

const useToast = create<ToastState>((set) => ({
  text: null,
  key: 0,
  top: false,
  show: (text, top) => set((s) => ({ text, top, key: s.key + 1 })),
  clear: () => set({ text: null }),
}));

/** Short confirmations: "Take 2 saved", "Signed out". */
export function showToast(text: string, opts: { top?: boolean } = {}) {
  useToast.getState().show(text, !!opts.top);
}

export function ToastHost() {
  const { text, key, top, clear } = useToast();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!text) return;
    const t = setTimeout(clear, 2600);
    return () => clearTimeout(t);
  }, [text, key, clear]);

  if (!text) return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, top ? { top: insets.top + 60 } : { bottom: insets.bottom + 96 }]}>
      <Animated.View key={key} entering={(top ? FadeInUp : FadeInDown).duration(200)} exiting={(top ? FadeOutUp : FadeOutDown).duration(150)} style={styles.toast} accessibilityLiveRegion="polite">
        <T v="callout" numberOfLines={2}>
          {text}
        </T>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    // Over a call too.
    zIndex: 80,
    alignItems: 'center',
    paddingHorizontal: space.xl,
  },
  toast: {
    maxWidth: 420,
    backgroundColor: color.rig,
    borderRadius: radius.m,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
});

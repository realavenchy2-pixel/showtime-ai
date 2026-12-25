import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { easeOut } from '@/theme/tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface Props extends Omit<PressableProps, 'style' | 'children'> {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** How far the element sinks on press. */
  scaleTo?: number;
}

const curve = Easing.bezier(...easeOut);

/** Roles a screen reader calls checked, not selected. */
const CHECKED = ['radio', 'checkbox', 'switch'];

/** The web build only reads aria props: without these, nobody hears which option is picked or whether a card is open. */
function aria(role: PressableProps['accessibilityRole'], state: PressableProps['accessibilityState'], disabled: boolean): Pick<PressableProps, 'aria-checked' | 'aria-selected' | 'aria-expanded' | 'aria-disabled'> {
  const checks = CHECKED.includes(role ?? '');
  return {
    'aria-checked': checks ? (state?.checked ?? state?.selected) : undefined,
    'aria-selected': checks ? undefined : state?.selected,
    'aria-expanded': state?.expanded,
    'aria-disabled': disabled || undefined,
  };
}

/** Every touchable in the app: sinks a little on press, springs back on release. */
export function Press({ style, children, scaleTo = 0.97, onPressIn, onPressOut, disabled, accessibilityRole, accessibilityState, ...rest }: Props) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      accessibilityRole={accessibilityRole ?? 'button'}
      // Keep selected and checked states from the caller; disabled always reflects the prop.
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
      {...aria(accessibilityRole, accessibilityState, !!disabled)}
      onPressIn={(e) => {
        if (!reduced) scale.set(withTiming(scaleTo, { duration: 120, easing: curve }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withTiming(1, { duration: 160, easing: curve }));
        onPressOut?.(e);
      }}
      style={[style, animated]}>
      {children}
    </AnimatedPressable>
  );
}

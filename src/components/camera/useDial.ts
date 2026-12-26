import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type ViewStyle } from 'react-native';

import { CAMERA_LOOKS, cameraLook } from '@/engine/cameraLooks';
import type { CameraLookId } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { playDial, playShutter, warmCameraSounds } from '@/lib/shutter';

/** The wheel has stopped once it's been still this long. */
const REST_MS = 130;

const LAST = CAMERA_LOOKS.length - 1;

// It stops with a camera in the middle, never between two.
const WHEEL = (Platform.OS === 'web' ? { scrollSnapType: 'x mandatory' } : {}) as ViewStyle;
/** Goes on every stop. */
export const DIAL_STOP = (Platform.OS === 'web' ? { scrollSnapAlign: 'center' } : {}) as ViewStyle;

/**
 * The camera dial: a wheel that clicks past each camera and fires the shutter on the one it stops at.
 * `stop` is how wide one camera is and `gap` what's between two. What a camera looks like on it is up
 * to whoever's showing it.
 */
export function useDial({ value, stop, gap, onPass, onPick }: { value?: CameraLookId; stop: number; gap: number; onPass?: (id: CameraLookId) => void; onPick: (id: CameraLookId) => void }) {
  const step = stop + gap;
  /** Where it opens. A video from before there were cameras has none picked yet, just a place to start. */
  const picked = CAMERA_LOOKS.findIndex((l) => l.id === cameraLook(value).id);
  const [width, setWidth] = useState(0);
  /** The camera in the middle. */
  const [middle, setMiddle] = useState(picked);
  /** Goes up each time the shutter fires, for whatever blinks with it. */
  const [shots, setShots] = useState(0);
  const reel = useRef<ComponentRef<typeof ScrollView>>(null);
  /** The camera going by, without waiting for the screen to catch up. */
  const passing = useRef(picked);
  /** Turning by itself, to one they tapped or the one it opens on: it doesn't click and doesn't pick. */
  const byItself = useRef(true);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => warmCameraSounds(), []);
  useEffect(() => () => clearTimeout(rest.current), []);

  const turnTo = (i: number, animated: boolean) => {
    byItself.current = true;
    reel.current?.scrollTo({ x: i * step, animated });
  };
  // Opens on the camera that's picked, and follows it when something else picks one.
  const follow = useEffectEvent((i: number) => {
    if (passing.current !== i) turnTo(i, true);
    else if (byItself.current) turnTo(i, false);
  });
  useEffect(() => {
    if (width) follow(picked);
  }, [width, picked]);

  const pick = (i: number) => {
    playShutter();
    haptic.confirm();
    setShots((n) => n + 1);
    if (CAMERA_LOOKS[i].id !== value) onPick(CAMERA_LOOKS[i].id);
  };

  const moved = (x: number) => {
    const i = Math.max(0, Math.min(LAST, Math.round(x / step)));
    if (i !== passing.current) {
      passing.current = i;
      setMiddle(i);
      onPass?.(CAMERA_LOOKS[i].id);
      if (!byItself.current) {
        playDial();
        haptic.select();
      }
    }
    clearTimeout(rest.current);
    rest.current = setTimeout(() => {
      const theirs = !byItself.current;
      byItself.current = false;
      if (theirs && CAMERA_LOOKS[passing.current].id !== value) pick(passing.current);
    }, REST_MS);
  };

  return {
    middle,
    shots,
    onLayout: (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width),
    /** Straight to one, from a tap. */
    choose(i: number) {
      pick(i);
      turnTo(i, true);
    },
    /** For the ScrollView. */
    wheel: {
      ref: reel,
      horizontal: true,
      showsHorizontalScrollIndicator: false,
      snapToInterval: step,
      decelerationRate: 'fast' as const,
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => moved(e.nativeEvent.contentOffset.x),
      style: WHEEL,
      contentContainerStyle: { gap, paddingHorizontal: Math.max(0, (width - stop) / 2) },
      accessibilityRole: 'radiogroup' as const,
      accessibilityLabel: 'Cameras',
    },
  };
}

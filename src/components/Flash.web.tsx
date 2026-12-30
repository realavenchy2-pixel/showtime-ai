import { Asset } from 'expo-asset';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FIRST_FLASH } from '@/lib/examples';
import { color } from '@/theme/tokens';

import type { FlashProps, FlashSide } from './Flash';

/** Somebody who asked their phone for less motion gets the still. */
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A take the way the phone saw it, a flash, and the video it became, over and over. The still under it is half of
 * each, so it says the same thing before the clip's here and on a phone that won't play it by itself.
 */
export function Flash({ style, onSide }: FlashProps) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [still] = useState(calm);
  const tell = useEffectEvent((side: FlashSide) => onSide?.(side));
  useEffect(() => {
    const el = ref.current;
    if (!el || still) return;
    let frame = 0;
    let was: FlashSide | undefined;
    const look = () => {
      const side: FlashSide = el.currentTime < FIRST_FLASH.rawSec ? 'raw' : 'finished';
      if (side !== was) {
        was = side;
        tell(side);
      }
      frame = requestAnimationFrame(look);
    };
    const stop = () => cancelAnimationFrame(frame);
    const play = () => void el.play().catch(() => {});
    // A phone saving its battery won't start a video by itself. A tap anywhere does, and it counts when the finger
    // comes off, not when it goes down.
    const taps = ['touchend', 'click'] as const;
    const enough = () => taps.forEach((type) => document.removeEventListener(type, play));
    const go = () => {
      enough();
      stop();
      look();
    };
    el.addEventListener('playing', go);
    el.addEventListener('pause', stop);
    taps.forEach((type) => document.addEventListener(type, play, { passive: true }));
    play();
    return () => {
      stop();
      enough();
      el.removeEventListener('playing', go);
      el.removeEventListener('pause', stop);
    };
  }, [still]);
  const picture = Asset.fromModule(FIRST_FLASH.still).uri;
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      <img src={picture} alt="" style={fill} />
      {still ? null : <video ref={ref} src={Asset.fromModule(FIRST_FLASH.clip).uri} poster={picture} muted loop autoPlay playsInline style={fill} />}
    </View>
  );
}

const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: FIRST_FLASH.keep, display: 'block' } as const;

const styles = StyleSheet.create({
  box: { overflow: 'hidden', backgroundColor: color.flat },
});

import { useEffect, useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Clapperboard } from '@/components/icons';
import { useCall } from '@/live/callState';
import { color } from '@/theme/tokens';

/** The director's live face. The voice plays on its own, so this can come and go with the screen. */
export function DirectorFace({ style, image }: { style?: StyleProp<ViewStyle>; image?: string }) {
  const stream = useCall((s) => s.video);
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream ?? null;
    if (stream) void el.play().catch(() => {});
  }, [stream]);
  return (
    <View style={[styles.box, style]} accessibilityLabel="Your director">
      {stream ? (
        <video ref={ref} muted playsInline autoPlay style={{ width: '100%', height: '100%', objectFit: 'cover', background: '#000' }} />
      ) : image ? (
        <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <Clapperboard size={22} color={color.smoke} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
});

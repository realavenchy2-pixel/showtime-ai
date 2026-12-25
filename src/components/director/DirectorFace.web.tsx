import { type CSSProperties, useEffect, useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCall } from '@/live/callState';
import type { CastMember } from '@/live/client';
import { color } from '@/theme/tokens';

const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 30%', background: '#000', display: 'block' };

function Live({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} muted playsInline autoPlay style={{ ...fill, transform: mirror ? 'scaleX(-1)' : undefined }} />;
}

/** The director's live face. The voice plays on its own, so this can come and go with the screen. */
export function DirectorFace({ style }: { style?: StyleProp<ViewStyle> }) {
  const stream = useCall((s) => s.video);
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      {stream ? <Live stream={stream} /> : null}
    </View>
  );
}

/** What the director sees: the artist's own camera, the front one like a mirror. */
export function MyCamera({ style }: { style?: StyleProp<ViewStyle> }) {
  const stream = useCall((s) => s.me);
  const mirror = useCall((s) => s.facing === 'user');
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      {stream ? <Live stream={stream} mirror={mirror} /> : null}
    </View>
  );
}

/** A director before the call: a few quiet seconds of them, or their picture. */
export function DirectorLoop({ member, style }: { member?: CastMember; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      {member?.video ? (
        <video key={member.id} src={member.video} poster={member.image} muted loop autoPlay playsInline style={fill} />
      ) : member?.image ? (
        <img key={member.id} src={member.image} alt="" style={fill} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', backgroundColor: color.flat },
});

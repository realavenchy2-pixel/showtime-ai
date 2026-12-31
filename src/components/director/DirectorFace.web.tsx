import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCall } from '@/live/callState';
import type { CastMember } from '@/live/client';
import { color } from '@/theme/tokens';

const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 30%', background: '#000', display: 'block' };

function Live({ stream, mirror, whole }: { stream: MediaStream; mirror?: boolean; whole?: boolean }) {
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
  return <video ref={ref} muted playsInline autoPlay style={{ ...fill, transform: mirror ? 'scaleX(-1)' : undefined, ...(whole ? { objectFit: 'contain' as const, objectPosition: '50% 50%', background: 'transparent' } : {}) }} />;
}

/** The director's live face. The voice plays on its own, so this can come and go with the screen. */
export function DirectorFace({ style }: { style?: StyleProp<ViewStyle> }) {
  const stream = useCall((s) => s.video);
  const whole = useCall((s) => s.whole);
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      {stream ? <Live stream={stream} whole={whole} /> : null}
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

// A director's pictures are two crops of one 1152 square: the loop is its full width, 768 tall, starting
// TOP down from the top edge; the still is its middle 768, full height. (Measured on eight of them,
// 2026-12-25: laid over each other at 130 they match to the pixel.)
const SQUARE = 1152;
const SHORT = 768;
const TOP = 130;
/** The loop melts into the still under it, well below the face. */
const MELT = 'linear-gradient(to bottom, #000 78%, transparent 100%)';

/**
 * A director before the call: a few quiet seconds of them, or their picture. The loop is wide, so on an
 * upright screen it would be all face: there it's shown at the size the call will have, with the still
 * filling in below it.
 */
export function DirectorLoop({ member, style }: { member?: CastMember; style?: StyleProp<ViewStyle> }) {
  const [box, setBox] = useState<{ w: number; h: number }>();
  // One player per face: the one the artist is making changes faces without changing who it is.
  const key = `${member?.id}:${member?.from?.face ?? ''}`;
  const upright = !!box && !!member?.poster && !!member.image && box.h > box.w * 1.3;
  let loop = fill;
  let still: CSSProperties | undefined;
  if (upright) {
    const k = Math.max(box.h / (SQUARE - TOP), box.w / SHORT);
    const across = (width: number): CSSProperties => ({ position: 'absolute', left: (box.w - width * k) / 2, width: width * k, maxWidth: 'none', display: 'block' });
    still = { ...across(SHORT), top: -TOP * k, height: SQUARE * k };
    loop = { ...across(SQUARE), top: 0, height: SHORT * k, maskImage: MELT, WebkitMaskImage: MELT };
  }
  return (
    <View style={[styles.box, style]} pointerEvents="none" onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {!box ? null : member?.video ? (
        <>
          {still ? <img key={`${key}:still`} src={member.image} alt="" style={still} /> : null}
          <video key={key} src={member.video} poster={member.poster ?? member.image} muted loop autoPlay playsInline style={loop} />
        </>
      ) : member?.image ? (
        <img key={key} src={box.h > box.w ? member.image : (member.poster ?? member.image)} alt="" style={still ?? fill} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', backgroundColor: color.flat },
});

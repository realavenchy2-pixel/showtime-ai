import { useState } from 'react';
import { PanResponder, Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MicOff } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { setView, useCall } from '@/live/call';
import { color, radius, space } from '@/theme/tokens';

import { DirectorFace } from './DirectorFace';

const W = 96;
const H = 132;
const GAP = 12;
/** Clear of the button pinned to the bottom of most screens. */
const FOOTER = 132;

// The browser would take a drag on the face for scrolling the page.
const grab = (Platform.OS === 'web' ? { touchAction: 'none', cursor: 'grab' } : {}) as ViewStyle;

/**
 * The director, floating over whatever the artist is doing: still talking, still listening. Drag it
 * out of the way, tap it for the whole screen.
 */
export function CallBubble() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const s = useCall();
  /** Where it was dragged to, from its corner at the bottom right. */
  const [spot, setSpot] = useState({ x: 0, y: 0 });
  const [held, setHeld] = useState<{ x: number; y: number }>();
  const minX = -(width - W - GAP * 2);
  const minY = -(height - H - FOOTER - insets.bottom - insets.top - GAP);
  const at = {
    x: Math.min(0, Math.max(minX, spot.x + (held?.x ?? 0))),
    y: Math.min(FOOTER - GAP * 2, Math.max(minY, spot.y + (held?.y ?? 0))),
  };
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
    onPanResponderMove: (_, g) => setHeld({ x: g.dx, y: g.dy }),
    onPanResponderRelease: () => {
      // It settles on the side it was dropped nearest to.
      setSpot({ x: at.x < minX / 2 ? minX : 0, y: at.y });
      setHeld(undefined);
    },
    onPanResponderTerminate: () => setHeld(undefined),
  });
  const onLeft = at.x < minX / 2;
  const name = (s.name ?? 'Your director').split(' ')[0];

  return (
    <View pointerEvents="box-none" style={styles.layer}>
      <View {...pan.panHandlers} style={[styles.spot, grab, { right: GAP - at.x, bottom: insets.bottom + FOOTER - at.y }]}>
        <Press onPress={() => setView('full')} accessibilityLabel={`${name} is on the line. Open the call`} style={[styles.face, s.talking && styles.talking]}>
          <DirectorFace style={StyleSheet.absoluteFill} />
          <View style={styles.name}>
            <T v="micro" numberOfLines={1}>
              {s.status === 'connecting' ? 'Calling' : name}
            </T>
            {s.muted ? <MicOff size={12} color={color.chalk} /> : null}
          </View>
        </Press>
        {/* Sound off, or a loud room: what they're saying is there to read. */}
        {s.caption?.from === 'director' ? (
          <View pointerEvents="none" style={[styles.caption, onLeft ? { left: W + space.s } : { right: W + space.s }, { maxWidth: Math.min(220, width - W - 48) }]}>
            <T v="callout">{s.caption.text}</T>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 50 },
  spot: { position: 'absolute', width: W, height: H },
  face: { width: W, height: H, borderRadius: radius.m, overflow: 'hidden', borderWidth: 2, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  talking: { borderColor: color.chalk },
  name: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 4, backgroundColor: color.scrim },
  caption: { position: 'absolute', bottom: space.s, width: 'max-content' as never, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.m, backgroundColor: color.rig, borderWidth: 1, borderColor: color.hairlineStrong },
});

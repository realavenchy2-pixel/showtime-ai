import { useState } from 'react';
import { PanResponder, Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MicOff } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import { setView, useCall } from '@/live/call';
import { color, radius, space } from '@/theme/tokens';

import { DirectorFace } from './DirectorFace';
import { HoldToTalk } from './HoldToTalk';

const W = 88;
const H = 118;
const GAP = 12;
/** Room for the button under it, with the mic off. */
const HOLD = 52;
/** Starts under the header and the slate: the one thing to do next is always at the bottom. */
const TOP = 176;
const HEADER = 60;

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
  /** Where it was dragged to, from its spot on the right. */
  const [spot, setSpot] = useState({ x: 0, y: 0 });
  const [held, setHeld] = useState<{ x: number; y: number }>();
  const minX = -(width - W - GAP * 2);
  const holds = s.status === 'live' && s.muted && !s.noMic;
  const at = {
    x: Math.min(0, Math.max(minX, spot.x + (held?.x ?? 0))),
    y: Math.min(height - insets.top - insets.bottom - TOP - H - (holds ? HOLD : 0) - GAP, Math.max(HEADER - TOP, spot.y + (held?.y ?? 0))),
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
  const name = firstName(s.name ?? 'Your director');

  return (
    <View pointerEvents="box-none" style={styles.layer}>
      <View {...pan.panHandlers} style={[styles.spot, grab, { right: GAP - at.x, top: insets.top + TOP + at.y }]}>
        <Press onPress={() => setView('full')} accessibilityLabel={s.tapForSound ? `Turn on ${name}'s sound` : `${name} is on the line. Open the call`} style={[styles.face, s.talking && styles.talking]}>
          <DirectorFace style={StyleSheet.absoluteFill} />
          <View style={styles.name}>
            <T v="micro" numberOfLines={1}>
              {s.status === 'connecting' ? 'Calling' : s.tapForSound ? 'Tap for sound' : name}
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
      {/* Its own thing, not part of what's dragged: a thumb that moves while it holds is still holding. */}
      {holds ? (
        <View style={[styles.hold, { right: GAP - at.x, top: insets.top + TOP + at.y + H + space.s }]}>
          <HoldToTalk small />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 50 },
  spot: { position: 'absolute', width: W, height: H },
  hold: { position: 'absolute', width: W },
  face: { width: W, height: H, borderRadius: radius.m, overflow: 'hidden', borderWidth: 2, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  talking: { borderColor: color.chalk },
  name: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 4, backgroundColor: color.scrim },
  caption: { position: 'absolute', bottom: space.s, width: 'max-content' as never, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.m, backgroundColor: color.rig, borderWidth: 1, borderColor: color.hairlineStrong },
});

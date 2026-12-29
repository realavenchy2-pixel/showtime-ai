import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';

import { FIRST_FLASH } from '@/lib/examples';
import { firstFace } from '@/lib/firstFace';
import { firstName } from '@/lib/names';
import { useCast, useDirector } from '@/live/cast';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { DirectorLoop } from './director/DirectorFace';
import { T } from './T';

/** What's around the picture on the page: the title bar over it, the button and the kinds of file under it. */
const AROUND = 236;
/** As tall as it gets. A phone's worth of the director, the way they'd be on a call; a drawing only as tall as it is. */
const TALL = { director: 600, picture: 440, wide: 440, short: 320 };

export interface SongAsk {
  /** The one line the director says. */
  line: string;
  /** For a way in that needs a little more said, like the video game. */
  detail?: string;
  /** What it makes, instead of the director: somebody who came for a video game sees the video game. */
  picture?: number;
  /** Small, under the button: what kind of file, and what it costs. */
  under?: string;
  /** Leaves room for something else that's open on the page. */
  short?: boolean;
}

/**
 * Before there's a song: the director, and the one thing they ask for. Nothing on the picture can be pressed, so
 * the button under it is all there is to do. `short` leaves room for the songs they've used before. `listening`: the
 * file's in and being read, so they say so, and the screen never goes blank on the way to the camera.
 */
export function AskForSong({ line, detail, picture, short, listening }: SongAsk & { listening?: string }) {
  const { width, height } = useWindowDimensions();
  const director = useDirector();
  const loading = useCast((s) => s.state === 'loading' || s.state === 'idle');
  // Nova's still comes with the app, so there's a face before the lineup's in.
  const face = director ?? (loading ? firstFace() : undefined);
  const still = picture ?? (face ? undefined : FIRST_FLASH.still);
  const tall = short ? TALL.short : width > maxWidth ? TALL.wide : still ? TALL.picture : TALL.director;
  return (
    <View style={[styles.card, { height: Math.max(180, Math.min(tall, height - AROUND)) }]}>
      {still ? <Image source={still} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" /> : <DirectorLoop member={face} style={StyleSheet.absoluteFill} />}
      {/* Cut short, the words sit where the picture's busiest, so it goes darker behind them. */}
      <LinearGradient pointerEvents="none" colors={short && still ? ['rgba(0,0,0,0.2)', 'rgba(0,0,0,0.82)', 'rgba(0,0,0,0.96)'] : ['rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.92)']} locations={short && still ? [0, 0.5, 1] : [0, 0.35, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.words}>
        {/* Said up front: these are AI directors, however real they look. */}
        <T v="micro" c="smoke">
          {face ? `${firstName(face.name)}, your AI director` : 'Your AI director'}
        </T>
        <T v="title" accessibilityRole="header" accessibilityLiveRegion="polite">
          {listening === undefined ? line : 'Listening.'}
        </T>
        {listening !== undefined ? (
          <View style={styles.hearing}>
            <Bars />
            <T v="body" numberOfLines={1} style={styles.flex}>
              {listening}
            </T>
          </View>
        ) : detail ? (
          <T v="body">{detail}</T>
        ) : null}
      </View>
    </View>
  );
}

/** Somebody's hearing something. */
function Bars() {
  return (
    <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 160, 60, 220, 110].map((wait) => (
        <Bar key={wait} wait={wait} />
      ))}
    </View>
  );
}

function Bar({ wait }: { wait: number }) {
  const reduced = useReducedMotion();
  const high = useSharedValue(0.35);
  useEffect(() => {
    if (reduced) return;
    high.set(withDelay(wait, withRepeat(withTiming(1, { duration: 380, easing: Easing.inOut(Easing.quad) }), -1, true)));
    return () => cancelAnimation(high);
  }, [high, reduced, wait]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: high.get() }] }));
  return <Animated.View style={[styles.bar, style]} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  hearing: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 20 },
  bar: { width: 3, height: 20, borderRadius: 1.5, backgroundColor: color.accent },
  card: { width: '100%', borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  words: { position: 'absolute', left: space.l, right: space.l, bottom: space.l, gap: space.xs },
});

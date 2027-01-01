import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Platform, StyleSheet, useWindowDimensions, View, type ImageStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';

import { videoRange } from '@/engine/actions';
import { cssFilter } from '@/engine/cameraLooks';
import { formatTime } from '@/engine/director';
import type { NextUp } from '@/engine/hook';
import { PRICE, usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { Song } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { goShoot, nextHook } from '@/lib/hookRun';
import { notNow } from '@/lib/nextUp';
import { useBuying, useFreeHook, useOwner } from '@/live/account';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

import { useTalk } from './director/useTalk';
import { Press } from './Press';
import { T } from './T';

/** How many bars the song is drawn with. */
const BARS = 64;

/**
 * One hook's on their phone, and this is what comes after it: the next part of the same song, marked, in the same
 * spot with the same look. The whole screen is the button. Nothing's charged for pressing it: it's paid for when
 * it's saved, like the last one.
 */
export function NextFifteen({ up }: { up: NextUp }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const owner = useOwner();
  const free = useFreeHook();
  const closed = useBuying() === 'closed';
  const projects = useApp((s) => s.projects);
  const { can, signIn, talk } = useTalk();
  const { last, start, end } = up;
  const song = last.song!;
  const seconds = end - start <= 22 ? 15 : 30;
  const part = `${formatTime(start)} to ${formatTime(end)}`;
  const price = owner ? undefined : free ? 'Free' : usd(PRICE.hook);
  const thumb = (last.takes.find((t) => t.kept) ?? last.takes.at(-1))?.thumb;
  const shot = Object.values(projects)
    .filter((p) => p.song?.audioId === song.audioId && p.takes.length)
    .map(videoRange);
  const go = () => {
    haptic.confirm();
    const id = up.id ?? nextHook(last, start);
    // Started inside the tap, so the browser lets the director's voice play.
    if (id) goShoot(id, can && !signIn ? talk : undefined, { over: true });
  };
  return (
    <Animated.View entering={FadeIn.duration(180)} style={styles.page} accessibilityViewIsModal>
      <Press onPress={go} scaleTo={0.985} style={StyleSheet.absoluteFill} accessibilityLabel={`Shoot the next ${seconds} seconds of ${song.title}, ${part}. Same spot, same look.${price ? ` ${price}${free ? '' : ' when you save it'}` : ''}`}>
        {/* Them, in the last one: the spot and the look they're going back to. */}
        {thumb ? <Image source={thumb} style={[StyleSheet.absoluteFill, Platform.OS === 'web' ? ({ filter: cssFilter(last.cameraLook) } as ImageStyle) : null]} contentFit="cover" /> : null}
        <LinearGradient colors={['rgba(7,7,10,0.55)', 'rgba(7,7,10,0.35)', 'rgba(7,7,10,0.92)', color.stage]} locations={[0, 0.3, 0.68, 1]} style={StyleSheet.absoluteFill} />
        <View style={[styles.words, { paddingBottom: insets.bottom + space.l }]}>
          <T v="micro" c="smoke" numberOfLines={1}>
            {song.title}
          </T>
          <T v="display" style={height < 600 ? styles.short : undefined}>{`The next\n${seconds} seconds`}</T>
          <Wave song={song} shot={shot} next={{ start, end }} />
          <T v="callout" style={styles.tabular}>{`${part}. Same spot, same look.`}</T>
          <View style={styles.button}>
            <T v="title" c="ink">
              {price ? `Shoot it · ${price}` : 'Shoot it'}
            </T>
          </View>
          <T v="caption" c="smoke" style={styles.center}>
            {price && !free ? (closed ? "Paying isn't open yet. Shoot it now, save it when it is." : 'You pay when you save it, not before.') : ' '}
          </T>
        </View>
      </Press>
      <Press
        onPress={() => {
          notNow(up);
          router.push('/history');
        }}
        hitSlop={10}
        style={[styles.later, styles.mine, { top: insets.top + space.s }]}
        accessibilityLabel="Go to every video you've made">
        <T v="callout">Your videos</T>
      </Press>
      <Press onPress={() => notNow(up)} hitSlop={10} style={[styles.later, { top: insets.top + space.s }]} accessibilityLabel="Not now">
        <T v="callout">Not now</T>
      </Press>
    </Animated.View>
  );
}

/** The whole song: what's been shot, and the part that's next, lit. */
function Wave({ song, shot, next }: { song: Song; shot: { start: number; end: number }[]; next: { start: number; end: number } }) {
  const peaks = song.peaks?.length ? song.peaks : [0.6];
  const most = Math.max(...peaks, 0.01);
  const inside = (t: number, x: { start: number; end: number }) => t >= x.start && t < x.end;
  return (
    <Svg width="100%" height={56} viewBox={`0 0 ${BARS * 5} 56`} preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: BARS }, (_, i) => {
        const t = ((i + 0.5) / BARS) * song.durationSec;
        const h = Math.max(5, (peaks[Math.min(peaks.length - 1, Math.floor((i / BARS) * peaks.length))] / most) * 54);
        return <Rect key={i} x={i * 5 + 1} y={(56 - h) / 2} width={3} height={h} rx={1.5} fill={inside(t, next) ? color.accent : color.chalk} opacity={inside(t, next) ? 1 : shot.some((x) => inside(t, x)) ? 0.75 : 0.25} />;
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: color.stage, zIndex: 20 },
  words: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto', paddingHorizontal: gutter, gap: space.m },
  short: { fontSize: 32, lineHeight: 36 },
  button: { minHeight: 84, borderRadius: radius.l, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent, marginTop: space.s },
  tabular: { fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
  mine: { right: undefined, left: space.m },
  later: { position: 'absolute', right: space.m, minHeight: 40, justifyContent: 'center', paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.scrim },
});

import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MediaImage } from '@/components/MediaImage';
import { SaveBanner } from '@/components/SaveBanner';
import { T } from '@/components/T';
import type { Take } from '@/engine/types';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { useUnsaved } from '@/media/unsaved';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';
import { KeepOrAgain } from './KeepOrAgain';

/**
 * Right after a take: the director watches it back and says it straight, keep it or run it back, with
 * the one reason. The artist always has the last word.
 */
export function TakeVerdict({ take, n, watching, onUse, onAgain }: { take: Take; n: number; watching: boolean; onUse: () => void; onAgain: () => void }) {
  const insets = useSafeAreaInsets();
  const director = useDirector();
  const name = director ? firstName(director.name) : 'Your director';
  const review = take.review;
  const again = review?.verdict === 'again';
  const frame = review ? review.frameMediaId : undefined;
  const loose = useUnsaved((s) => s.items.some((x) => x.id === take.mediaId));
  return (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]} accessibilityLiveRegion="polite">
      <View style={styles.head}>
        <DirectorAvatar size={56} />
        <View style={styles.flex}>
          <T v="micro" c="ash">
            {`Take ${n}`}
          </T>
          <T v="title" accessibilityRole="header">
            {review ? (again ? 'Run it back' : "That's a keeper") : loose ? 'Got the take' : 'Take saved'}
          </T>
        </View>
        {frame ? <MediaImage mediaId={frame} style={styles.frame} label="The moment they mean" /> : null}
      </View>
      <T v="body" c={review ? 'chalk' : 'smoke'}>
        {review?.note || (watching ? `${name}'s checking it. You don't have to wait.` : "They didn't get a look at this one. If it felt right, keep it.")}
      </T>
      {loose ? <SaveBanner inset /> : null}
      {/* Nobody looked at it: keeping it is as good as any call. */}
      <KeepOrAgain verdict={review?.verdict ?? (watching ? undefined : 'keep')} onKeep={onUse} onAgain={onAgain} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    width: '100%',
    maxWidth,
    gap: space.m,
    padding: space.l,
    borderTopLeftRadius: radius.l,
    borderTopRightRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  flex: { flex: 1, minWidth: 0 },
  frame: { width: 64, height: 64, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
});

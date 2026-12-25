import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { RotateCcw } from '@/components/icons';
import { MediaImage } from '@/components/MediaImage';
import { T } from '@/components/T';
import type { Take } from '@/engine/types';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';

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
  return (
    <Animated.View entering={FadeInDown.duration(220)} style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]} accessibilityLiveRegion="polite">
      <View style={styles.head}>
        <DirectorAvatar size={56} />
        <View style={styles.flex}>
          <T v="micro" c="ash">
            {`Take ${n}`}
          </T>
          <T v="title" accessibilityRole="header">
            {review ? (again ? 'Run it back' : "That's a keeper") : watching ? `${name}'s watching it back` : 'Take saved'}
          </T>
        </View>
        {frame ? <MediaImage mediaId={frame} style={styles.frame} label="The moment they mean" /> : null}
      </View>
      <T v="body" c={review ? 'chalk' : 'smoke'}>
        {review?.note || (watching ? 'Give them a second. You can keep going whenever you want.' : "They didn't get a look at this one. If it felt right, keep it.")}
      </T>
      {/* What they said is the button to press; the other way is always there too. */}
      <Button label={again ? 'Run it back' : 'Use this take'} icon={again ? RotateCcw : undefined} onPress={again ? onAgain : onUse} />
      <Button label={again ? 'Keep it anyway' : 'Run it again'} variant="quiet" onPress={again ? onUse : onAgain} />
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

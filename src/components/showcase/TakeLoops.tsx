import { ScrollView, StyleSheet, View } from 'react-native';

import { LoopVideo } from '@/components/LoopVideo';
import { T } from '@/components/T';
import { SAME_TAKE } from '@/lib/examples';
import { color, radius, space } from '@/theme/tokens';

/** One take, finished other ways. The same two seconds in every one, so the difference is the finish. */
export function TakeLoops() {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {SAME_TAKE.map((s) => (
        <View key={s.id} style={styles.one}>
          <View style={styles.clip}>
            <LoopVideo source={s.source} style={StyleSheet.absoluteFill} />
          </View>
          <T v="caption" c="smoke">
            {s.title}
          </T>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.m },
  one: { gap: space.xs },
  clip: { width: 150, aspectRatio: 9 / 16, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
});

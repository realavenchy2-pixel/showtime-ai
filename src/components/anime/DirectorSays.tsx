import { StyleSheet, View } from 'react-native';

import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from '../director/DirectorAvatar';
import { T } from '../T';

/** The director's face and what they say about it. No call from here: the work's on the page. */
export function DirectorSays({ line }: { line: string }) {
  const director = useDirector();
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <DirectorAvatar size={44} />
      <View style={styles.body}>
        <T v="micro" c="ash">
          {director ? `${firstName(director.name)}, your director` : 'Your director'}
        </T>
        <T v="body">{line}</T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  body: { flex: 1, minWidth: 0, gap: space.xs },
});

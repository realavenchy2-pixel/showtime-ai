import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { DirectorCard } from '@/components/director/DirectorCard';
import { ChevronRight } from '@/components/icons';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { STAGES } from '@/engine/stages';
import { GUIDE } from '@/lib/guide';
import { useSwitchOpens } from '@/live/account';
import { color, space } from '@/theme/tokens';

/** How a video gets made, step by step, with the director there to ask. */
export default function GuideScreen() {
  const opens = useSwitchOpens();
  return (
    <Screen>
      <View style={styles.head}>
        <T v="title" accessibilityRole="header">
          How it works
        </T>
      </View>
      <DirectorCard line="Song to finished video, and I'm there the whole way. Ask me anything." />
      <View style={styles.list}>
        {STAGES.map((s) => (
          <Press key={s.id} onPress={() => router.push(`/tutorial/${s.id}`)} scaleTo={0.99} style={styles.row} accessibilityLabel={`Step ${s.n}, ${s.title}`}>
            <T v="label" c="smoke" style={styles.num}>
              {String(s.n).padStart(2, '0')}
            </T>
            <View style={styles.text}>
              <T v="callout">{s.title}</T>
              <T v="caption" c="smoke" numberOfLines={2}>
                {s.id === 'switch' && opens ? `${s.summary}. Opens in ${opens}.` : GUIDE[s.id].line}
              </T>
            </View>
            <ChevronRight size={20} color={color.ash} />
          </Press>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    paddingTop: space.l,
  },
  list: {
    gap: space.xs,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    borderBottomWidth: 1,
    borderBottomColor: color.hairline,
    paddingVertical: space.s,
  },
  num: {
    width: 30,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});

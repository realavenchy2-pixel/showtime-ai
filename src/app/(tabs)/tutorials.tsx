import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { DirectorCard } from '@/components/director/DirectorCard';
import { useTalk } from '@/components/director/useTalk';
import { ChevronRight } from '@/components/icons';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { STAGES } from '@/engine/stages';
import { GUIDE } from '@/lib/guide';
import { useSwitchOpens } from '@/live/account';
import { color, radius, space } from '@/theme/tokens';

/** The fastest way in, and what most people came for. */
const HOOK_STEPS = [
  { title: 'Upload your song', line: 'Your director finds the part that hits.' },
  { title: 'Do one take', line: 'The song plays, the words come up, and you perform it to your phone.' },
  { title: 'Save your post', line: 'It comes back lit, cut on the beat, with your words on the screen.' },
];

/** How a video gets made, step by step, with the director there to ask. */
export default function GuideScreen() {
  // A step that can't be done yet isn't one: it's back, in its place, the day it opens.
  const opens = useSwitchOpens();
  const steps = STAGES.filter((s) => s.id !== 'switch' || !opens);
  const { can } = useTalk();
  return (
    <Screen>
      <View style={styles.head}>
        <T v="title" accessibilityRole="header">
          How it works
        </T>
      </View>
      <View style={styles.hook}>
        <T v="label">Shoot a hook</T>
        {HOOK_STEPS.map((step, i) => (
          <View key={step.title} style={styles.step}>
            <T v="label" c="smoke" style={styles.count}>
              {i + 1}
            </T>
            <View style={styles.text}>
              <T v="callout">{step.title}</T>
              <T v="caption" c="smoke">
                {step.line}
              </T>
            </View>
          </View>
        ))}
        <Button label="Shoot my hook" onPress={() => router.push('/new')} />
      </View>
      <DirectorCard line={can ? "I'm there the whole way. Ask me anything." : "I'm there the whole way, from your song to the last cut."} />
      <View style={styles.list}>
        <T v="heading" style={styles.more}>
          Or a full video, step by step
        </T>
        {steps.map((s, i) => (
          <Press key={s.id} onPress={() => router.push(`/tutorial/${s.id}`)} scaleTo={0.99} style={styles.row} accessibilityLabel={`Step ${i + 1}, ${s.title}`}>
            <T v="label" c="smoke" style={styles.num}>
              {String(i + 1).padStart(2, '0')}
            </T>
            <View style={styles.text}>
              <T v="callout">{s.title}</T>
              <T v="caption" c="smoke" numberOfLines={2}>
                {GUIDE[s.id].line}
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
  hook: {
    gap: space.l,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  step: {
    flexDirection: 'row',
    gap: space.m,
  },
  count: {
    width: 18,
  },
  more: {
    paddingTop: space.m,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});

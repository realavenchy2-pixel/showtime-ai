import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { DirectorCard } from '@/components/director/DirectorCard';
import { useTalk } from '@/components/director/useTalk';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { STAGE_BY_ID } from '@/engine/stages';
import type { StageId } from '@/engine/types';
import { GUIDE, stepsFor } from '@/lib/guide';
import { useSwitchOpens } from '@/live/account';
import { color, radius, space } from '@/theme/tokens';

/** One step: what the director says about it, what you do there, and them a tap away. */
export default function GuideStepScreen() {
  const { stage, project } = useLocalSearchParams<{ stage: StageId; project?: string }>();
  const def = STAGE_BY_ID[stage as StageId];
  const opens = useSwitchOpens();
  const { possible } = useTalk();
  if (!def) return null;
  const { line } = GUIDE[def.id];
  const steps = stepsFor(def.id, possible);
  // The switch isn't one of the steps until it's open, so the ones after it move up.
  const n = opens && def.n > STAGE_BY_ID.switch.n ? def.n - 1 : def.n;
  return (
    <Screen header={<Header title={def.title} kicker={def.id === 'switch' && opens ? 'How it works' : `How it works, step ${n}`} close fallback="/tutorials" />}>
      <DirectorCard line={line} projectId={project} label="Ask me about it" />
      {def.id === 'switch' && opens ? (
        <View style={styles.note}>
          <T v="body">{`Opens in ${opens}.`}</T>
          <T v="caption" c="smoke">
            Until then every video is shot where you are. Everything else works today.
          </T>
        </View>
      ) : null}
      <View style={styles.steps}>
        {steps.map((step, i) => (
          <View key={step} style={styles.step}>
            <T v="label" c="smoke" style={styles.num}>
              {i + 1}
            </T>
            <T v="body" style={styles.flex}>
              {step}
            </T>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: {
    gap: 2,
    padding: space.l,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
  steps: {
    gap: space.l,
  },
  step: {
    flexDirection: 'row',
    gap: space.m,
  },
  num: {
    width: 22,
  },
  flex: {
    flex: 1,
  },
});

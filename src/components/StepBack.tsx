import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { revisit } from '@/engine/actions';
import { currentStage, previousStage, STAGE_BY_ID, stageNumber, stagesFor, stagesToRedo } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Project, StageId } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { Dialog } from './Dialog';
import { ChevronLeft } from './icons';
import { Press } from './Press';
import { T } from './T';

/**
 * Going back a step, from anywhere. When nothing after it is made yet it just goes; when something
 * would be made again it says what, first. Takes, clips and ideas always stay.
 */
export function useStepBack(project: Project, opts: { open?: boolean; onGone?: () => void } = {}) {
  const apply = useApp((s) => s.apply);
  const [asking, setAsking] = useState<StageId | null>(null);
  const go = (stage: StageId) => {
    apply(project.id, (p) => revisit(p, stage));
    setAsking(null);
    opts.onGone?.();
    if (opts.open) router.replace(`/project/${project.id}/${stage}`);
  };
  const ask = (stage: StageId) => {
    haptic.select();
    if (stagesToRedo(project, stage).length === 0 && !project.job) go(stage);
    else setAsking(stage);
  };
  const redo = asking ? stagesToRedo(project, asking) : [];
  const title = asking ? STAGE_BY_ID[asking].title : '';
  return {
    ask,
    dialog: (
      <Dialog
        visible={!!asking}
        title={asking ? `Go back to ${title}?` : ''}
        body={redo.length ? `${[title, ...redo.map((s) => s.title)].join(', ').replace(/, ([^,]*)$/, ' and $1')} get made again. Your takes, clips and ideas stay.` : 'This step gets made again. Your takes, clips and ideas stay.'}
        confirmLabel="Go back"
        onCancel={() => setAsking(null)}
        onConfirm={() => asking && go(asking)}
      />
    ),
  };
}

/** Where you are, with the way back always on screen: "‹ Plan · Step 3 of 7". */
export function StepBar({ project, onBack }: { project: Project; onBack: (stage: StageId) => void }) {
  const current = currentStage(project);
  const before = previousStage(project);
  const total = stagesFor(project).length;
  return (
    <View style={styles.bar}>
      {before ? (
        <Press onPress={() => onBack(before.id)} hitSlop={6} style={styles.back} accessibilityLabel={`Back to ${before.title}`}>
          <ChevronLeft size={16} color={color.chalk} strokeWidth={2.4} />
          <T v="caption" c="chalk">{`Back to ${before.title.toLowerCase()}`}</T>
        </Press>
      ) : (
        <View />
      )}
      {current ? <T v="caption" c="ash" style={styles.tabular}>{`Step ${stageNumber(project, current.id)} of ${total}`}</T> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36, paddingLeft: space.s, paddingRight: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  tabular: { fontVariant: ['tabular-nums'] },
});

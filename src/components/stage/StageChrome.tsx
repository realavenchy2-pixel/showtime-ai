import type { ComponentRef, ReactNode, Ref } from 'react';
import { type ScrollView, StyleSheet, View } from 'react-native';

import { currentStage, STAGE_BY_ID, stageNumber, stageStatus } from '@/engine/stages';
import type { Project, StageId } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { CallButton } from '../director/CallButton';
import { Press } from '../Press';
import { SaveBanner } from '../SaveBanner';
import { Header, Screen } from '../Screen';
import { StageGlyph } from '../StageGlyph';
import { StepBar, useStepBack } from '../StepBack';
import { T } from '../T';

interface Props {
  project: Project;
  stage: StageId;
  children: ReactNode;
  footer?: ReactNode;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}

/** Shared frame for every stage screen: scene number, title, state, the way back, and the pinned action. */
export function StageScreen({ project, stage, children, footer, scrollRef }: Props) {
  const def = STAGE_BY_ID[stage];
  const status = stageStatus(project, stage);
  const back = useStepBack(project, { open: true });
  // On the step you're on, the one before it is a tap away. A finished step opens again right here.
  const here = currentStage(project)?.id === stage;
  return (
    <Screen
      scrollRef={scrollRef}
      header={
        <Header
          kicker={`Stage ${String(stageNumber(project, stage)).padStart(2, '0')}${def.optional ? ', optional' : ''}`}
          title={def.title}
          fallback={`/project/${project.id}`}
          right={
            <View style={styles.right}>
              <CallButton project={project} />
              <StageGlyph status={status} />
            </View>
          }
        />
      }
      footer={footer}>
      {here ? (
        <StepBar project={project} onBack={back.ask} />
      ) : (status === 'done' || status === 'skipped') && !project.isSample && stage !== 'export' ? (
        <Press onPress={() => back.ask(stage)} style={styles.reopen} accessibilityLabel={`Change ${def.title.toLowerCase()}`}>
          <T v="caption">{`Change ${def.title.toLowerCase()}`}</T>
        </Press>
      ) : null}
      {back.dialog}
      <SaveBanner inset />
      {status === 'locked' ? (
        <View style={styles.notice}>
          <T v="body" c="smoke">
            This stage opens once the ones before it are done. Your director will bring you here.
          </T>
        </View>
      ) : (
        children
      )}
    </Screen>
  );
}

/** Footer content while a job runs. */
export function JobBar({ project }: { project: Project }) {
  const job = project.job;
  if (!job) return null;
  const pct = Math.round(job.progress * 100);
  return (
    <View style={styles.job} accessibilityLabel={`${job.label}, ${pct} percent`}>
      <View style={styles.jobHead}>
        <T v="callout" style={styles.flex} numberOfLines={1}>
          {job.label}
        </T>
        <T v="label" c="accent">{`${pct}%`}</T>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

/** Shown in place of the action when a stage is already wrapped. */
export function WrappedNote({ text = 'Wrapped. To change it, tap this stage on the slate and go back.' }: { text?: string }) {
  return (
    <T v="caption" c="ash" style={styles.center}>
      {text}
    </T>
  );
}

const styles = StyleSheet.create({
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  reopen: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space.m,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  notice: {
    paddingVertical: space.xxl,
  },
  job: {
    gap: space.s,
    paddingVertical: space.s,
  },
  jobHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  flex: {
    flex: 1,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: color.rig,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: color.accent,
  },
  center: {
    textAlign: 'center',
    paddingVertical: space.s,
  },
});

export const stageStyles = StyleSheet.create({
  card: {
    backgroundColor: color.curtain,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.hairline,
    padding: space.l,
    gap: space.m,
  },
  block: {
    gap: space.m,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  flex: {
    flex: 1,
  },
});

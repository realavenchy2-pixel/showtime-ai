import { router, useLocalSearchParams } from 'expo-router';

import { useState } from 'react';

import { DirectorSays } from '@/components/anime/DirectorSays';
import { BoardSheet } from '@/components/board/BoardSheet';
import { Storyboard } from '@/components/board/Storyboard';
import { Button } from '@/components/Button';
import { CallButton } from '@/components/director/CallButton';
import { goBack, Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { nextActions } from '@/engine/director';
import { useApp, useProject } from '@/engine/store';
import { boardIsNext, markBoardSeen, storyboard } from '@/engine/storyboard';
import { haptic } from '@/lib/haptics';
import { useServer } from '@/live/session';

/** The storyboard: the whole shoot at a glance, between the plan and the first take. */
export default function BoardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const apply = useApp((s) => s.apply);
  const thinking = useServer((s) => !!s.thinking[id]);
  const [open, setOpen] = useState<string>();
  /** What was said before they came here. Anything after it is about this board. */
  const [before] = useState(() => project?.messages.length ?? 0);
  if (!project?.planApproved) {
    return (
      <Screen header={<Header title="Storyboard" fallback={project ? `/project/${project.id}` : '/'} />}>
        <T v="body" c="smoke">
          Your storyboard shows up here once the plan is locked.
        </T>
      </Screen>
    );
  }
  // Past it already: it's here to look at, and the way out is back.
  const first = boardIsNext(project);
  const go = () => {
    haptic.confirm();
    apply(project.id, markBoardSeen);
    const latest = useApp.getState().projects[project.id];
    const next = latest && nextActions(latest).primary?.open;
    // Switched scenes pick their backgrounds first; otherwise it's straight to scene one.
    router.replace(`/project/${project.id}/${next === 'looks' ? 'looks' : 'shoot'}`);
  };
  const board = storyboard(project);
  const answer = project.messages.slice(before).findLast((m) => m.from === 'director');
  const opened = board.frames.find((f) => f.id === open);
  return (
    <Screen
      header={<Header kicker={project.title} title="Storyboard" fallback={`/project/${project.id}`} right={<CallButton project={project} />} />}
      footer={
        first ? (
          <>
            <Button label="Let's shoot" onPress={go} />
            <Button label="Change something" variant="quiet" onPress={() => router.replace(`/project/${project.id}/looks`)} />
          </>
        ) : (
          <Button label="Back to the video" variant="secondary" onPress={() => goBack(`/project/${project.id}`)} />
        )
      }>
      {!first ? null : thinking || answer ? (
        <DirectorSays line={thinking ? 'Hold on, changing it now.' : answer!.text} />
      ) : (
        <T v="caption" c="smoke">
          All of it is in. Tap any shot to change it.
        </T>
      )}
      <Storyboard board={board} format={project.formats[0] ?? '9:16'} onOpen={first && !thinking ? (f) => setOpen(f.id) : undefined} />
      {opened ? <BoardSheet project={project} frame={opened} onClose={() => setOpen(undefined)} /> : null}
    </Screen>
  );
}

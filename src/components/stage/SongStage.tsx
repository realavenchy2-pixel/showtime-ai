import { useState } from 'react';

import { partOpen, updateSong } from '@/engine/actions';
import { stageStatus } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';

import { Button } from '../Button';
import { PartPick } from '../PartPick';
import { SongForm, songChoiceReady, type SongChoice } from '../SongForm';
import { JobBar, StageScreen, WrappedNote } from './StageChrome';

/** Stage 1, reopened: change the track, or the part of it the video is. */
export function SongStage({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const [choice, setChoice] = useState<SongChoice>({ song: project.song, formats: project.formats });
  const status = stageStatus(project, 'song');
  // The same song with its part moved is still the same song.
  const another = choice.song?.id !== project.song?.id || choice.song?.audioId !== project.song?.audioId;
  const changed = another || choice.formats.join() !== project.formats.join();

  return (
    <StageScreen
      project={project}
      stage="song"
      footer={
        project.job ? (
          <JobBar project={project} />
        ) : status === 'done' && !changed ? (
          <WrappedNote text={partOpen(project) ? 'Slide the part any time before you shoot. The plan moves with it.' : 'This is the song the video is cut to.'} />
        ) : (
          <Button
            label="Use this song"
            disabled={!songChoiceReady(choice)}
            onPress={() => {
              if (songChoiceReady(choice)) apply(project.id, (p) => updateSong(p, { song: choice.song, formats: choice.formats }));
            }}
          />
        )
      }>
      <SongForm value={choice} onChange={setChoice} part={!another && project.song?.analyzed && !project.anime ? <PartPick project={project} /> : undefined} />
    </StageScreen>
  );
}

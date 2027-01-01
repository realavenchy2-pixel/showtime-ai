import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { AnimeBoard } from '@/components/anime/AnimeBoard';
import { AnimeHero } from '@/components/anime/AnimeHero';
import { AnimeSetup } from '@/components/anime/AnimeSetup';
import { AnimeWork } from '@/components/anime/AnimeWork';
import { AnimeWriting } from '@/components/anime/AnimeWriting';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { animeStarted, animeStep } from '@/engine/anime';
import { useProject } from '@/engine/store';
import { readSong, useServer } from '@/live/session';

/** An anime snippet, from the song to a post: set it up, read the storyboard, see it drawn, bring it to life, save it. */
export default function AnimeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const live = useServer((s) => s.status === 'on') && project?.pipeline === 'live';
  // The words come from listening to the song. Once per song; it says no by itself when that's been done.
  useEffect(() => {
    if (live && id) readSong(id);
  }, [live, id]);

  if (!project?.song)
    return (
      <Screen header={<Header title="Snippet" fallback="/" />}>
        <T v="body" c="smoke">
          This one isn&apos;t on this device anymore.
        </T>
      </Screen>
    );
  if (!project.anime) return <Redirect href={`/project/${project.id}`} />;
  const step = animeStep(project.anime);
  if (step === 'writing') return <AnimeWriting project={project} />;
  // Who it is comes before what happens to them.
  if (step === 'setup' && !project.anime.hero.picked) return <AnimeHero project={project} />;
  if (step === 'setup') return <AnimeSetup project={project} />;
  // Nothing drawn yet, and nothing on its way: it's still all words.
  const { hero, shots } = project.anime;
  const drawing = !!hero.making || (!!hero.error && !!hero.tries) || shots.some((s) => s.making === 'art');
  return animeStarted(project.anime) || drawing ? <AnimeWork project={project} /> : <AnimeBoard project={project} />;
}

import { useLocalSearchParams } from 'expo-router';

import { Header, Screen } from '@/components/Screen';
import { HandKit } from '@/components/stage/HandKit';
import { T } from '@/components/T';
import { useProject } from '@/engine/store';
import { useOwner } from '@/live/account';

/** One take, out to the switch and back. The owner's, until new places open for everybody. */
export default function ByHandScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const owner = useOwner();
  if (!project || !owner) {
    return (
      <Screen header={<Header title={project ? 'Not open yet' : 'Video not found'} fallback={project ? `/project/${project.id}` : '/'} />}>
        <T v="body" c="smoke">
          {project ? 'New places open soon. Your takes are safe on the Shoot page.' : 'It may be on another device.'}
        </T>
      </Screen>
    );
  }
  return <HandKit project={project} />;
}

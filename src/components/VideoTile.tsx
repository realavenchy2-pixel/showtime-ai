import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { lastAt } from '@/engine/history';
import { trackerView } from '@/engine/stages';
import { onlyHere } from '@/engine/versions';
import type { Project } from '@/engine/types';
import { coverFor } from '@/lib/preview';
import { statusLine } from '@/lib/status';
import { color, radius, space } from '@/theme/tokens';

import { Frame } from './Frame';
import { Trash } from './icons';
import { Press } from './Press';
import { ProgressTicks } from './ProgressTicks';
import { T } from './T';

/** One video, to tap back into. A finished one opens on the finished video. `dated`: when, and how many versions there are. */
export function VideoTile({ project, dated, onDelete }: { project: Project; dated?: boolean; onDelete?: () => void }) {
  const view = trackerView(project);
  const cover = coverFor(project);
  const n = project.versions?.length ?? 0;
  const done = project.exportState.done && !project.isSample && !project.anime;
  const when = new Date(lastAt(project)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <View style={styles.tile}>
      <Press onPress={() => router.push(`/project/${project.id}${done ? '/export' : ''}` as never)} style={styles.open} scaleTo={0.98} accessibilityLabel={`${project.title}. ${statusLine(project)}`}>
        <Frame kind={cover.kind} thumb={cover.thumb} format="9:16" relit={cover.relit}>
          {project.isSample ? (
            <View style={styles.sample}>
              <T v="micro" c="chalk">
                Sample
              </T>
            </View>
          ) : null}
        </Frame>
        <View style={styles.text}>
          <T v="label" numberOfLines={1}>
            {project.anime?.title ?? project.title}
          </T>
          {dated ? null : <ProgressTicks view={view} height={3} />}
          <T v="caption" c={view.currentStatus === 'working' ? 'accent' : 'smoke'} numberOfLines={2}>
            {statusLine(project)}
          </T>
          {dated && onlyHere(project) ? (
            <T v="caption" c="chalk">
              Not on your phone yet
            </T>
          ) : null}
          {dated ? (
            <T v="caption" c="ash" numberOfLines={1}>
              {[when, n > 1 ? `${n} versions` : ''].filter(Boolean).join(', ')}
            </T>
          ) : null}
        </View>
      </Press>
      {onDelete ? (
        <Press onPress={onDelete} hitSlop={6} style={styles.trash} accessibilityLabel={`Delete ${project.title}`}>
          <Trash size={18} color={color.chalk} />
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, maxWidth: '50%' },
  open: { gap: space.s },
  text: { gap: space.s, paddingRight: space.xs },
  sample: { position: 'absolute', top: space.s, left: space.s, paddingHorizontal: space.s, paddingVertical: 3, borderRadius: radius.s, backgroundColor: color.scrim },
  trash: { position: 'absolute', top: space.s, right: space.s, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
});

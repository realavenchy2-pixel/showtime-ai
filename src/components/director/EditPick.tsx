import { StyleSheet, View } from 'react-native';

import { Chips } from '@/components/Chips';
import { T } from '@/components/T';
import { Toggle } from '@/components/Toggle';
import { canEditLike, HITS, setEditWish } from '@/engine/editWish';
import { useApp } from '@/engine/store';
import type { FxIntensity, Project } from '@/engine/types';
import { space } from '@/theme/tokens';

/** How they want it edited, before it's shot. One tap, or none: they see a first cut either way. */
export function EditPick({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const like = canEditLike(project);
  return (
    <View style={styles.wrap}>
      <T v="heading">How should it be edited?</T>
      <Chips<FxIntensity | ''>
        label="How hard the edit hits"
        value={project.edit?.hits ?? ''}
        onChange={(hits) => hits && apply(project.id, (p) => setEditWish(p, { hits }))}
        options={HITS.map((x) => ({ value: x.id, label: x.say, detail: x.detail }))}
      />
      {like ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <T v="callout">Edit it like the video I showed</T>
            <T v="caption" c="smoke">
              {project.shown?.edit?.copied ? `${project.shown.edit.copied.feel}.` : 'Its pace and how it hits, as close as my effects get.'}
            </T>
          </View>
          <Toggle value={!!project.edit?.like} onChange={(on) => apply(project.id, (p) => setEditWish(p, { like: on }))} label="Edit it like the video I showed" />
        </View>
      ) : null}
      <T v="caption" c="smoke">
        Skip it and I go by the song. You see a first cut, and you can change it then.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
});

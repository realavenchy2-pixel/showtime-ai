import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Download } from '@/components/icons';
import { formatTime } from '@/engine/director';
import { rawTitle } from '@/engine/edits';
import type { Project, Take } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { Frame } from '../Frame';
import { Press } from '../Press';
import { T } from '../T';
import { SaveRaw } from './SaveRaw';
import { stageStyles } from './StageChrome';

/** Every take the way the camera saw it, each one a tap from the camera roll. */
export function RawTakes({ project }: { project: Project }) {
  const [raw, setRaw] = useState<Take>();
  return (
    <>
      {project.takes
        .filter((t) => t.mediaId)
        .map((t) => (
          <Press key={t.id} onPress={() => setRaw(t)} scaleTo={0.99} style={styles.take} accessibilityLabel={`Save ${rawTitle(project, t)}`}>
            <View style={styles.thumb}>
              <Frame kind="room" thumb={t.thumb} relit={false} rounded={false} fill />
            </View>
            <View style={stageStyles.flex}>
              <T v="callout">{rawTitle(project, t).replace(/, raw$/, '')}</T>
              <T v="caption" c="smoke">
                {`${formatTime(t.end - t.start)}, raw`}
              </T>
            </View>
            <Download size={20} color={color.chalk} />
          </Press>
        ))}
      {raw ? <SaveRaw project={project} take={raw} onClose={() => setRaw(undefined)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  take: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56 },
  thumb: { width: 40, height: 52, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
});

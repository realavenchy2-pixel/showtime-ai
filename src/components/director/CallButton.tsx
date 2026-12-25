import { StyleSheet } from 'react-native';

import { Video } from '@/components/icons';
import { Press } from '@/components/Press';
import type { Project } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';
import { useTalk } from './useTalk';

/**
 * The director's face in the header of every screen about a video: one tap and they're on the line.
 * Gone while they already are (their face floats over the screen then), and on samples, which only
 * show how it works.
 */
export function CallButton({ project }: { project: Project }) {
  const { can, onCall, talk } = useTalk();
  if (!can || onCall || project.isSample || project.pipeline !== 'live') return null;
  return (
    <Press onPress={() => talk(project.id)} hitSlop={8} accessibilityLabel="Call your director" style={styles.btn}>
      <DirectorAvatar size={26} />
      <Video size={16} color={color.chalk} />
    </Press>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingLeft: 4, paddingRight: space.s, borderRadius: radius.pill, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
});

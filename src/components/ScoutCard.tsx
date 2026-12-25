import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ScanEye } from '@/components/icons';
import { switchOpens } from '@/engine/production';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './director/DirectorAvatar';
import { Press } from './Press';
import { T } from './T';

/**
 * The walkaround in the plan: before it, an invitation to show the director your spots; after it,
 * the spots as the director saw them. Its pitch is in the chat (and said out loud on a call).
 */
export function ScoutCard({ project }: { project: Project }) {
  const spots = project.scout?.spots ?? [];
  const open = () => {
    haptic.select();
    router.push(`/project/${project.id}/scout`);
  };
  if (!spots.length) {
    return (
      <Press onPress={open} scaleTo={0.99} style={styles.card} accessibilityLabel="Show me where you're at">
        <DirectorAvatar size={44} />
        <View style={styles.flex}>
          <T v="label">Show me where you&apos;re at</T>
          <T v="caption" c="smoke">
            {`Walk me through your spots with your camera. I plan the scenes around them: ${switchOpens(project) ? 'which spot, what light, and where to put the phone.' : 'what stays real, what gets switched, and where to film it.'}`}
          </T>
        </View>
      </Press>
    );
  }
  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <ScanEye size={20} color={color.chalk} />
      </View>
      <View style={styles.flex}>
        <T v="label">Your spots</T>
        {spots.map((s) => (
          <T key={s.name} v="caption" c="smoke">
            <T v="caption" c="chalk">
              {s.name}
            </T>
            {s.what ? `: ${s.what}` : ''}
            {s.light ? `. ${s.light}` : ''}
          </T>
        ))}
        <Press onPress={open} hitSlop={6} accessibilityLabel="Walk me through again">
          <T v="callout" c="accentText">
            Walk me through again
          </T>
        </Press>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  flex: { flex: 1, gap: space.xs },
});

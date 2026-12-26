import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Video } from '@/components/icons';
import { T } from '@/components/T';
import { useApp } from '@/engine/store';
import { firstName } from '@/lib/names';
import { dismissCall, startCall, useCall } from '@/live/call';
import { useDirector } from '@/live/cast';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { CALL_NOTE } from './callNote';
import { DirectorLoop } from './DirectorFace';

/** The director is calling. Picking up is the tap that lets their voice play. */
export function Ringing() {
  const insets = useSafeAreaInsets();
  const director = useDirector();
  const projectId = useCall((s) => s.projectId);
  const project = useApp((a) => (projectId ? a.projects[projectId] : undefined));
  const name = director ? firstName(director.name) : 'Your director';
  return (
    <View style={styles.page} accessibilityViewIsModal>
      <DirectorLoop member={director} style={StyleSheet.absoluteFill} />
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.9)']} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
      <View style={[styles.tag, { top: insets.top + space.l }]}>
        <T v="micro">AI director</T>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.xl }]}>
        <T v="display" style={styles.center} accessibilityRole="header">
          {`${name}'s calling`}
        </T>
        <T v="body" c="smoke" style={styles.center}>
          {project ? `About ${project.song?.title ?? project.title}` : 'About your next video'}
        </T>
        <Button label="Pick up" icon={Video} onPress={() => void startCall({ projectId, castId: director?.id })} />
        <Button label="Not now" variant="quiet" onPress={() => dismissCall()} />
        <T v="caption" c="smoke" style={styles.center}>
          {CALL_NOTE}
        </T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: '#000', zIndex: 60 },
  tag: { position: 'absolute', alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto', paddingHorizontal: space.l, gap: space.m },
  center: { textAlign: 'center' },
});

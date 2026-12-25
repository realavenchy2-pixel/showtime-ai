import { useEffect } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Video } from '@/components/icons';
import { T } from '@/components/T';
import { loadCast, useCast, useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorLineup } from './DirectorLineup';
import { useTalk } from './useTalk';

/**
 * Change who you're working with. The pick stays on this device. Names, faces and voices only: the
 * artist never sees who makes them.
 */
export function DirectorPicker({ visible, onClose, projectId }: { visible: boolean; onClose: () => void; projectId?: string }) {
  const state = useCast((s) => s.state);
  const director = useDirector();
  const { can, talk } = useTalk();
  useEffect(() => {
    if (visible) void loadCast();
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.card} accessibilityViewIsModal>
          <T v="title">Pick your director</T>
          {director ? (
            <DirectorLineup short />
          ) : state === 'loading' ? (
            <ActivityIndicator color={color.chalk} style={styles.loading} />
          ) : (
            <T v="body" c="smoke">
              {state === 'failed' ? "The directors couldn't load. Check your connection and try again." : 'No directors are set up on this studio yet.'}
            </T>
          )}
          <View style={styles.actions}>
            {can && director ? (
              <Button
                label={`Talk to ${director.name.split(' ')[0]}`}
                icon={Video}
                onPress={() => {
                  // Inside the tap, so the browser lets their voice play.
                  talk(projectId, director.id);
                  onClose();
                }}
              />
            ) : null}
            <Button label="Done" variant="quiet" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: color.scrim, alignItems: 'center', justifyContent: 'center', padding: space.l },
  card: { width: '100%', maxWidth: 440, backgroundColor: color.curtain, borderRadius: radius.l, borderWidth: 1, borderColor: color.hairlineStrong, padding: space.l, gap: space.m },
  loading: { paddingVertical: space.xxl },
  actions: { gap: space.xs },
});

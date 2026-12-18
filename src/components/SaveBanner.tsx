import { StyleSheet, View } from 'react-native';

import { backupBlob, useSaveStatus } from '@/engine/store';
import { saveToDevice } from '@/media/library';
import { color, gutter, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { T } from './T';
import { showToast } from './Toast';

/** Shown only when this device couldn't save: the artist hears it and can keep a backup. */
export function SaveBanner() {
  const status = useSaveStatus((s) => s.status);
  if (status !== 'failed') return null;
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <T v="callout">Couldn&apos;t save to this device.</T>
      <T v="caption" c="smoke">
        Download a backup so you don&apos;t lose your plan and edit. Your takes stay here while this tab is open.
      </T>
      <Button
        label="Download backup"
        variant="secondary"
        onPress={() => {
          void saveToDevice(backupBlob(), `showtime-backup-${new Date().toISOString().slice(0, 10)}.json`)
            .then(() => showToast('Backup saved'))
            .catch(() => showToast('That didn’t download. Try again.'));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { marginHorizontal: gutter, marginBottom: space.s, gap: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
});

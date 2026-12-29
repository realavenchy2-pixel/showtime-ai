import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { backupBlob, useSaveStatus } from '@/engine/store';
import { mediaBlob, saveToDevice, storeAgain } from '@/media/library';
import { originalName, settleUnsaved, unsavedLine, useUnsaved } from '@/media/unsaved';
import { color, gutter, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { T } from './T';
import { showToast } from './Toast';

/** Hands over every file that's only in this tab. Returns whether they all made it. */
export async function saveOriginals(): Promise<boolean> {
  for (const item of useUnsaved.getState().items) {
    const blob = await mediaBlob(item.id);
    if (!blob) continue;
    const how = await saveToDevice(blob, originalName(item, blob.type)).catch(() => 'cancelled' as const);
    if (how === 'cancelled') return false;
    settleUnsaved(item.id);
  }
  return true;
}

/**
 * Shown only when something isn't safe on this device: footage the browser couldn't store, or the plans
 * and edits themselves. The artist hears it and can keep the files.
 */
export function SaveBanner({ inset }: { inset?: boolean }) {
  const failed = useSaveStatus((s) => s.status === 'failed');
  const items = useUnsaved((s) => s.items);
  const [busy, setBusy] = useState(false);
  if (!failed && !items.length) return null;
  // A private tab isn't short of room, so there's nothing to free up and no second go at it.
  const tab = items.every((x) => x.tab);

  const originals = async () => {
    setBusy(true);
    if (await saveOriginals()) showToast('Saved. If this page closes, add it back from your camera roll.');
    setBusy(false);
  };
  const again = async () => {
    setBusy(true);
    const left = await storeAgain();
    showToast(left ? "Still no room for it. Free up some space, or save the original." : 'Stored. It stays here now.');
    setBusy(false);
  };
  return (
    <View style={[styles.banner, inset && styles.inset]} accessibilityRole="alert">
      {items.length ? (
        <>
          <T v="callout">{unsavedLine(items)}</T>
          <T v="caption" c="smoke">
            {tab ? "This looks like a private tab, so it's gone when you close it. Save the original to keep it." : "Your browser couldn't store it. Save the original before you close this page, or free up some space and store it again."}
          </T>
          <View style={styles.row}>
            <Button label={items.length === 1 ? 'Save original' : 'Save originals'} variant="secondary" busy={busy} onPress={() => void originals()} style={styles.half} />
            {tab ? null : <Button label="Store it again" variant="quiet" disabled={busy} onPress={() => void again()} style={styles.half} />}
          </View>
        </>
      ) : null}
      {failed ? (
        <>
          <T v="callout">Couldn&apos;t save your plan and edit to this device</T>
          <T v="caption" c="smoke">
            Download a backup so you don&apos;t lose them. Everything stays here while this tab is open.
          </T>
          <Button
            label="Download backup"
            variant="secondary"
            onPress={() => {
              void saveToDevice(backupBlob(), `showtime-backup-${new Date().toISOString().slice(0, 10)}.json`)
                .then((how) => how !== 'cancelled' && showToast('Backup saved'))
                .catch(() => showToast("That didn't download. Try again."));
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { marginHorizontal: gutter, marginBottom: space.s, gap: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  // Inside something that has its own margins.
  inset: { marginHorizontal: 0, marginBottom: 0 },
  row: { flexDirection: 'row', gap: space.s },
  half: { flex: 1, paddingHorizontal: space.s },
});

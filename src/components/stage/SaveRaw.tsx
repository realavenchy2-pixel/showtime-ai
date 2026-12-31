import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { Share2 } from '@/components/icons';
import { cleanTitle, editFileName, rawTitle } from '@/engine/edits';
import type { Project, Take } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { takeOnBeat } from '@/lib/byHand';
import { useOwner } from '@/live/account';
import { canSplit, useServer } from '@/live/session';
import { saveToDevice } from '@/media/library';
import { makeRawTake } from '@/media/rawTake';
import type { RawSound, RawTake } from '@/media/types';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { showToast } from '../Toast';

/**
 * Saves a take the way the camera saw it, with the song under it, just the beat, or what the phone heard. It starts getting
 * the file ready as it opens, so by the time they've read it there's nothing to wait for. Saving is a tap of
 * its own, because a phone only opens its share sheet from one.
 */
export function SaveRaw({ project, take, onClose }: { project: Project; take: Take; onClose: () => void }) {
  const [sound, setSound] = useState<RawSound>('song');
  // The owner switches takes by hand until it runs from here, and those go out with nobody's voice on them.
  const splits = useServer(canSplit);
  const beat = useOwner() && splits && !!project.song?.audioId;
  const [title, setTitle] = useState(() => rawTitle(project, take));
  const [made, setMade] = useState<Partial<Record<RawSound, RawTake>>>({});
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState<string>();
  // The project moves on while this is open; the take being saved doesn't.
  const from = useRef(project);
  const ready = made[sound];

  useEffect(() => {
    if (ready) return;
    const stop = new AbortController();
    const opts = { signal: stop.signal, onProgress: (f: number) => !stop.signal.aborted && setProgress(f) };
    void (sound === 'beat' ? takeOnBeat(from.current.id, take, opts) : makeRawTake(from.current, take, sound, opts))
      .then((file) => !stop.signal.aborted && setMade((m) => ({ ...m, [sound]: file })))
      .catch((err) => !stop.signal.aborted && setFailed((err as Error)?.message || "That one didn't come out."));
    return () => stop.abort();
  }, [sound, take, ready]);

  const save = async () => {
    if (!ready) return;
    const how = await saveToDevice(ready.blob, editFileName(project, sound === 'beat' ? `${title}, just the beat` : title, ready.extension));
    if (how === 'cancelled') return;
    haptic.success();
    showToast(how === 'shared' ? 'Sent' : 'Saved to your downloads');
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.card} accessibilityViewIsModal>
          <T v="title">Save this take</T>
          <T v="body" c="smoke">
            The picture&apos;s straight from the camera. What do you want to hear on it?
          </T>
          <Chips<RawSound>
            label="Sound"
            value={sound}
            onChange={(next) => {
              setFailed(undefined);
              setProgress(0);
              setSound(next);
            }}
            options={[
              { value: 'song', label: 'Full song', detail: 'Your vocals and the beat' },
              ...(beat ? [{ value: 'beat' as const, label: 'Just the beat', detail: 'No vocals, for the switch' }] : []),
              { value: 'room', label: 'Phone mic', detail: 'What your phone heard' },
            ]}
          />
          <TitleField value={title} onChange={(t) => setTitle((was) => cleanTitle(t) || was)} label="Title of this take" />
          {failed ? (
            <T v="caption" c="accentText">
              {failed}
            </T>
          ) : null}
          <View style={styles.actions}>
            <Button label={ready ? 'Save or post it' : failed ? "Couldn't make it" : sound === 'beat' && progress < 0.02 ? 'Taking your vocals out' : `Getting it ready${progress > 0.02 ? `, ${Math.round(progress * 100)}%` : ''}`} icon={ready ? Share2 : undefined} disabled={!ready} onPress={() => void save()} />
            <Button label="Close" variant="quiet" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: space.xl },
  card: { width: '100%', maxWidth: 420, backgroundColor: color.curtain, borderRadius: radius.l, borderWidth: 1, borderColor: color.hairlineStrong, padding: space.xl, gap: space.m },
  actions: { marginTop: space.s, gap: space.s },
});

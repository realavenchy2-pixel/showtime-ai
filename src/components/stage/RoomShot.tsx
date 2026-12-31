import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Download, RefreshCcw, WandSparkles } from '@/components/icons';
import { roomShot } from '@/engine/byHand';
import { handsOf } from '@/engine/bandShots';
import { editFileName } from '@/engine/edits';
import type { Project } from '@/engine/types';
import { makeRoom } from '@/lib/byHand';
import { haptic } from '@/lib/haptics';
import { mediaBlob, saveToDevice } from '@/media/library';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { MediaImage } from '../MediaImage';
import { T } from '../T';
import { showToast } from '../Toast';

/**
 * The owner's: the room with the band in it and nobody at the mic, as one picture. Everything that's made after comes
 * from it, so it's worth getting right first: the close-ups of the band, and the finished frame of every take.
 */
export function RoomShot({ project }: { project: Project }) {
  const [making, setMaking] = useState(false);
  const shot = roomShot(project);
  const wide = project.formats[0] === '16:9';
  const old = !!shot && project.broll.ideas.some((i) => i.status !== 'idea' && handsOf(i) && !!i.roomId && i.roomId !== shot.mediaId);
  const make = async () => {
    haptic.select();
    setMaking(true);
    try {
      await makeRoom(project.id);
      haptic.success();
    } catch (err) {
      showToast((err as Error)?.message || "That one didn't come out. Try it again.");
    }
    setMaking(false);
  };
  const save = async () => {
    const blob = shot && (await mediaBlob(shot.mediaId));
    if (!blob) return showToast("That picture isn't on this device anymore. Make another one.");
    const how = await saveToDevice(blob, editFileName(project, 'the room', /png/.test(blob.type) ? 'png' : 'jpg'));
    if (how !== 'cancelled') showToast(how === 'shared' ? 'Sent' : 'Saved to your downloads');
  };
  return (
    <View style={styles.row}>
      <View style={[styles.picture, wide ? styles.wide : styles.tall]}>{shot ? <MediaImage mediaId={shot.mediaId} style={StyleSheet.absoluteFill} label="The room with the band in it" /> : null}</View>
      <View style={styles.side}>
        <T v="caption" c="smoke">
          {making
            ? 'Making it now. About a minute.'
            : shot
              ? `Every finished frame and every close-up of the band gets made from this one, so nobody changes between shots.${old ? ' The close-ups you have came from the last picture. Make them again under B-roll so they match.' : ''}`
              : "The room and your band, before you step in. Everything else gets made from this one picture. About 12 cents of your studio's balance."}
        </T>
        <Button label={making ? 'Making it' : shot ? 'Make another one' : 'Make the room'} icon={making ? undefined : shot ? RefreshCcw : WandSparkles} busy={making} variant={shot ? 'quiet' : 'secondary'} onPress={() => void make()} />
        {shot ? <Button label="Save it" icon={Download} variant="secondary" disabled={making} onPress={() => void save()} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.l },
  picture: { borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  tall: { width: 118, aspectRatio: 9 / 16 },
  wide: { width: 150, aspectRatio: 16 / 9 },
  side: { flex: 1, minWidth: 0, gap: space.s, justifyContent: 'center' },
});

import { StyleSheet, View } from 'react-native';

import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { removeMedia } from '@/media/library';
import { pickImage, takeSelfie } from '@/media/pick';
import { pictureData } from '@/media/pictures';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Camera, Check, ImagePlus } from '../icons';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { T } from '../T';
import { showToast } from '../Toast';

/** A photo that's the character in another one of theirs stays. */
const usedElsewhere = (id: string) => Object.values(useApp.getState().projects).filter((p) => p.anime?.hero.photoId === id).length > 1;

/** Lets go of a photo nothing else is made from. */
export function dropPhoto(id: string | undefined): void {
  if (id && !usedElsewhere(id)) void removeMedia(id);
}

/** Their face, for a character that looks like them: a selfie right here or one they have, and their word that it's them. */
export function HeroPhoto({ photoId, mine, onPhoto, onMine, game, big }: { big?: boolean; photoId?: string; mine?: boolean; onPhoto: (id: string) => void; onMine: (mine: boolean) => void; game: boolean }) {
  const add = async (from: typeof pickImage) => {
    const picked = await from();
    if (!picked) return;
    // One this browser can't open would only fail later, with less to say about it.
    if (!(await pictureData((await fetch(picked.uri).then((r) => r.blob())) as Blob, 64).catch(() => undefined))) {
      void removeMedia(picked.mediaId);
      showToast("That photo couldn't be opened. Try a JPG or a screenshot of it.");
      return;
    }
    onPhoto(picked.mediaId);
  };
  return (
    <View style={styles.wrap}>
      {photoId ? (
        <View style={big ? styles.wrap : styles.row}>
          <View style={big ? styles.bigPhoto : styles.photo}>
            <MediaImage mediaId={photoId} style={StyleSheet.absoluteFill} label="Your photo" />
          </View>
          <Press
            onPress={() => {
              haptic.select();
              onMine(!mine);
            }}
            style={[styles.promise, big && styles.promiseBig]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: !!mine }}
            accessibilityLabel="This is me, and I'm 18 or older">
            <View style={[styles.box, mine && styles.boxOn]}>{mine ? <Check size={14} color={color.stage} strokeWidth={3} /> : null}</View>
            <T v="callout" style={styles.flex}>
              This is me, and I&apos;m 18 or older
            </T>
          </Press>
        </View>
      ) : null}
      <View style={styles.row}>
        <Button label={photoId ? 'Retake it' : 'Take a selfie'} icon={Camera} variant={photoId ? 'secondary' : 'primary'} style={styles.half} onPress={() => void add(takeSelfie)} />
        <Button label="Use a photo" icon={ImagePlus} variant="secondary" style={styles.half} onPress={() => void add(pickImage)} />
      </View>
      <T v="caption" c="smoke">
        Look at the camera, light on your face, hat and shades off unless you want them in it. {game ? "It's only used to make your character." : "It's only used to draw you."}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', gap: space.m, alignItems: 'center' },
  half: { flex: 1, minWidth: 0 },
  photo: { width: 112, height: 112, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  bigPhoto: { width: '100%', maxWidth: 300, alignSelf: 'center', aspectRatio: 1, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
  promiseBig: { flex: 0, alignSelf: 'center' },
  promise: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 48 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: color.smoke, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.chalk, borderColor: color.chalk },
});

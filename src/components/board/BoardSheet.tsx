import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setBrollShot, toggleBrollKeep } from '@/engine/actions';
import { useApp } from '@/engine/store';
import { type BoardFrame, setSpotPhoto } from '@/engine/storyboard';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { sendToDirector } from '@/live/session';
import { pickImage, takePicture } from '@/media/pick';
import { color, maxWidth, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { ArrowUp, Camera, X } from '../icons';
import { Press } from '../Press';
import { T } from '../T';
import { BoardPicture } from './BoardPicture';

/** One shot on the board, up close. It's in the video as it is: this is only for changing it. */
export function BoardSheet({ project, frame, onClose }: { project: Project; frame: BoardFrame; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const apply = useApp((s) => s.apply);
  const [text, setText] = useState('');
  const said = text.trim();
  const cut = frame.kind === 'cutaway';
  const change = () => {
    haptic.select();
    onClose();
    if (cut) apply(project.id, (p) => setBrollShot(p, frame.id, said));
    else sendToDirector(project.id, `Scene ${(frame.scene ?? 0) + 1}: ${said}`);
  };
  const photo = async (from: typeof pickImage) => {
    const picked = await from();
    if (picked) apply(project.id, (p) => setSpotPhoto(p, frame.id, picked.mediaId));
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Press onPress={onClose} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel="Close" />
        <View style={[styles.sheet, { maxHeight: height - insets.top - 24 }]} accessibilityViewIsModal>
          <View style={styles.top}>
            <T v="label" style={styles.flex}>
              {cut ? 'B-roll' : `Scene ${(frame.scene ?? 0) + 1}`}
            </T>
            <Press onPress={onClose} hitSlop={8} style={styles.close} accessibilityLabel="Close">
              <X size={22} color={color.chalk} />
            </Press>
          </View>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <BoardPicture frame={frame} format={project.formats[0] ?? '9:16'} style={{ maxHeight: Math.round(height * 0.36), alignSelf: 'center' }} />
            <View style={styles.words}>
              <T v="heading">{frame.title}</T>
              <T v="caption" c="smoke">
                {[frame.how, frame.shot].filter(Boolean).join('. ')}
              </T>
              {frame.words ? <T v="body">{`"${frame.words}"`}</T> : null}
              {frame.what && frame.what !== frame.title ? <T v="body" c="smoke">{frame.what}</T> : null}
            </View>
            <View style={styles.say}>
              <TextInput value={text} onChangeText={setText} placeholder={cut ? 'What should it show instead?' : 'What would you change? "Do this one on the porch"'} placeholderTextColor={color.ash} style={styles.input} multiline maxLength={400} accessibilityLabel="What to change" />
              <Press onPress={change} disabled={!said} style={[styles.send, !said && styles.off]} accessibilityLabel="Change it">
                <ArrowUp size={20} color={color.chalk} />
              </Press>
            </View>
            {cut ? (
              <Button
                label="Take it out"
                variant="quiet"
                onPress={() => {
                  haptic.select();
                  onClose();
                  apply(project.id, (p) => toggleBrollKeep(p, frame.id));
                }}
              />
            ) : frame.switched ? null : (
              <View style={styles.row}>
                <Button label={frame.photo ? 'New photo' : 'Snap the spot'} icon={Camera} variant="secondary" style={styles.half} onPress={() => void photo(takePicture)} />
                <Button label="Use a photo" variant="secondary" style={styles.half} onPress={() => void photo(pickImage)} />
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.scrim },
  sheet: { width: '100%', maxWidth, alignSelf: 'center', backgroundColor: color.curtain, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l },
  top: { flexDirection: 'row', alignItems: 'center', padding: space.l },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: space.l, gap: space.l },
  words: { gap: space.xs },
  say: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s },
  input: { ...type.body, flex: 1, minWidth: 0, color: color.chalk, minHeight: 56, textAlignVertical: 'top', padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent },
  off: { opacity: 0.4 },
  row: { flexDirection: 'row', gap: space.m },
  half: { flex: 1, minWidth: 0 },
});

import { useState } from 'react';
import { Modal, Platform, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArrowUp, Camera, Film, X, type LucideIcon } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { cantWatch, linkOf } from '@/engine/shown';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { onErrand, startFilming } from '@/live/call';
import { useDirector } from '@/live/cast';
import { showDirector, useWatches } from '@/live/showing';
import { pickClip } from '@/media/pick';
import { color, maxWidth, radius, space, type } from '@/theme/tokens';

/** Something in their hand, rather than a computer on a desk. */
const inHand = () => Platform.OS !== 'web' || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

/**
 * Show your director a video: paste a link, pick a clip, or on a call point the camera at it. A link starts by
 * itself the moment it's pasted. Places the director can't go into say so, with the way around it.
 */
export function ShowVideo({ visible, onClose, projectId, onCall }: { visible: boolean; onClose: () => void; projectId: string; onCall?: boolean }) {
  const insets = useSafeAreaInsets();
  const { links } = useWatches();
  const [text, setText] = useState('');
  const [note, setNote] = useState<string>();
  const director = useDirector();
  const name = director ? firstName(director.name) : 'your director';
  const phone = inHand();

  const close = () => {
    setText('');
    setNote(undefined);
    onClose();
  };
  const show = (pasted: string) => {
    const link = linkOf(pasted);
    if (!link) return setNote("That doesn't look like a link.");
    if (!link.can) return setNote(cantWatch(link));
    haptic.confirm();
    close();
    void showDirector(projectId, { link: pasted });
  };
  const type_ = (next: string) => {
    // Pasted, not typed: there's nothing left to do but watch it.
    const pasted = next.length - text.length > 8;
    setText(next);
    setNote(undefined);
    if (pasted && linkOf(next)) show(next);
  };
  const pick = async () => {
    haptic.select();
    onErrand(true);
    const clip = await pickClip().finally(() => onErrand(false));
    if (!clip) return;
    close();
    if ((await showDirector(projectId, { clip })) === 'signIn') showToast('Sign in and your director can watch it.');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={styles.scrim}>
        <Press onPress={close} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.xl }]} accessibilityViewIsModal>
          <View style={styles.top}>
            <T v="title" style={styles.flex}>
              {`Show ${name} a video`}
            </T>
            <Press onPress={close} hitSlop={8} style={styles.close} accessibilityLabel="Close">
              <X size={22} color={color.chalk} />
            </Press>
          </View>
          <T v="body" c="smoke">
            One you love, or one you want yours to look like. They watch it and break it down: how many takes, how long, and how to shoot each one.
          </T>
          {links ? (
            <View style={styles.linkRow}>
              <TextInput
                value={text}
                onChangeText={type_}
                onSubmitEditing={() => text.trim() && show(text)}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                placeholder="Paste a YouTube link"
                placeholderTextColor={color.ash}
                style={styles.input}
                accessibilityLabel="Link to the video"
              />
              <Press onPress={() => show(text)} disabled={!text.trim()} style={[styles.send, !!text.trim() && styles.sendOn]} accessibilityLabel="Show them this link">
                <ArrowUp size={20} color={text.trim() ? color.stage : color.ash} strokeWidth={2.4} />
              </Press>
            </View>
          ) : null}
          {note ? (
            <T v="callout" c="accentText" accessibilityLiveRegion="polite">
              {note}
            </T>
          ) : null}
          <Way icon={Film} title={phone ? 'Pick one off your phone' : 'Pick a video file'} line="Saw it on Instagram or TikTok? Save it or screen record it first." onPress={() => void pick()} />
          {onCall ? (
            <Way
              icon={Camera}
              title={phone ? 'Point your camera at it' : 'Hold it up to your camera'}
              line="Let it play on another screen while they watch."
              onPress={() => {
                haptic.select();
                close();
                void startFilming();
              }}
            />
          ) : null}
          <T v="caption" c="ash">
            They take how it&apos;s shot, never what&apos;s in it. The video itself isn&apos;t kept.
          </T>
        </View>
      </View>
    </Modal>
  );
}

function Way({ icon: Icon, title, line, onPress }: { icon: LucideIcon; title: string; line: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} scaleTo={0.99} style={styles.way} accessibilityLabel={`${title}. ${line}`}>
      <View style={styles.icon}>
        <Icon size={20} color={color.chalk} />
      </View>
      <View style={styles.flex}>
        <T v="callout">{title}</T>
        <T v="caption" c="smoke">
          {line}
        </T>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  scrim: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { width: '100%', maxWidth, gap: space.m, paddingHorizontal: space.xl, paddingTop: space.l, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderBottomWidth: 0, borderColor: color.hairlineStrong },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  close: { width: 44, height: 44, marginRight: -space.m, alignItems: 'center', justifyContent: 'center' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  input: { ...type.body, flex: 1, minWidth: 0, minHeight: 48, color: color.chalk, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  sendOn: { backgroundColor: color.chalk },
  way: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
});

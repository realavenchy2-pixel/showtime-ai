import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { videoRange } from '@/engine/actions';
import { actionOf, animeTalk, holdShot, swapShot } from '@/engine/anime';
import { formatTime } from '@/engine/director';
import { playsOf } from '@/engine/game';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { redoAnimeHero, redoAnimeShot, rewriteAnimeShot } from '@/lib/animeRun';
import { haptic } from '@/lib/haptics';
import { color, maxWidth, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { ArrowUp, Brush, RefreshCcw, Undo, X } from '../icons';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { T } from '../T';
import { dropPhoto, HeroPhoto } from './HeroPhoto';
import { PlayLine } from './PlayLine';
import { ShotMedia } from './ShotMedia';
import { ShotWords } from './ShotWords';

/** One shot up close, and everything they can do to it. `shotId` can be the hero. */
export function ShotSheet({ project, shotId, onClose }: { project: Project; shotId: string | 'hero'; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const apply = useApp((s) => s.apply);
  const [text, setText] = useState('');
  const a = project.anime!;
  const [face, setFace] = useState<{ id: string; mine?: boolean }>();
  const hero = shotId === 'hero';
  const talk = animeTalk(a.style);
  const i = a.shots.findIndex((s) => s.id === shotId);
  const shot = a.shots[i];
  if (!hero && !shot) return null;
  const play = shot && a.style === 'game' ? playsOf(project)[i] : undefined;
  const at = shot ? shot.start - videoRange(project).start : 0;
  const tall = project.formats[0] !== '16:9';
  const busy = hero ? !!a.hero.making || a.shots.some((s) => s.making) : !!shot.making;
  const said = text.trim();
  // Each one closes the sheet: the work shows on the page.
  const then = (run: () => unknown) => () => {
    haptic.select();
    onClose();
    void run();
  };
  const change = then(() => (hero ? redoAnimeHero(project.id, said) : rewriteAnimeShot(project.id, shot.id, said)));

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Press onPress={onClose} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel="Close" />
        <View style={[styles.sheet, { maxHeight: height - insets.top - 24 }]} accessibilityViewIsModal>
          <View style={styles.top}>
            <View style={styles.flex}>
              <T v="label">{hero ? 'The hero' : `Shot ${i + 1}`}</T>
              {shot ? (
                <T v="caption" c="ash" style={styles.tabular}>{`${formatTime(at)} to ${formatTime(at + shot.end - shot.start)}`}</T>
              ) : null}
            </View>
            <Press onPress={onClose} hitSlop={8} style={styles.close} accessibilityLabel="Close">
              <X size={22} color={color.chalk} />
            </Press>
          </View>
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.l }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={[styles.picture, hero || !tall ? styles.wide : { height: Math.round(height * 0.44), aspectRatio: 9 / 16 }]}>
              {hero ? a.hero.art ? <MediaImage mediaId={a.hero.art.mediaId} style={StyleSheet.absoluteFill} label="The hero" /> : null : <ShotMedia shot={shot} label={shot.beat} play />}
            </View>
            {hero ? (
              <T v="body" c="smoke">
                {a.hero.check ? 'Say what to change: the outfit, the hair, the chain. I make them again and show you first.' : 'Every shot is made from this one, so a new one means every shot gets made again. You see the new one first.'}
              </T>
            ) : (
              <View style={styles.words}>
                {play ? <PlayLine play={play} /> : null}
                <ShotWords line={shot.line} beat={shot.beat} wild={!!actionOf(a)} />
                {play?.task ? (
                  <T v="callout" c="accentText">
                    {play.task}
                  </T>
                ) : null}
              </View>
            )}
            {(hero ? a.hero.error : shot.error) ? (
              <T v="caption" c="accentText">
                {hero ? a.hero.error : shot.error}
              </T>
            ) : null}

            <View style={styles.sayRow}>
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={said && !busy ? change : undefined}
                editable={!busy}
                placeholder={hero ? 'What should be different?' : 'What happens instead?'}
                placeholderTextColor={color.ash}
                style={styles.input}
                maxLength={hero ? 240 : 400}
                returnKeyType="send"
                accessibilityLabel={hero ? 'What should be different about the hero' : 'What happens in this shot instead'}
              />
              <Press onPress={change} disabled={!said || busy} style={[styles.send, (!said || busy) && styles.off]} accessibilityLabel="Change it">
                <ArrowUp size={20} color={color.stage} />
              </Press>
            </View>

            {hero && a.hero.who !== 'me' ? (
              <View style={styles.me}>
                <T v="heading">Make it you</T>
                <HeroPhoto
                  photoId={face?.id}
                  mine={face?.mine}
                  game={a.style === 'game'}
                  onMine={(mine) => setFace((f) => f && { ...f, mine })}
                  onPhoto={(id) => {
                    dropPhoto(face?.id);
                    setFace({ id });
                  }}
                />
                {face ? <Button label="Make it me" disabled={busy || !face.mine} onPress={then(() => redoAnimeHero(project.id, said || undefined, face.id))} /> : null}
                {face ? (
                  <T v="caption" c="ash">
                    Same story, same shots, with you in them. Say what you&apos;re wearing in the box above. The one you saved stays.
                  </T>
                ) : null}
              </View>
            ) : null}
            {hero ? (
              <Button label="Make a different one" icon={Brush} variant="secondary" disabled={busy} onPress={then(() => redoAnimeHero(project.id))} />
            ) : (
              <>
                <Button label={`${talk.make} again`} icon={Brush} variant="secondary" disabled={busy} onPress={then(() => redoAnimeShot(project.id, shot.id, 'art'))} />
                {shot.clip || shot.held || (shot.art && shot.error) ? (
                  <Button label={shot.clip ? `Same ${talk.picture}, move it another way` : 'Make it move'} icon={RefreshCcw} variant="secondary" disabled={busy} onPress={then(() => redoAnimeShot(project.id, shot.id, 'clip'))} />
                ) : null}
                {shot.art && !shot.clip && !shot.held && shot.error ? <Button label="Leave it still" variant="quiet" disabled={busy} onPress={then(() => apply(project.id, (p) => holdShot(p, shot.id)))} /> : null}
                {shot.before ? <Button label="Go back to the one before" icon={Undo} variant="quiet" disabled={busy} onPress={then(() => apply(project.id, (p) => swapShot(p, shot.id)))} /> : null}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  tabular: { fontVariant: ['tabular-nums'] },
  scrim: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
  sheet: { width: '100%', maxWidth, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderBottomWidth: 0, borderColor: color.hairlineStrong },
  top: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.xl, paddingRight: space.s, paddingTop: space.m },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: space.xl, paddingTop: space.s, gap: space.m },
  picture: { alignSelf: 'center', borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  wide: { width: '100%', aspectRatio: 16 / 9 },
  words: { gap: 2 },
  me: { gap: space.m },
  sayRow: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  input: { ...type.body, flex: 1, minWidth: 0, color: color.chalk, minHeight: 46, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.chalk },
  off: { opacity: 0.4 },
});

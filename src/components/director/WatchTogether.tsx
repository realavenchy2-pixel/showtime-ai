import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { X } from '@/components/icons';
import { Press } from '@/components/Press';
import { StageGlyph } from '@/components/StageGlyph';
import { T } from '@/components/T';
import type { ShownVideo } from '@/engine/types';
import { firstName } from '@/lib/names';
import { setTogether } from '@/live/call';
import { clipOf, useClip } from '@/live/showing';
import { color, radius, space } from '@/theme/tokens';

import { Captions } from './Captions';
import { DirectorFace } from './DirectorFace';
import { ShownPlayer } from './ShownPlayer';
import { watchLayout } from './watchLayout';

/** Under the director's name, at the top of the call. */
const TOP = 60;

/**
 * Watching it together: the video on top and the director right under it, watching too, with what they're
 * saying next to their face. It's what you'd do with a friend on the couch, and the plan fills in below while
 * the two of you talk. Nothing goes over the video itself: the player it comes in doesn't allow it, and
 * nobody wants to look around a face. `floor` is how much of the bottom the plan and the buttons take.
 */
export function WatchTogether({ shown, name, floor }: { shown: ShownVideo; name: string; floor: number }) {
  const insets = useSafeAreaInsets();
  const desk = useWindowDimensions().width >= 900;
  const clip = clipOf(shown.id, useClip());
  const [box, setBox] = useState<{ width: number; height: number }>();
  const who = firstName(name);
  // A clip says which way up it is the moment it's open. Until then there's nothing to lay out around.
  const shaped = shown.wide !== undefined || shown.from !== 'clip' || !shown.watching;
  const at = box && shaped && watchLayout(box, { desk, tall: shown.wide === false, edge: space.l, gap: space.m });
  return (
    <View style={[StyleSheet.absoluteFill, styles.page]}>
      <View style={[styles.room, { top: insets.top + TOP, bottom: floor + space.m }]} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        {at ? (
          <View style={[at.beside ? styles.beside : styles.under, desk && styles.middle]}>
            <ShownPlayer shown={shown} clip={clip} style={[at.video, at.beside && styles.round]} />
            <View style={at.beside ? [styles.column, { width: at.face.width }] : styles.row}>
              <DirectorFace style={[styles.face, at.face]} />
              <View style={[styles.words, !at.beside && { height: at.face.height }]}>
                <View style={styles.about}>
                  <View style={styles.flex}>
                    {at.tight ? null : (
                      <T v="callout" numberOfLines={2}>
                        {shown.title ?? 'The video you showed'}
                      </T>
                    )}
                    {shown.watching ? (
                      <View style={styles.state}>
                        <StageGlyph status="working" size={12} />
                        <T v="caption" c="smoke">{`${who}'s watching it`}</T>
                      </View>
                    ) : at.tight ? (
                      <Captions name={name} beside />
                    ) : (
                      <T v="caption" c="smoke">
                        Sound off, so you two can talk
                      </T>
                    )}
                  </View>
                  <Press onPress={() => setTogether(false)} hitSlop={10} style={styles.close} accessibilityLabel="Close the video">
                    <X size={16} color={color.chalk} strokeWidth={2.4} />
                  </Press>
                </View>
                {desk || at.tight ? null : <Captions name={name} beside />}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  page: { backgroundColor: color.stage },
  room: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  under: { gap: space.m },
  beside: { flexDirection: 'row', gap: space.m, paddingHorizontal: space.l },
  middle: { justifyContent: 'center' },
  round: { borderRadius: radius.m },
  row: { flexDirection: 'row', gap: space.m, paddingHorizontal: space.l },
  column: { gap: space.m },
  face: { borderRadius: radius.m },
  words: { flex: 1, minWidth: 0, justifyContent: 'space-between', gap: space.s },
  about: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s },
  state: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
});

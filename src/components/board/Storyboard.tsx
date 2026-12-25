import { Image } from 'expo-image';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatTime } from '@/engine/director';
import { locationRef } from '@/engine/production';
import type { Board, BoardFrame } from '@/engine/storyboard';
import type { Format } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { MediaImage } from '../MediaImage';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { BoardSketch } from './BoardSketch';

const RATIO: Record<Format, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 };

/** One frame of the board: the place it ends up when that's painted already, sketched otherwise, with you in it. */
function BoardPicture({ frame, format, style }: { frame: BoardFrame; format: Format; style?: StyleProp<ViewStyle> }) {
  const painted = frame.switched ? locationRef(frame.look) : undefined;
  const has = !!(painted?.mediaId || painted?.uri);
  return (
    <View style={[styles.picture, { aspectRatio: RATIO[format] }, style]} accessible accessibilityRole="image" accessibilityLabel={[frame.kind === 'scene' ? `Scene ${(frame.scene ?? 0) + 1}` : 'Cutaway', frame.title, frame.shot].filter(Boolean).join(', ')}>
      {painted?.mediaId ? <MediaImage mediaId={painted.mediaId} uri={painted.uri} style={StyleSheet.absoluteFill} /> : painted?.uri ? <Image source={{ uri: painted.uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <BoardSketch guide={frame.guide} place={[frame.spot, frame.title, frame.what].filter(Boolean).join(' ')} format={format} bare={has} empty={frame.kind === 'cutaway'} />
      <View style={styles.time}>
        <T v="micro" style={styles.tabular}>
          {formatTime(frame.start)}
        </T>
      </View>
      {frame.kind === 'scene' ? (
        <View style={styles.n}>
          <T v="micro">{`${(frame.scene ?? 0) + 1}`}</T>
        </View>
      ) : null}
    </View>
  );
}

/** The whole shoot on one page: every scene and cutaway in order, or one take and how it goes. */
export function Storyboard({ board, format }: { board: Board; format: Format }) {
  const wide = RATIO[format] > 1;
  const [main] = board.frames;
  return (
    <>
      <View style={styles.head}>
        <T v="title" accessibilityRole="header">
          {board.oneTake && main ? main.title : board.title}
        </T>
        <T v="body" c="smoke">
          {board.oneTake ? `${board.title} · ${board.line}` : board.line}
        </T>
      </View>

      {board.oneTake ? (
        <>
          {main ? <BoardPicture frame={main} format={format} style={wide ? undefined : styles.big} /> : null}
          {main?.why ? <T v="body">{main.why}</T> : main?.what ? <T v="body">{main.what}</T> : null}
          {board.steps.length ? (
            <View style={styles.block}>
              <SectionTitle>How it goes</SectionTitle>
              {board.steps.map((step, i) => (
                <View key={step} style={styles.step}>
                  <View style={styles.stepN}>
                    <T v="micro">{String(i + 1)}</T>
                  </View>
                  <T v="body" style={styles.flex}>
                    {step}
                  </T>
                </View>
              ))}
            </View>
          ) : null}
          {board.frames.length > 1 ? (
            <View style={styles.block}>
              <SectionTitle>Cutaways</SectionTitle>
              <Grid frames={board.frames.slice(1)} format={format} />
            </View>
          ) : null}
        </>
      ) : (
        <Grid frames={board.frames} format={format} />
      )}

      {board.bring.length ? (
        <View style={styles.block}>
          <SectionTitle>Have ready</SectionTitle>
          <T v="body" c="smoke">
            {board.bring.join(' · ')}
          </T>
        </View>
      ) : null}
    </>
  );
}

function Grid({ frames, format }: { frames: BoardFrame[]; format: Format }) {
  const wide = RATIO[format] > 1;
  return (
    <View style={styles.grid}>
      {frames.map((f) => (
        <View key={f.id} style={[styles.card, wide && styles.cardWide]}>
          <BoardPicture frame={f} format={format} />
          <View style={styles.words}>
            <T v="callout" numberOfLines={2}>
              {f.title}
            </T>
            <T v="caption" c="smoke">
              {f.kind === 'cutaway' ? 'Cutaway' : [f.shot, f.spot].filter(Boolean).join(' · ')}
            </T>
            {(f.kind === 'scene' && f.why) || (f.what && f.what !== f.title) ? (
              <T v="caption" c="smoke" numberOfLines={4}>
                {(f.kind === 'scene' && f.why) || f.what}
              </T>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** The board in a strip, for the call: they're walking you through it. */
export function BoardStrip({ board, format, height = 190 }: { board: Board; format: Format; height?: number }) {
  const width = Math.round(height * RATIO[format]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.stripRow} accessibilityLabel={`Storyboard, ${board.line}`}>
      {board.frames.map((f) => (
        <View key={f.id} style={{ width: Math.max(96, width) }}>
          <BoardPicture frame={f} format={format} style={{ height, width }} />
          <T v="caption" numberOfLines={1} style={styles.stripWord}>
            {f.title}
          </T>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { gap: space.xs, paddingTop: space.s },
  block: { gap: space.m },
  picture: { width: '100%', borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  big: { width: 'auto', height: 420, alignSelf: 'center' },
  n: { position: 'absolute', left: space.s, top: space.s, minWidth: 24, height: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  time: { position: 'absolute', right: space.s, top: space.s, height: 24, paddingHorizontal: space.s, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  tabular: { fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xl },
  // Two across for upright videos, one for wide ones: the frames stay big enough to read.
  card: { width: '48%', flexGrow: 1, maxWidth: '49%', gap: space.s },
  cardWide: { width: '100%', maxWidth: '100%' },
  words: { gap: 2 },
  step: { flexDirection: 'row', gap: space.m },
  stepN: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  strip: { flexGrow: 0, marginHorizontal: -space.l },
  stripRow: { gap: space.m, paddingHorizontal: space.l },
  stripWord: { paddingTop: 6 },
});

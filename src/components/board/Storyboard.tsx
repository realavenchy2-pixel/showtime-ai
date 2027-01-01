import { ScrollView, StyleSheet, View } from 'react-native';

import type { Board, BoardFrame } from '@/engine/storyboard';
import type { Format } from '@/engine/types';
import { color, space } from '@/theme/tokens';

import { SectionTitle } from '../Screen';
import { T } from '../T';
import { Press } from '../Press';
import { BoardPicture, RATIO } from './BoardPicture';

/** The whole shoot on one page: every scene and cutaway in order, or one take and how it goes. */
export function Storyboard({ board, format, onOpen }: { board: Board; format: Format; /** Opens one of them to change it. Without it, it's only to look at. */ onOpen?: (frame: BoardFrame) => void }) {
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
          {main ? (
            <Press onPress={() => onOpen?.(main)} disabled={!onOpen} scaleTo={0.99} accessibilityLabel={`${main.title}. Tap to change it`}>
              <BoardPicture frame={main} format={format} style={wide ? undefined : styles.big} />
            </Press>
          ) : null}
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
              <Grid frames={board.frames.slice(1)} format={format} onOpen={onOpen} />
            </View>
          ) : null}
        </>
      ) : (
        <Grid frames={board.frames} format={format} onOpen={onOpen} />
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

function Grid({ frames, format, onOpen }: { frames: BoardFrame[]; format: Format; onOpen?: (frame: BoardFrame) => void }) {
  const wide = RATIO[format] > 1;
  return (
    <View style={styles.grid}>
      {frames.map((f) => (
        <Press key={f.id} onPress={() => onOpen?.(f)} disabled={!onOpen} scaleTo={0.98} style={[styles.card, wide && styles.cardWide]} accessibilityLabel={`${f.title}. ${f.how}. Tap to change it`}>
          <BoardPicture frame={f} format={format} />
          <View style={styles.words}>
            <T v="callout" numberOfLines={2}>
              {f.title}
            </T>
            <T v="caption" c="smoke">
              {[f.how, f.spot].filter(Boolean).join(' · ')}
            </T>
            {f.words ? (
              <T v="caption" numberOfLines={2}>
                {`"${f.words}"`}
              </T>
            ) : null}
            {(f.kind === 'scene' && f.why) || (f.what && f.what !== f.title) ? (
              <T v="caption" c="smoke" numberOfLines={4}>
                {(f.kind === 'scene' && f.why) || f.what}
              </T>
            ) : null}
          </View>
        </Press>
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
  big: { width: 'auto', height: 420, alignSelf: 'center' },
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

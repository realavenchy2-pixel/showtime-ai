import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatTime } from '@/engine/director';
import { locationRef } from '@/engine/production';
import type { BoardFrame } from '@/engine/storyboard';
import type { Format } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { MediaImage } from '../MediaImage';
import { T } from '../T';
import { BoardSketch } from './BoardSketch';

export const RATIO: Record<Format, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 };

/** One frame of the board: the place it ends up when that's painted already, sketched otherwise, with you in it. */
export function BoardPicture({ frame, format, style }: { frame: BoardFrame; format: Format; style?: StyleProp<ViewStyle> }) {
  // Shot where they are, it's a picture of the spot itself.
  const painted = frame.switched ? locationRef(frame.look) : frame.photo ? { mediaId: frame.photo, uri: undefined } : undefined;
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

const styles = StyleSheet.create({
  picture: { width: '100%', borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  time: { position: 'absolute', right: space.s, top: space.s, height: 24, paddingHorizontal: space.s, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  n: { position: 'absolute', left: space.s, top: space.s, minWidth: 24, height: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  tabular: { fontVariant: ['tabular-nums'] },
});

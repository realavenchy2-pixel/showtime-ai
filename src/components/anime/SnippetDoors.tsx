import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import type { AnimeStyleId } from '@/engine/types';
import { ANIME_PICTURE } from '@/lib/animeStyles';
import { color, radius, space } from '@/theme/tokens';

import { Press } from '../Press';
import { T } from '../T';

type Make = 'game' | 'anime';

const DOORS: { make: Make; picture: AnimeStyleId; title: string; line: string }[] = [
  { make: 'game', picture: 'game', title: 'Video game', line: 'You in an open world city: a mission from your lyrics, or nonstop action' },
  { make: 'anime', picture: 'gloss', title: 'Anime', line: 'Original action, drawn to your words' },
];

/** The two videos that take no camera, side by side. Each one is its own picture and its own name, so nobody has to go looking for either. */
export function SnippetDoors({ price, onPick }: { price?: string; onPick: (make: Make) => void }) {
  return (
    <View style={styles.row}>
      {DOORS.map(({ make, picture, title, line }) => (
        <Press key={make} onPress={() => onPick(make)} scaleTo={0.98} style={styles.door} accessibilityRole="button" accessibilityLabel={`${title}. ${line}.${price ? ` ${price}` : ''}`}>
          <Image source={ANIME_PICTURE[picture]} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" />
          <LinearGradient colors={['rgba(7,7,10,0)', 'rgba(7,7,10,0.92)']} style={styles.shade} />
          <View style={styles.text}>
            <View style={styles.top}>
              <T v="label">{title}</T>
              {price ? <T v="callout">{price}</T> : null}
            </View>
            <T v="caption">{line}</T>
          </View>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.m },
  door: { flex: 1, minWidth: 0, aspectRatio: 0.84, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong, justifyContent: 'flex-end' },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '68%' },
  text: { padding: space.m, gap: 2 },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: space.s },
});

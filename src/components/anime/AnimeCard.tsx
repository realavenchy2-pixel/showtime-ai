import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { ANIME_PICTURE } from '@/lib/animeStyles';
import type { AnimeStyleId } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { ChevronRight } from '../icons';
import { Press } from '../Press';
import { T } from '../T';

/** The way into an anime snippet: a picture of one, and what it takes. */
export function AnimeCard({ onPress, title = 'Make it anime', line, price, picture = 'gloss' }: { onPress: () => void; title?: string; line: string; price?: string; picture?: AnimeStyleId }) {
  return (
    <Press onPress={onPress} scaleTo={0.98} style={styles.card} accessibilityLabel={`${title}. ${line}${price ? ` ${price}` : ''}`}>
      <Image source={ANIME_PICTURE[picture]} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '18%', left: '50%' }} />
      <LinearGradient colors={['rgba(7,7,10,0.94)', 'rgba(7,7,10,0.72)', 'rgba(7,7,10,0.05)']} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <View style={styles.text}>
        <T v="label">{title}</T>
        <T v="caption">{line}</T>
        {price ? <T v="callout">{price}</T> : null}
      </View>
      <View style={styles.go}>
        <ChevronRight size={18} color={color.chalk} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { minHeight: 116, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong, flexDirection: 'row', alignItems: 'center' },
  text: { width: '62%', gap: space.xs, padding: space.l },
  go: { position: 'absolute', right: space.m, bottom: space.m, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
});

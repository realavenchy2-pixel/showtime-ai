import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

import { player } from '@/engine/band';
import { moodWords, soundRefs, themeWords, wordRefs } from '@/engine/songread';
import type { SongRead, SongRef } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { ChevronDown, ChevronUp } from './icons';
import { Press } from './Press';
import { T } from './T';

const MOOD_NAME: Record<SongRead['moods'][number]['name'], string> = {
  aggressive: 'Aggressive',
  energetic: 'Energetic',
  uplifting: 'Uplifting',
  dark: 'Dark',
  sad: 'Sad',
  romantic: 'Romantic',
  chill: 'Chill',
  sexy: 'Sexy',
  scary: 'Scary',
};

/** How loud the song runs, start to end, as one line. */
function EnergyLine({ energy, width, height }: { energy: number[]; width: number; height: number }) {
  const step = width / Math.max(1, energy.length - 1);
  const points = energy.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - v * (height - 4)).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height}>
      <Polyline points={points} fill="none" stroke={color.chalk} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

/** One kind of reference: a short heading, then each song with what its video does. */
function RefList({ title, refs }: { title: string; refs: SongRef[] }) {
  if (!refs.length) return null;
  return (
    <View style={styles.refs}>
      <T v="micro" c="smoke">
        {title}
      </T>
      {refs.map((r) => (
        <Press
          key={`${r.artist}-${r.title}`}
          style={styles.ref}
          disabled={!r.videoUrl}
          onPress={() => (r.videoUrl ? void Linking.openURL(r.videoUrl) : undefined)}
          accessibilityRole={r.videoUrl ? 'link' : undefined}
          accessibilityLabel={r.videoUrl ? `Watch the video for ${r.title} by ${r.artist}` : undefined}>
          <T v="callout">{r.sample ? r.title : `${r.title} · ${r.artist}`}</T>
          {r.why && !r.sample ? (
            <T v="caption" c="chalk">
              {`Also about: ${r.why.charAt(0).toLowerCase()}${r.why.slice(1)}`}
            </T>
          ) : null}
          {r.takeaways.length ? (
            <T v="caption" c="smoke">
              {r.takeaways.join(' · ')}
            </T>
          ) : null}
          {r.videoUrl ? (
            <T v="caption" c="chalk">
              Watch the video ›
            </T>
          ) : null}
        </Press>
      ))}
    </View>
  );
}

/**
 * The director's read of the song, shown before the plan: genre, tempo, mood, how the energy moves,
 * what it's about, songs that sound like it and songs that say the same thing, with what their videos
 * do. The plan takes those as inspiration only.
 */
export function SongReadCard({ read, reading }: { read: SongRead; reading?: boolean }) {
  // Closed to one line, so the plan questions stay up top; one tap shows the whole read.
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(0);
  const samples = read.similar.some((r) => r.sample);
  const about = themeWords(read);
  return (
    <View style={styles.card} onLayout={(e) => setWidth(e.nativeEvent.layout.width - space.m * 2)}>
      <Press onPress={() => setOpen((v) => !v)} style={styles.head} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel="Your song, read">
        <View style={styles.flex}>
          <T v="micro" c="accentText">
            Your song, read
          </T>
          <T v="callout">{[...read.genres.slice(1), `${read.bpm} BPM`, read.key].filter(Boolean).join(' · ')}</T>
          {reading ? (
            <T v="caption" c="smoke">
              Listening to your song, its words and videos for songs like it…
            </T>
          ) : open ? null : (
            <T v="caption" c="smoke" numberOfLines={1}>
              {`${moodWords(read).replace(/^./, (c) => c.toUpperCase())}${about ? ` · about ${about.charAt(0).toLowerCase()}${about.slice(1)}` : ''}`}
            </T>
          )}
        </View>
        {open ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
      </Press>
      {open ? (
        <>
          <View style={styles.moods}>
            {read.moods.map((m) => (
              <View key={m.name} style={styles.mood}>
                <T v="caption">{MOOD_NAME[m.name]}</T>
                <View style={styles.bar}>
                  <View style={[styles.fill, { width: `${Math.round(m.score * 100)}%` }]} />
                </View>
              </View>
            ))}
          </View>
          <View style={styles.energy}>
            <T v="caption" c="smoke">{`Energy ${read.energyLevel}, ${read.energyMoves ? 'rising and falling' : 'holding steady'}. ${read.voice === 'high' ? 'Your voice carries it.' : 'Room for the beat to breathe.'}`}</T>
            {/* Only when the waveform shows something: a flat line says nothing. */}
            {width > 0 && Math.max(...read.energy) - Math.min(...read.energy) > 0.05 ? <EnergyLine energy={read.energy} width={width} height={36} /> : null}
          </View>
          {about ? (
            <View style={styles.refs}>
              <T v="micro" c="smoke">
                What it&apos;s about
              </T>
              <T v="callout">{about}</T>
            </View>
          ) : null}
          {read.band?.length ? (
            <View style={styles.refs}>
              <T v="micro" c="smoke">
                In your beat
              </T>
              {read.band.map((b) => (
                <T key={b.player} v="callout">{b.plays ? `${player(b.player).name}: ${b.plays.charAt(0).toLowerCase()}${b.plays.slice(1)}` : player(b.player).name}</T>
              ))}
            </View>
          ) : null}
          <RefList title="Sounds like" refs={soundRefs(read)} />
          <RefList title="Says the same thing" refs={wordRefs(read)} />
          {read.similar.length ? (
            <T v="caption" c="ash">
              {samples
                ? 'Sample references in the demo. Connected, these are real songs that sound like yours or say the same thing, and what their videos do.'
                : 'Inspiration for the feel only. Your plan comes from your song and your words.'}
            </T>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.m, padding: space.m, borderRadius: radius.l, backgroundColor: color.rig },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  flex: { flex: 1, gap: 2 },
  moods: { gap: space.s },
  mood: { gap: 4 },
  bar: { height: 4, borderRadius: 2, backgroundColor: color.hairline, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.chalk },
  energy: { gap: space.xs },
  refs: { gap: space.s },
  ref: { gap: 2 },
});

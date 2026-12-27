import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { CameraLookPicker } from '@/components/camera/CameraLookPicker';
import { Clapperboard, Film, Scissors, Share2, Video, type LucideIcon } from '@/components/icons';
import { LoopVideo } from '@/components/LoopVideo';
import { Press } from '@/components/Press';
import { Header, Screen, SectionTitle } from '@/components/Screen';
import { BeforeAfter } from '@/components/showcase/BeforeAfter';
import { T } from '@/components/T';
import { ANIME_STYLES } from '@/engine/anime';
import { REF_QUALITY_NOTE } from '@/engine/production';
import { SAMPLE_IDS } from '@/engine/sampleProjects';
import { useApp } from '@/engine/store';
import type { CameraLookId } from '@/engine/types';
import { ANIME_PICTURE } from '@/lib/animeStyles';
import { FINISHED_SNIPPETS, SWITCH_EXAMPLES } from '@/lib/examples';
import { firstName } from '@/lib/names';
import { useAnimeOn, useSwitchOpens } from '@/live/account';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

/** What works right now, for while the new places aren't open. */
const today = (director?: string): { icon: LucideIcon; title: string; line: string }[] => [
  { icon: Video, title: director ? `${director}, your director, face to face` : 'Your own director, face to face', line: `Plan it out loud. ${director ? `${director} sees your room, calls the shots and watches every take.` : 'They see your room, call the shots and watch every take.'}` },
  { icon: Clapperboard, title: 'A shoot that runs itself', line: 'Scene by scene, with where to stand, where the phone goes and your song playing.' },
  { icon: Scissors, title: 'Cut on the beat', line: 'Your best takes, effects, words on screen and cutaways made from your lyrics.' },
  { icon: Share2, title: 'Ready to post', line: 'Saved for TikTok, Reels and YouTube. Change anything after, free.' },
];

/** See it before you pay: real snippets, real before-and-afters, the camera looks and a demo project. */
export default function ExamplesScreen() {
  const [look, setLook] = useState<CameraLookId>('fx3');
  const markWelcomed = useApp((s) => s.markWelcomed);
  const opens = useSwitchOpens();
  const anime = useAnimeOn();
  const director = useDirector();
  const places = (
    <>
      <View style={styles.block}>
        <SectionTitle detail={opens ? 'Shot in a bedroom on a phone, then put somewhere new. These are real, and this part opens for everyone then.' : 'Snippets from finished Showtime videos.'}>
          {opens ? `Coming in ${opens}: new places` : 'Finished videos'}
        </SectionTitle>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {FINISHED_SNIPPETS.map((s) => (
            <View key={s.id} style={styles.snippet}>
              <LoopVideo source={s.source} style={StyleSheet.absoluteFill} />
              <View style={styles.snippetLabel}>
                <T v="micro">{s.title}</T>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>

      {SWITCH_EXAMPLES.map((ex) => (
        <View key={ex.id} style={styles.block}>
          <SectionTitle detail={ex.line}>{`Switch the location: ${ex.title}`}</SectionTitle>
          <BeforeAfter before={ex.before} after={ex.after} />
          <View style={styles.refRow}>
            <Image source={ex.ref} style={styles.ref} contentFit="cover" />
            <View style={styles.flex}>
              <T v="callout">Built from this reference image</T>
              <T v="caption" c="smoke">
                {REF_QUALITY_NOTE.split('.')[0]}.
              </T>
            </View>
          </View>
          <View style={styles.wipe}>
            <LoopVideo source={ex.wipe} style={StyleSheet.absoluteFill} />
          </View>
        </View>
      ))}
    </>
  );
  return (
    <Screen
      header={<Header title="What it can do" fallback="/welcome" />}
      footer={
        <Button
          label="Get started"
          onPress={() => {
            markWelcomed();
            // Straight to making the first video: the price shows when there's something to pay for.
            router.replace('/');
            router.push('/new');
          }}
        />
      }>
      <View style={styles.block}>
        <T v="title">{opens ? 'What you can make today' : 'See it before you pay'}</T>
        <T v="body" c="smoke">
          {opens
            ? 'A real music video, shot where you are with your phone. Your first one is free.'
            : 'Every example here is real: one phone video shot in a bedroom, switched by Showtime.'}
        </T>
      </View>

      {opens ? (
        <View style={styles.today}>
          {today(director && firstName(director.name)).map(({ icon: Icon, title, line }) => (
            <View key={title} style={styles.todayRow}>
              <View style={styles.todayIcon}>
                <Icon size={18} color={color.chalk} />
              </View>
              <View style={styles.flex}>
                <T v="callout">{title}</T>
                <T v="caption" c="smoke">
                  {line}
                </T>
              </View>
            </View>
          ))}
        </View>
      ) : (
        places
      )}

      {anime ? (
        <View style={styles.block}>
          <SectionTitle detail="Fifteen or thirty seconds of your song, made from your lyrics and cut on the beat. A hero made for it, or you.">No camera? Make it anime, or a video game</SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {ANIME_STYLES.map((s) => (
              <View key={s.id} style={styles.drawing}>
                <Image source={ANIME_PICTURE[s.id]} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={`${s.name}. ${s.feel}`} />
                <View style={styles.snippetLabel}>
                  <T v="micro">{s.name}</T>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.block}>
        <SectionTitle detail="Each one is modeled on a real cinema camera or film stock. Turn the dial.">Pick a camera</SectionTitle>
        <CameraLookPicker value={look} onChange={setLook} />
      </View>

      <Press onPress={() => router.push(`/project/${SAMPLE_IDS.windy}`)} style={styles.demo} accessibilityLabel="Open the demo project">
        <Film size={22} color={color.accent} />
        <View style={styles.flex}>
          <T v="callout">Open the demo project</T>
          <T v="caption" c="smoke">
            Tap through a finished project step by step. It&apos;s free.
          </T>
        </View>
      </Press>

      {/* What isn't here yet goes under what is, with its date. */}
      {opens ? places : null}

      <View style={styles.note}>
        <T v="caption">Every video shows its full price before anything renders.</T>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: space.m },
  row: { gap: space.m },
  snippet: { width: 120, aspectRatio: 9 / 16, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  drawing: { width: 168, aspectRatio: 0.8, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  snippetLabel: { position: 'absolute', left: space.s, bottom: space.s, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.s, backgroundColor: color.scrim },
  refRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  ref: { width: 96, height: 54, borderRadius: radius.s },
  wipe: { width: '60%', alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden' },
  demo: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  today: { gap: space.l, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  todayRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  todayIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
  note: { padding: space.m, borderRadius: radius.m, backgroundColor: color.flat },
});

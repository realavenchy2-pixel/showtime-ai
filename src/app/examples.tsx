import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { CameraLookPicker } from '@/components/camera/CameraLookPicker';
import { Clapperboard, Film, Scissors, Share2, Video, type LucideIcon } from '@/components/icons';
import { Flash, type FlashSide } from '@/components/Flash';
import { LoopVideo } from '@/components/LoopVideo';
import { Press } from '@/components/Press';
import { Header, Screen, SectionTitle } from '@/components/Screen';
import { BeforeAfter } from '@/components/showcase/BeforeAfter';
import { T } from '@/components/T';
import { REF_QUALITY_NOTE } from '@/engine/production';
import { SAMPLE_IDS } from '@/engine/sampleProjects';
import { useApp } from '@/engine/store';
import type { CameraLookId } from '@/engine/types';
import { FINISHED_SNIPPETS, SWITCH_EXAMPLES } from '@/lib/examples';
import { firstName } from '@/lib/names';
import { useSwitchOpens } from '@/live/account';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

/** What works right now, for while the new places aren't open. */
const today = (director?: string): { icon: LucideIcon; title: string; line: string }[] => [
  { icon: Video, title: director ? `${director}, your director, face to face` : 'Your own director, face to face', line: `Plan it out loud. ${director ? `${director} sees your room, calls the shots and watches every take.` : 'They see your room, call the shots and watch every take.'}` },
  { icon: Clapperboard, title: 'A shoot that runs itself', line: 'Scene by scene, with where to stand, where the phone goes and your song playing.' },
  { icon: Scissors, title: 'Cut on the beat', line: 'Your best takes, effects, words on screen and cutaways made from your lyrics.' },
  { icon: Share2, title: 'Ready to post', line: 'Saved for TikTok, Reels and YouTube. Change anything after, free.' },
];

/** See it before you pay: the phone take and what it turns into, new places under it, the camera looks and a demo project. */
export default function ExamplesScreen() {
  const [look, setLook] = useState<CameraLookId>('fx3');
  const [side, setSide] = useState<FlashSide>();
  const markWelcomed = useApp((s) => s.markWelcomed);
  const opens = useSwitchOpens();
  const director = useDirector();
  const places = (
    <>
      <View style={styles.block}>
        <SectionTitle detail={opens ? `Shot in a bedroom on a phone, then put somewhere new. These are real. It opens for everyone in ${opens}.` : 'Snippets from finished Showtime videos.'}>
          {opens ? 'New places, not open yet' : 'Finished videos'}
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
          <SectionTitle detail={ex.line}>{`${ex.title}${opens ? ' (not open yet)' : ''}`}</SectionTitle>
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
        <T v="title">One take on your phone</T>
        <T v="body" c="smoke">
          Two seconds the way the phone saw it, then the same take finished. Your first one is free.
        </T>
        <View style={styles.phone}>
          <Flash style={StyleSheet.absoluteFill} onSide={setSide} />
          <View style={styles.snippetLabel}>
            <T v="micro">{side === 'finished' ? 'Same take, finished' : 'Straight from the phone'}</T>
          </View>
        </View>
      </View>

      {/* Where the phone take can go next, right under it, and plainly not here yet while it isn't. */}
      {places}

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
  snippetLabel: { position: 'absolute', left: space.s, bottom: space.s, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.s, backgroundColor: color.scrim },
  refRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  ref: { width: 96, height: 54, borderRadius: radius.s },
  phone: { width: '64%', alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong, marginTop: space.s },
  wipe: { width: '60%', alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden' },
  demo: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  today: { gap: space.l, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  todayRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  todayIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
  note: { padding: space.m, borderRadius: radius.m, backgroundColor: color.flat },
});

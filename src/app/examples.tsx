import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { CameraLookPicker } from '@/components/camera/CameraLookPicker';
import { Captions, Lock, Scissors, Share2, Video, type LucideIcon } from '@/components/icons';
import { Flash, type FlashSide } from '@/components/Flash';
import { LoopVideo } from '@/components/LoopVideo';
import { Header, Screen, SectionTitle } from '@/components/Screen';
import { BeforeAfter } from '@/components/showcase/BeforeAfter';
import { TakeLoops } from '@/components/showcase/TakeLoops';
import { T } from '@/components/T';
import { REF_QUALITY_NOTE } from '@/engine/production';
import { useApp } from '@/engine/store';
import type { CameraLookId } from '@/engine/types';
import { FINISHED_SNIPPETS, SWITCH_EXAMPLES } from '@/lib/examples';
import { firstName } from '@/lib/names';
import { useHooksFree, useSwitchOpens } from '@/live/account';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

/** What somebody gets, in the order it happens. */
const gets = (director?: string): { icon: LucideIcon; title: string; line: string }[] => [
  { icon: Video, title: director ? `${director} directs it` : 'You get a director', line: `An AI director who hears your song, sees your room and says where to stand. Talk to ${director ? 'them' : 'yours'} like anybody on set.` },
  { icon: Scissors, title: 'Cut on the beat', line: 'Close-ups, punch-ins and effects land on your drums, by themselves.' },
  { icon: Captions, title: 'Your words on the screen', line: 'They come up as you say them. Tap any line to change it.' },
  { icon: Share2, title: 'Ready to post', line: 'Upright, square or wide, with your song on it. Change anything after, free.' },
  { icon: Lock, title: 'It stays yours', line: "Your takes and videos are kept on your phone, not with us. Nothing gets posted unless you post it." },
];

/** See it before you make one: the phone take and what it turns into, the same take finished other ways, and new places once they're open. */
export default function ExamplesScreen() {
  const hooksFree = useHooksFree();
  const [look, setLook] = useState<CameraLookId>('fx3');
  const [side, setSide] = useState<FlashSide>();
  const markWelcomed = useApp((s) => s.markWelcomed);
  const opens = useSwitchOpens();
  const director = useDirector();
  return (
    <Screen
      header={<Header title="What it can do" fallback="/welcome" />}
      footer={
        <Button
          label="Shoot my hook"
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
          Two seconds the way the phone saw it, then the same take finished. {hooksFree ? "It's free while we're in beta." : 'Your first one is free.'}
        </T>
        <View style={styles.phone}>
          <Flash style={StyleSheet.absoluteFill} onSide={setSide} />
          <View style={styles.snippetLabel}>
            <T v="micro">{side === 'finished' ? 'Same take, finished' : 'Straight from the phone'}</T>
          </View>
        </View>
        <T v="caption" c="smoke" style={styles.him}>
          {"That's Avery Osby, who made Showtime. A Chicago rapper with 200 songs."}
        </T>
      </View>

      <View style={styles.block}>
        <SectionTitle detail="Pick one before you shoot or after. Changing your mind is free.">The same take, three more ways</SectionTitle>
        <TakeLoops />
      </View>

      {/* Where the phone take can go next. Not a word about it until it's there to use. */}
      {opens ? null : (
        <>
          <View style={styles.block}>
            <SectionTitle detail="Shot in a bedroom on a phone, then put somewhere new.">New places</SectionTitle>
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
              <SectionTitle detail={ex.line}>{ex.title}</SectionTitle>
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
      )}

      <View style={styles.gets}>
        {gets(director && firstName(director.name)).map(({ icon: Icon, title, line }) => (
          <View key={title} style={styles.getsRow}>
            <View style={styles.getsIcon}>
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

      <View style={styles.block}>
        <SectionTitle detail="Each one is modeled on a real cinema camera or film stock. Turn the dial.">Pick a camera</SectionTitle>
        <CameraLookPicker value={look} onChange={setLook} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  him: { textAlign: 'center' },
  block: { gap: space.m },
  row: { gap: space.m },
  snippet: { width: 120, aspectRatio: 9 / 16, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  snippetLabel: { position: 'absolute', left: space.s, bottom: space.s, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.s, backgroundColor: color.scrim },
  refRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  ref: { width: 96, height: 54, borderRadius: radius.s },
  phone: { width: '64%', alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong, marginTop: space.s },
  wipe: { width: '60%', alignSelf: 'center', aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden' },
  gets: { gap: space.l, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  getsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  getsIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
});

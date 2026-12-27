import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { DirectorLoop } from '@/components/director/DirectorFace';
import { DirectorPicker } from '@/components/director/DirectorPicker';
import { HearVoice } from '@/components/director/HearVoice';
import { useTalk } from '@/components/director/useTalk';
import { Video } from '@/components/icons';
import { InsideApp, useInsideApp } from '@/components/InsideApp';
import { LoopVideo } from '@/components/LoopVideo';
import { T } from '@/components/T';
import { useApp } from '@/engine/store';
import { HERO_WIPE, HERO_WIPE_WIDE, SWITCH_EXAMPLES } from '@/lib/examples';
import { firstFace } from '@/lib/firstFace';
import { firstName } from '@/lib/names';
import { useAccount, useSwitchOpens } from '@/live/account';
import { useCast, useDirector } from '@/live/cast';
import type { CastMember } from '@/live/client';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

/** From here up, the director gets half the screen instead of all of it. */
const WIDE = 900;

/** The lineup gets this long to be asked for before the first screen goes on without it. */
const LINEUP_MS = 1800;

/**
 * First open. With directors on the studio, one of them is the first thing you see: an AI director who
 * looks right at you, a tap away. Without them, a real before and after.
 */
export default function WelcomeScreen() {
  const director = useDirector();
  const state = useCast((s) => s.state);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LINEUP_MS);
    return () => clearTimeout(timer);
  }, []);
  if (director) return <MeetDirector director={director} />;
  // Nova's here before the lineup is, so it's never an empty screen, or a flash of one and then the other.
  if (state === 'loading' || (state === 'idle' && !waited)) return <MeetDirector director={firstFace()} arriving />;
  return <BeforeAfter />;
}

function useStart() {
  const markWelcomed = useApp((s) => s.markWelcomed);
  return () => {
    markWelcomed();
    // Straight to making the first video: the price shows when there's something to pay for.
    router.replace('/');
    router.push('/new');
  };
}

/** `arriving`: the lineup's on its way. Everything's already where it's going to be, so nothing moves under a thumb. */
function MeetDirector({ director, arriving }: { director: CastMember; arriving?: boolean }) {
  const insets = useSafeAreaInsets();
  const start = useStart();
  const preview = useApp((s) => s.preview);
  const signedOut = useAccount((a) => a.status === 'out') && !preview;
  const { can, talk } = useTalk();
  // Opened from a link in TikTok or Instagram: getting out of there comes first.
  const stuck = useInsideApp();
  const name = firstName(director.name);
  const [picking, setPicking] = useState(false);
  const { width, height } = useWindowDimensions();
  // On a computer they stand next to the words. On a phone they fill the screen.
  const wide = width >= WIDE && height < width;
  return (
    <View style={styles.page}>
      {wide ? (
        <View style={styles.beside}>
          <DirectorLoop member={director} style={[styles.portrait, { height: Math.min(720, height - 120) }]} />
        </View>
      ) : (
        <>
          <DirectorLoop member={director} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.92)', 'rgba(0,0,0,0.98)']} locations={[0, 0.18, 0.42, 0.74, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        </>
      )}
      <View style={[styles.top, { paddingTop: insets.top + space.m }]}>
        <Image source={require('../../assets/images/logo-lockup.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Showtime AI" />
        <HearVoice member={director} />
      </View>
      <View style={[wide ? styles.words : styles.bottom, wide ? null : { paddingBottom: insets.bottom + space.l }]}>
        <View style={styles.tag}>
          <T v="micro">{`${name}, your AI director`}</T>
        </View>
        <T v="display" style={styles.center} accessibilityRole="header">
          A director in your phone.
        </T>
        <T v="body" c="smoke" style={styles.center}>
          {`${name} is your director: hears your song, sees your room, calls the take and tells you when you got it. You're not in it alone.`}
        </T>
        {stuck ? (
          <InsideApp app={stuck} />
        ) : (
          <>
            <Button label="Shoot my hook" onPress={start} />
            {can || arriving ? (
              <Button
                label={`Talk to ${name}, your director`}
                variant="secondary"
                icon={Video}
                busy={!can}
                onPress={() => {
                  router.replace('/');
                  talk();
                }}
              />
            ) : null}
            <T v="caption" c="ash" style={styles.center}>
              Bring a song, do one take. Your first video is free.
            </T>
          </>
        )}
        <View style={styles.links}>
          <Button label="Change director" variant="quiet" onPress={() => setPicking(true)} />
          <Button label="Examples" variant="quiet" onPress={() => router.push('/examples')} />
          {signedOut && !stuck ? <Button label="Sign in" variant="quiet" onPress={() => router.push('/signin')} /> : null}
        </View>
      </View>
      <DirectorPicker visible={picking} onClose={() => setPicking(false)} onTalk={() => router.replace('/')} />
    </View>
  );
}

/** A real before and after, playing, then straight into making the first video. */
function BeforeAfter() {
  const insets = useSafeAreaInsets();
  const opens = useSwitchOpens();
  const stuck = useInsideApp();
  const start = useStart();
  // The preview link is for reviewers: no sign-in offered there.
  const preview = useApp((s) => s.preview);
  const canSignIn = useAccount((a) => a.status === 'out') && !preview;
  const { width, height } = useWindowDimensions();
  return (
    <View style={styles.page}>
      <LoopVideo source={width > height ? HERO_WIPE_WIDE : HERO_WIPE} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(0,0,0,0.7)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.0)', 'rgba(0,0,0,0.85)', 'rgba(0,0,0,0.97)']} locations={[0, 0.16, 0.42, 0.7, 1]} style={StyleSheet.absoluteFill} />
      <View style={[styles.top, { paddingTop: insets.top + space.m }]}>
        <Image source={require('../../assets/images/logo-lockup.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Showtime AI" />
        <View style={styles.inset}>
          <Image source={SWITCH_EXAMPLES[0].before} style={StyleSheet.absoluteFill} contentFit="cover" />
          <View style={styles.insetChip}>
            <T v="micro">Shot here</T>
          </View>
        </View>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.l }]}>
        <T v="micro" c="accentText" style={styles.center}>
          Real Showtime switch, frame for frame
        </T>
        <T v="display" style={styles.center}>
          Shot in a bedroom.
        </T>
        <T v="body" c="smoke" style={styles.center}>
          {opens ? `Your phone, your song and an AI director who plans it, shoots it with you and cuts it. New places like this one open in ${opens}.` : 'Record yourself anywhere. Showtime switches the location, grades it like a cinema camera and cuts the video.'}
        </T>
        {stuck ? <InsideApp app={stuck} /> : <Button label="Start with my song" onPress={start} />}
        <T v="caption" c="ash" style={styles.center}>
          Your first edit is free when you keep your own background.
        </T>
        <Button label="Watch examples" variant="quiet" onPress={() => router.push('/examples')} />
        {canSignIn ? <Button label="I have an account" variant="quiet" onPress={() => router.push('/signin')} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage },
  top: { paddingHorizontal: gutter, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  logo: { width: 120, height: 36 },
  inset: { width: 92, height: 128, borderRadius: radius.m, overflow: 'hidden', borderWidth: 3, borderColor: '#FFFFFF', transform: [{ rotate: '5deg' }], marginTop: space.xl },
  insetChip: { position: 'absolute', left: 6, top: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.s, backgroundColor: color.scrim },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter, gap: space.m, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto' },
  beside: { position: 'absolute', top: 0, bottom: 0, left: '50%', right: 0, alignItems: 'center', justifyContent: 'center' },
  portrait: { aspectRatio: 3 / 4, borderRadius: radius.l },
  words: { position: 'absolute', top: 0, bottom: 0, left: 0, right: '50%', justifyContent: 'center', paddingHorizontal: gutter, gap: space.m, width: '50%', maxWidth: 520, marginHorizontal: 'auto' },
  tag: { alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  center: { textAlign: 'center' },
});

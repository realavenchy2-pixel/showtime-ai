import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/engine/store';
import { firstName } from '@/lib/names';
import { useAccount } from '@/live/account';
import type { CastMember } from '@/live/client';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { DirectorLoop } from './director/DirectorFace';
import { DirectorPicker } from './director/DirectorPicker';
import { HearVoice } from './director/HearVoice';
import { useTalk } from './director/useTalk';
import { Flash, type FlashSide } from './Flash';
import { Video } from './icons';
import { InsideApp, useInsideApp } from './InsideApp';
import { Press } from './Press';
import { T } from './T';

/** From here up, the video stands next to the words instead of behind them. */
const WIDE = 900;

/** What's up right now. Both, before it plays. */
const SIDE: Record<FlashSide | 'both', string> = { raw: 'Straight from the phone', finished: 'Same take, finished', both: 'One take, before and after' };

/**
 * The first thing anybody sees, and where "Directed by Nova" on the end of a video leads: a bedroom take turning
 * into a video, and the director in the corner the way they'd be on a call. One thing to do: Shoot my hook. The
 * call needs an account, so signed out it's a quiet link and not a wall.
 *
 * On a phone the video is the whole screen and says it by itself, so nothing's written over their face: which side
 * is up, the button, and that the first one's free. On a wide screen the words have their own half.
 *
 * `arriving`: the lineup's on its way. Everything's already where it's going to be, so nothing moves under a thumb.
 */
export function FrontDoor({ director, arriving }: { director?: CastMember; arriving?: boolean }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const markWelcomed = useApp((s) => s.markWelcomed);
  const preview = useApp((s) => s.preview);
  const signedOut = useAccount((a) => a.status === 'out') && !preview;
  const { can, signIn, talk } = useTalk();
  // Opened from a link in TikTok or Instagram: getting out of there comes first.
  const stuck = useInsideApp();
  const [picking, setPicking] = useState(false);
  const [side, setSide] = useState<FlashSide>();
  const wide = width >= WIDE && height < width;
  const name = director ? firstName(director.name) : undefined;

  const start = () => {
    markWelcomed();
    // Straight to making the first video: the price shows when there's something to pay for.
    router.replace('/');
    router.push('/new');
  };
  const call = () => {
    router.replace('/');
    talk();
  };

  const tag = (
    <View style={[styles.tag, side === 'finished' && styles.tagDone]}>
      <T v="micro" style={side === 'finished' ? styles.tagDoneText : undefined}>
        {SIDE[side ?? 'both']}
      </T>
    </View>
  );
  const corner = director ? (
    <Animated.View entering={arriving ? undefined : FadeIn.duration(180)} style={styles.corner}>
      <Press onPress={() => setPicking(true)} disabled={arriving} style={styles.face} accessibilityLabel={`${name}, your AI director. Pick a different one`}>
        <DirectorLoop member={director} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']} locations={[0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={styles.who} pointerEvents="none">
          <T v="callout">{name}</T>
          <T v="caption" c="smoke" numberOfLines={1}>
            Your director
          </T>
        </View>
      </Press>
      <HearVoice member={director} />
    </Animated.View>
  ) : null;

  return (
    <View style={styles.page}>
      {wide ? (
        <View style={styles.beside}>
          <View style={[styles.phone, { height: Math.min(760, height - 96) }]}>
            <Flash style={StyleSheet.absoluteFill} onSide={setSide} />
            <View style={styles.inPhone} pointerEvents="box-none">
              {corner}
            </View>
            <View style={styles.underPhone} pointerEvents="none">
              {tag}
            </View>
          </View>
        </View>
      ) : (
        <>
          <Flash style={StyleSheet.absoluteFill} onSide={setSide} />
          {/* The same shade is on the picture that's up while the app loads (scripts/postbuild-web.mjs). */}
          <LinearGradient colors={['rgba(0,0,0,0.66)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)', 'rgba(0,0,0,0.98)']} locations={[0, 0.16, 0.5, 0.84, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        </>
      )}
      <View style={[styles.top, { paddingTop: insets.top + space.m }]} pointerEvents="box-none">
        <View accessibilityRole={wide ? undefined : 'header'}>
          <Image source={require('../../assets/images/logo-lockup.png')} style={styles.logo} contentFit="contain" accessibilityLabel={wide ? 'Showtime AI' : 'Showtime AI: a director in your phone'} />
        </View>
        {wide ? null : corner}
      </View>
      <View style={[wide ? styles.words : styles.bottom, wide ? null : { paddingBottom: insets.bottom + space.m }]}>
        {wide ? (
          <>
            <T v="display" style={styles.center} accessibilityRole="header">
              {'A director\nin your phone.'}
            </T>
            <T v="body" c="smoke" style={styles.center}>
              {name ? `Do one take right where you are. ${name}, your AI director, calls it and cuts it on the beat.` : 'Do one take right where you are. It comes back cut on the beat, graded, with your words on it.'}
            </T>
          </>
        ) : (
          tag
        )}
        {stuck ? (
          <InsideApp app={stuck} />
        ) : (
          <>
            <Button label="Shoot my hook" onPress={start} />
            {can && !signIn ? <Button label={`Talk to ${name}, your director`} variant="secondary" icon={Video} onPress={call} /> : null}
            <T v="callout" style={styles.center}>
              Your first video is free.
            </T>
          </>
        )}
        <View style={styles.links}>
          {!stuck && name && (arriving || (can && signIn)) ? <Button label={`Talk to ${name}`} variant="quiet" disabled={arriving} onPress={call} /> : null}
          <Button label="Examples" variant="quiet" onPress={() => router.push('/examples')} />
          {signedOut && !stuck ? <Button label="Sign in" variant="quiet" onPress={() => router.push('/signin')} /> : null}
        </View>
      </View>
      <DirectorPicker visible={picking} onClose={() => setPicking(false)} onTalk={() => router.replace('/')} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage },
  top: { paddingHorizontal: gutter, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  logo: { width: 120, height: 36 },
  corner: { alignItems: 'flex-end', gap: space.s },
  // The same small picture as on a call.
  face: { width: 104, height: 146, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  who: { position: 'absolute', left: space.s, right: space.s, bottom: space.s },
  tag: { alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  tagDone: { backgroundColor: color.chalk, borderColor: color.chalk },
  tagDoneText: { color: color.stage },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter, gap: space.m, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto' },
  beside: { position: 'absolute', top: 0, bottom: 0, left: '50%', right: 0, alignItems: 'center', justifyContent: 'center' },
  phone: { aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden', borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  inPhone: { position: 'absolute', top: space.l, right: space.l },
  underPhone: { position: 'absolute', left: 0, right: 0, bottom: space.l },
  words: { position: 'absolute', top: 0, bottom: 0, left: 0, right: '50%', justifyContent: 'center', paddingHorizontal: gutter, gap: space.m, width: '50%', maxWidth: 520, marginHorizontal: 'auto' },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  center: { textAlign: 'center' },
});

import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/engine/store';
import { MADE_BY } from '@/lib/founder';
import { firstName } from '@/lib/names';
import { useAccount, useHooksFree } from '@/live/account';
import type { CastMember } from '@/live/client';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { DirectorLoop } from './director/DirectorFace';
import { canHear, stopSample, toggleSample, useSample } from './director/sample';
import { useTalk } from './director/useTalk';
import { Flash, type FlashSide } from './Flash';
import { Pause, Video, Volume2 } from './icons';
import { InsideApp, useInsideApp } from './InsideApp';
import { Press } from './Press';
import { T } from './T';

/** From here up, the video stands next to the words instead of behind them. */
const WIDE = 900;
/** Shorter than this, which is a phone with its browser's bars up, the clip needs all the room there is. */
const SHORT = 760;

/** What's up right now. Both, before it plays. */
const SIDE: Record<FlashSide | 'both', string> = { raw: 'Straight from the phone', finished: 'Same take, finished', both: 'One take, before and after' };

/** What the director says over it: the mark before a take and the word after one, the way they do on a real shoot. */
const SAYS: Record<FlashSide, string> = { raw: 'Phone at eye level. Light on your face.', finished: "That's the one." };

/**
 * The first thing anybody sees, and where "Directed by Nova" on the end of a video leads: a bedroom take turning
 * into a video, and the director in the corner the way they'd be on a call. One thing to do: Shoot my hook. The
 * call needs an account, so signed out it's a quiet link and not a wall.
 *
 * One line says what it is, low enough that nothing's written over their face: somebody off an ad has about three
 * seconds, and a logo over a video of a man rapping doesn't tell them they could make one. The clip shows what comes
 * back, so on a phone nothing else says it: every line in front of it is a line in the way of it. On a wide screen the
 * video's a phone with the words next to it, and a code to open it on theirs, because that's where the camera is.
 *
 * Tapping the director plays their voice. Picking a different one is for somebody who's in the app already.
 *
 * `arriving`: the lineup's on its way. Everything's already where it's going to be, so nothing moves under a thumb.
 */
export function FrontDoor({ director, arriving }: { director?: CastMember; arriving?: boolean }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const markWelcomed = useApp((s) => s.markWelcomed);
  const preview = useApp((s) => s.preview);
  const signedOut = useAccount((a) => a.status === 'out') && !preview;
  const hooksFree = useHooksFree();
  const { can, signIn, talk } = useTalk();
  // Opened from a link in TikTok or Instagram: getting out of there comes first.
  const stuck = useInsideApp();
  const [side, setSide] = useState<FlashSide>();
  const wide = width >= WIDE && height < width;
  const short = !wide && height < SHORT;
  const name = director ? firstName(director.name) : undefined;
  const sample = canHear ? director?.sample : undefined;
  const talking = useSample() === sample && !!sample;
  // Gone from the screen: the voice stops.
  useEffect(() => stopSample, [sample]);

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
      {side && !arriving ? (
        <Animated.View key={side} entering={FadeIn.duration(140)} style={styles.line} pointerEvents="none">
          <T v="callout">{SAYS[side]}</T>
          <View style={styles.tail} />
        </Animated.View>
      ) : null}
      <Press onPress={sample ? () => toggleSample(sample) : undefined} disabled={arriving || !sample} style={styles.face} accessibilityLabel={`${talking ? 'Stop' : 'Hear'} ${name}, your AI director`}>
        <DirectorLoop member={director} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']} locations={[0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={styles.who} pointerEvents="none">
          <T v="callout">{name}</T>
          <T v="caption" c="smoke" numberOfLines={1}>
            AI director
          </T>
        </View>
        {sample ? (
          <View style={styles.hear} pointerEvents="none">
            {talking ? <Pause size={14} color={color.chalk} /> : <Volume2 size={14} color={color.chalk} />}
          </View>
        ) : null}
      </Press>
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
          <LinearGradient colors={['rgba(0,0,0,0.66)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)', 'rgba(0,0,0,0.98)']} locations={[0, 0.16, 0.5, 0.76, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        </>
      )}
      <View style={[styles.top, { paddingTop: insets.top + space.m }]} pointerEvents="box-none">
        <Image source={require('../../assets/images/logo-lockup.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Showtime AI: a director in your phone" />
        {wide ? null : corner}
      </View>
      <View style={[wide ? styles.words : styles.bottom, wide ? null : { paddingBottom: insets.bottom + space.m }]}>
        {/* What's up right now goes with what it says, and leaves the top to them and the director. */}
        {wide ? null : <View style={styles.now}>{tag}</View>}
        <T v={wide ? 'display' : 'title'} accessibilityRole="header" style={wide ? styles.saysWide : [styles.says, short && styles.saysShort]}>
          {wide ? 'Drop your song.\nDo one take.\nPost a music video.' : 'Drop your song. Do one take.\nPost a music video.'}
        </T>
        {wide ? (
          <T v="body" c="smoke" style={styles.saysWide}>
            {`Your phone films it. ${name ?? 'An AI director'}${name ? ', your AI director,' : ''} finds the part that hits, tells you where to stand, lights it, cuts it on the beat and puts your words on it.`}
          </T>
        ) : null}
        {stuck ? (
          <InsideApp app={stuck} />
        ) : (
          <>
            <Button label="Shoot my hook" onPress={start} />
            {can && !signIn ? <Button label={`Talk to ${name}, your director`} variant="secondary" icon={Video} onPress={call} /> : null}
            <T v="callout" style={wide ? undefined : styles.center}>
              {hooksFree ? "Free while we're in beta. No card needed." : 'Your first video is free. No card needed.'}
            </T>
          </>
        )}
        <View style={[styles.links, wide && styles.linksWide]}>
          {!stuck && name && (arriving || (can && signIn)) ? <Button label={`Talk to ${name}`} variant="quiet" disabled={arriving} onPress={call} /> : null}
          <Button label="Examples" variant="quiet" onPress={() => router.push('/examples')} />
          {signedOut && !stuck ? <Button label="Sign in" variant="quiet" onPress={() => router.push('/signin')} /> : null}
        </View>
        {/* On a small phone the clip needs the room. It's on Examples and the Account page too. */}
        {short ? null : (
          <T v="caption" c="ash" style={wide ? undefined : styles.center}>
            {MADE_BY}
          </T>
        )}
        {wide ? (
          <View style={styles.scan}>
            <Image source={require('../../assets/images/qr-nova.png')} style={styles.code} contentFit="contain" accessibilityLabel="A code that opens Showtime on your phone" />
            <View style={styles.scanWords}>
              <T v="callout">Shoot it on your phone</T>
              <T v="caption" c="smoke">
                Point its camera here. Nothing to install.
              </T>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage },
  top: { paddingHorizontal: gutter, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  logo: { width: 120, height: 36 },
  corner: { alignItems: 'flex-end', gap: space.s },
  // Next to their picture, over the ceiling and never over the artist's face.
  line: { position: 'absolute', top: 82, right: 104 + 12, width: 'max-content' as never, maxWidth: 176, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  tail: { position: 'absolute', right: -5, top: 16, width: 9, height: 9, backgroundColor: color.curtain, borderTopWidth: 1, borderRightWidth: 1, borderColor: color.hairlineStrong, transform: [{ rotate: '45deg' }] },
  // The same small picture as on a call.
  face: { width: 104, height: 146, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  who: { position: 'absolute', left: space.s, right: space.s, bottom: space.s },
  hear: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  tag: { paddingHorizontal: space.m, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  tagDone: { backgroundColor: color.chalk, borderColor: color.chalk },
  tagDoneText: { color: color.stage },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: gutter, gap: space.m, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto' },
  beside: { position: 'absolute', top: 0, bottom: 0, left: '50%', right: 0, alignItems: 'center', justifyContent: 'center' },
  phone: { aspectRatio: 9 / 16, borderRadius: radius.l, overflow: 'hidden', borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  inPhone: { position: 'absolute', top: space.l, right: space.l },
  underPhone: { position: 'absolute', left: 0, right: 0, bottom: space.l, alignItems: 'center' },
  words: { position: 'absolute', top: 0, bottom: 0, left: 0, right: '50%', justifyContent: 'center', paddingHorizontal: gutter, gap: space.m, width: '50%', maxWidth: 520, marginHorizontal: 'auto' },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  linksWide: { justifyContent: 'flex-start', marginLeft: -space.m },
  center: { textAlign: 'center' },
  now: { alignItems: 'center' },
  // The song and the take fit on one line of the narrowest phone.
  says: { textAlign: 'center', fontSize: 21, lineHeight: 28, letterSpacing: -0.4 },
  saysShort: { fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  saysWide: { maxWidth: 460 },
  scan: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l },
  code: { width: 96, height: 96, borderRadius: radius.m },
  scanWords: { flex: 1, gap: 2 },
});

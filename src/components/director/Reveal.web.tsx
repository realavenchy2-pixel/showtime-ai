import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RotateCcw } from '@/components/icons';
import { Press } from '@/components/Press';
import { SaveBanner } from '@/components/SaveBanner';
import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { songUrl } from '@/media/audio.web';
import { takeReveal } from '@/media/composition';
import { Player } from '@/media/player.web';
import { takePlayer } from '@/media/takeAudio.web';
import { useUnsaved } from '@/media/unsaved';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';
import { KeepOrAgain } from './KeepOrAgain';
import type { RevealProps } from './Reveal';

/**
 * The second a take lands: it plays straight from the camera, a flash on the downbeat, and there's the video
 * it makes. It starts on its own, on the player the take was shot to, because that one's already allowed to
 * make sound. What the director thought of it comes in under it whenever it's ready, and the artist can decide
 * at any point.
 */
export function Reveal({ project, take, watching, onKeep, onAgain, onOver }: RevealProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<Player | null>(null);
  // As it was when the take landed: a note coming in doesn't start it over.
  const [comp] = useState(() => takeReveal(project, take.id));
  const song = project.song;
  /** `up`: the footage is on screen. Until then it's the last frame of the take, the way the camera left it. */
  const [now, setNow] = useState({ raw: true, over: false, playing: false, up: false });
  const director = useDirector();
  const name = director ? firstName(director.name) : 'Your director';
  const review = take.review;
  // In a private tab nothing can be stored, and it still finishes and saves to their phone: nothing to do about it here.
  const loose = useUnsaved((s) => s.items.some((x) => x.id === take.mediaId && !x.tab));
  const over = useRef(onOver);
  useEffect(() => {
    over.current = onOver;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !comp || !song) return;
    let live = true;
    let started = false;
    let player: Player;
    try {
      player = new Player(canvas, takePlayer());
    } catch {
      // No WebGL here: the buttons still work.
      return;
    }
    playerRef.current = player;
    const off = player.subscribe((s) => {
      if (!live) return;
      // The first frame and the song are both here: it goes by itself, once.
      if (!started && s.ready) {
        started = true;
        player.seek(comp.startSec);
        player.play();
      }
      const ended = started && !s.playing && s.time >= comp.durationSec - 0.15;
      setNow((was) => {
        const next = { raw: comp.rawUntil !== undefined && s.time < comp.rawUntil, over: ended, playing: s.playing, up: started };
        return was.raw === next.raw && was.over === next.over && was.playing === next.playing && was.up === next.up ? was : next;
      });
      if (ended) over.current?.();
    });
    void songUrl(song).then((url) => {
      if (live) void player.load(comp, url);
    });
    return () => {
      live = false;
      off();
      player.dispose();
      playerRef.current = null;
    };
  }, [comp, song]);

  const aspect = comp?.aspect ?? 9 / 16;
  // The whole picture, as big as the screen lets it be: an upright one runs under the words.
  const size = useMemo(() => {
    const room = aspect < 1 ? height : height * 0.62;
    const w = Math.min(width, room * aspect);
    return { width: Math.round(w), height: Math.round(w / aspect) };
  }, [aspect, height, width]);

  return (
    <View style={styles.page} accessibilityViewIsModal>
      <View style={[styles.stage, aspect < 1 ? null : { justifyContent: 'flex-start', paddingTop: insets.top + 64 }]}>
        <View style={[size, styles.picture]}>
          {take.thumb ? <img src={take.thumb} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
          <canvas ref={canvasRef} style={{ position: 'relative', width: '100%', height: '100%', display: 'block', opacity: now.up ? 1 : 0, transition: 'opacity 120ms ease-out' }} />
        </View>
      </View>
      <Press onPress={() => playerRef.current?.toggle()} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel={now.playing ? 'Pause' : 'Play'} />
      <Animated.View key={now.raw ? 'raw' : 'done'} entering={FadeIn.duration(120)} exiting={FadeOut.duration(120)} style={[styles.tag, { top: insets.top + space.l }]} pointerEvents="none">
        <T v="micro">{now.raw ? 'Straight from the camera' : 'Your video'}</T>
      </Animated.View>
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.9)']} locations={[0, 0.45]} style={[styles.bottom, { paddingBottom: insets.bottom + space.l }]} pointerEvents="box-none">
        <View style={styles.column} pointerEvents="box-none">
          {now.over ? (
            <Press
              onPress={() => {
                playerRef.current?.play();
              }}
              style={styles.again}
              accessibilityLabel="Watch it again">
              <RotateCcw size={16} color={color.chalk} />
              <T v="callout">Watch it again</T>
            </Press>
          ) : null}
          {review || watching ? (
            <Animated.View key={review ? 'said' : 'watching'} entering={FadeInDown.duration(220)} style={styles.says} accessibilityLiveRegion="polite">
              <DirectorAvatar size={40} />
              <T v="body" c={review ? 'chalk' : 'smoke'} style={styles.flex}>
                {review?.note || `${name}'s watching it back.`}
              </T>
            </Animated.View>
          ) : null}
          {loose ? <SaveBanner inset /> : null}
          {/* Nobody looked at it: keeping it is as good as any call. */}
          <KeepOrAgain verdict={review?.verdict ?? (watching ? undefined : 'keep')} onKeep={onKeep} onAgain={onAgain} hint="Finishes your video" />
        </View>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: color.stage },
  stage: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  picture: { overflow: 'hidden', backgroundColor: color.stage },
  tag: { position: 'absolute', alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.scrim },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.xxl * 2, paddingHorizontal: space.l },
  column: { width: '100%', maxWidth, alignSelf: 'center', gap: space.m },
  says: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: 'rgba(7,7,10,0.78)', borderWidth: 1, borderColor: color.hairlineStrong },
  flex: { flex: 1, minWidth: 0 },
  again: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.scrim },
});

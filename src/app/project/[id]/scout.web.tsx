import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { X } from '@/components/icons';
import { Press } from '@/components/Press';
import { goBack } from '@/components/Screen';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { useProject } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { startScouting, stopScouting, useCall } from '@/live/call';
import { directorCanSee, scoutWalkaround } from '@/live/session';
import { frameOf } from '@/media/frames';
import { color, radius, space, type } from '@/theme/tokens';

/** A frame every this many milliseconds while walking. */
const EVERY_MS = 1600;
/** The most frames the director looks at: about 24 seconds of walking. */
const MAX_FRAMES = 15;

type Phase = 'opening' | 'ready' | 'walking' | 'review' | 'sending' | 'blocked';

/**
 * The walkaround: the artist shows the director where they can shoot, phone in hand. The director
 * sees frames of it (and hears what they say when on a call), names the spots and pitches how to
 * use them: which scenes stay as they are, which get switched into new places, and where to film those.
 */
export default function ScoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const insets = useSafeAreaInsets();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<Phase>('opening');
  const [frames, setFrames] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const onCall = useCall((s) => s.status === 'live' && s.projectId === id);

  // The back camera, no mic: the director's call keeps the mic, and the walkaround only needs to see.
  useEffect(() => {
    let live = true;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(
        (stream) => {
          if (!live) return stream.getTracks().forEach((t) => t.stop());
          streamRef.current = stream;
          const el = videoRef.current;
          if (el) {
            el.srcObject = stream;
            void el.play().catch(() => {});
          }
          setPhase('ready');
        },
        () => live && setPhase('blocked'),
      ) ?? setPhase('blocked');
    return () => {
      live = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      // Leaving mid-walk: stop keeping what they say for it.
      stopScouting();
    };
  }, []);

  // Walking: a frame every 1.6 seconds until there are enough.
  useEffect(() => {
    if (phase !== 'walking') return;
    const timer = setInterval(() => {
      const el = videoRef.current;
      const frame = el ? frameOf(el, 768, 0.68) : undefined;
      if (!frame) return;
      setFrames((list) => {
        const next = [...list, frame].slice(0, MAX_FRAMES);
        if (next.length >= MAX_FRAMES) setTimeout(() => finish(), 0);
        return next;
      });
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [phase]);

  const start = () => {
    haptic.confirm();
    setFrames([]);
    startScouting();
    setPhase('walking');
  };
  function finish() {
    const said = stopScouting();
    if (said) setNote((n) => (n ? `${n} ${said}` : said));
    setPhase((p) => (p === 'walking' ? 'review' : p));
  }
  const send = async () => {
    if (!project || frames.length === 0) return;
    setPhase('sending');
    const ok = await scoutWalkaround(project.id, frames, note);
    if (ok) {
      haptic.success();
      goBack(`/project/${project.id}`);
    } else {
      showToast("Your director couldn't get a look. Try again.");
      setPhase('review');
    }
  };

  if (!project || !directorCanSee(project)) {
    return (
      <View style={[styles.page, styles.center, { paddingTop: insets.top }]}>
        <T v="body" c="smoke" style={styles.textCenter}>
          Your director can see your spots when the studio is connected.
        </T>
        <Button label="Back" variant="quiet" onPress={() => goBack(project ? `/project/${project.id}` : '/')} />
      </View>
    );
  }

  const walking = phase === 'walking';
  return (
    <View style={styles.page}>
      <video ref={videoRef} muted playsInline autoPlay style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', background: '#000', opacity: phase === 'review' || phase === 'sending' ? 0.25 : 1 }} />

      <View style={[styles.top, { paddingTop: insets.top + space.m }]}>
        <Press onPress={() => goBack(`/project/${project.id}`)} hitSlop={10} accessibilityLabel="Close" style={styles.close}>
          <X size={22} color={color.chalk} />
        </Press>
        <View style={styles.flex}>
          <T v="label">{walking ? `Walking: ${frames.length} of ${MAX_FRAMES}` : 'Show me where you’re at'}</T>
          <T v="caption" c="smoke">
            {walking
              ? onCall
                ? 'Go slow. Tell me what each spot is as you go.'
                : 'Go slow. Point at every spot you could shoot.'
              : phase === 'review' || phase === 'sending'
                ? 'Tell me which room is which, then send it.'
                : 'Walk me through every spot you could shoot: rooms, the yard, the block. I’ll plan the scenes around them.'}
          </T>
        </View>
      </View>

      {phase === 'review' || phase === 'sending' ? (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {frames.map((f, i) => (
              <img key={i} src={f} alt="" style={{ height: 64, borderRadius: 8 }} />
            ))}
          </ScrollView>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Anything I should know? (the basement is the dark room)"
            placeholderTextColor={color.ash}
            style={styles.input}
            multiline
            maxLength={600}
            accessibilityLabel="Notes for your director"
          />
          {phase === 'sending' ? (
            <View style={styles.sending}>
              <ActivityIndicator color={color.chalk} />
              <T v="callout">Your director is looking at your spots</T>
            </View>
          ) : (
            <>
              <Button label="Send to my director" onPress={() => void send()} />
              <Button label="Walk it again" variant="quiet" onPress={start} />
            </>
          )}
        </View>
      ) : (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + space.xl }]}>
          {phase === 'blocked' ? (
            <T v="body" c="smoke" style={styles.textCenter}>
              Allow the camera for this site in your browser, then open this again.
            </T>
          ) : walking ? (
            <Button label={frames.length >= 3 ? "That's everything" : 'Keep walking'} disabled={frames.length < 3} onPress={finish} />
          ) : (
            <Button label="Start the walkaround" disabled={phase !== 'ready'} onPress={start} />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.m, padding: space.xl, backgroundColor: color.stage },
  textCenter: { textAlign: 'center' },
  flex: { flex: 1, gap: 2 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', gap: space.m, paddingHorizontal: space.l, paddingBottom: space.m, backgroundColor: 'rgba(0,0,0,0.45)' },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: space.l, right: space.l, bottom: 0, gap: space.s },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: space.m, padding: space.l, backgroundColor: color.curtain, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l },
  strip: { gap: space.s },
  input: { ...type.body, minHeight: 70, padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, color: color.chalk },
  sending: { flexDirection: 'row', alignItems: 'center', gap: space.m, justifyContent: 'center', paddingVertical: space.l },
});

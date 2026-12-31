import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Share2, X } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { formatTime } from '@/engine/director';
import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { useOwner } from '@/live/account';
import { dismissCall, startCall, useCall } from '@/live/call';
import type { CallClip, CallEnd } from '@/live/callState';
import { saveToDevice } from '@/media/library';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { nextFromCall } from './CallScreen';
import { ClipPlayer } from './ClipPlayer';
import { DirectorAvatar } from './DirectorAvatar';
import { useRunAction } from '@/lib/useRunAction';
import { firstName } from '@/lib/names';
import { router } from 'expo-router';

function why(end: CallEnd | undefined, name: string): string {
  switch (end) {
    case 'quiet':
      return `${name} hopped off when it went quiet.`;
    case 'time':
      return "That's all your time on camera for today.";
    case 'limit':
      return 'One call only runs so long. Call back and you pick up right where you left off.';
    case 'away':
      return `${name} hung up while you were away.`;
    case 'dropped':
      return 'The call dropped.';
    default:
      return 'Everything you two said is in the chat.';
  }
}

/** After the call: the moments worth keeping, and what's next. */
export function CallWrap() {
  const insets = useSafeAreaInsets();
  const s = useCall();
  const project = useApp((a) => (s.projectId ? a.projects[s.projectId] : undefined));
  const run = useRunAction(project?.id ?? '');
  const name = firstName(s.name ?? 'Your director');
  const owner = useOwner();
  const [chosen, setChosen] = useState<string>();
  const clip = s.clips.find((c) => c.id === chosen) ?? s.clips[0];
  const next = nextFromCall(project);
  const callBack = (variant: 'primary' | 'quiet') => <Button label={`Call ${name} back`} variant={variant} onPress={() => void startCall({ projectId: s.projectId, castId: s.castId, muted: s.muted, loud: s.loud, typing: s.typing })} />;
  const note = s.projectId || s.end !== 'hangup' ? why(s.end, name) : 'Bring your song and they plan the whole video with you.';

  return (
    <View style={styles.page} accessibilityViewIsModal>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + space.l, paddingBottom: insets.bottom + space.xl }]} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <DirectorAvatar size={48} />
          <View style={styles.flex}>
            <T v="title" accessibilityRole="header">
              {s.ran && s.ran >= 5 ? `${formatTime(s.ran)} with ${name}` : `You and ${name}`}
            </T>
            <T v="caption" c="smoke">
              {note}
            </T>
            {owner && s.pace ? <T v="caption" c="ash">{`Answered you in ${s.pace}.`}</T> : null}
          </View>
          <Press onPress={() => dismissCall()} hitSlop={10} style={styles.close} accessibilityLabel="Close">
            <X size={22} color={color.chalk} />
          </Press>
        </View>

        {/* Cut short in the middle of it: getting them back on is the thing to do. */}
        {s.end === 'limit' ? callBack('primary') : null}

        {clip ? (
          <>
            {s.clips.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
                {s.clips.map((c, i) => (
                  <Press key={c.id} onPress={() => setChosen(c.id)} style={[styles.thumb, c.id === clip.id && styles.thumbOn]} accessibilityRole="radio" accessibilityState={{ selected: c.id === clip.id }} accessibilityLabel={`Clip ${i + 1}`}>
                    {c.thumb ? <Image source={{ uri: c.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                  </Press>
                ))}
              </ScrollView>
            ) : null}
            <Clip key={clip.id} clip={clip} name={name} />
          </>
        ) : null}

        <View style={styles.actions}>
          {next ? (
            <Button
              label={next.label}
              variant={s.end === 'limit' ? 'quiet' : 'primary'}
              onPress={() => {
                dismissCall();
                if (next.go) router.push(next.go as never);
                else run(next);
              }}
            />
          ) : null}
          {s.end === 'limit' ? null : callBack('quiet')}
        </View>
      </ScrollView>
    </View>
  );
}

const LENGTHS = [15, 30, 60];

/** One kept moment: how much of it, a look at it, and out to wherever it's posted. */
function Clip({ clip, name }: { clip: CallClip; name: string }) {
  const lengths = LENGTHS.filter((n, i) => n <= clip.seconds + 2 || i === 0 || LENGTHS[i - 1] < clip.seconds);
  const [seconds, setSeconds] = useState(() => (clip.seconds >= 28 ? 30 : lengths[lengths.length - 1]));
  const [made, setMade] = useState<{ seconds: number; url: string; blob: Blob; extension: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let url: string | undefined;
    clip.render(Math.min(seconds, clip.seconds)).then(
      (out) => {
        if (!live) return;
        url = URL.createObjectURL(out.blob);
        setFailed(false);
        setMade({ ...out, seconds, url });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [clip, seconds]);

  const ready = made?.seconds === seconds ? made : undefined;
  const save = async () => {
    if (!ready) return;
    const how = await saveToDevice(ready.blob, `me-and-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'my-director'}.${ready.extension}`);
    if (how === 'cancelled') return;
    haptic.success();
    showToast(how === 'shared' ? 'Sent' : 'Clip saved');
  };

  return (
    <View style={styles.clip}>
      <T v="heading">That was worth keeping</T>
      {ready ? (
        <ClipPlayer url={ready.url} />
      ) : (
        <View style={styles.making}>
          {failed ? (
            <T v="caption" c="smoke">
              That one didn&apos;t come out. Try another length.
            </T>
          ) : (
            <ActivityIndicator color={color.chalk} />
          )}
        </View>
      )}
      <View style={styles.lengths} accessibilityRole="radiogroup">
        {lengths.map((n) => (
          <Press key={n} onPress={() => setSeconds(n)} style={[styles.length, seconds === n && styles.lengthOn]} accessibilityRole="radio" accessibilityState={{ selected: seconds === n }} accessibilityLabel={`The last ${Math.min(n, clip.seconds)} seconds`}>
            <T v="callout">{`${Math.min(n, clip.seconds)}s`}</T>
          </Press>
        ))}
      </View>
      <Button label="Save or post it" variant="secondary" icon={Share2} disabled={!ready} onPress={() => void save()} />
      <T v="caption" c="ash" style={styles.center}>
        It says AI director on the clip. It&apos;s gone when you close this, unless you save it.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: color.stage, zIndex: 60 },
  content: { width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: space.l, gap: space.xl },
  flex: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  strip: { gap: space.s },
  thumb: { width: 54, height: 96, borderRadius: radius.s, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: color.flat },
  thumbOn: { borderColor: color.chalk },
  clip: { gap: space.m },
  making: { width: '100%', maxWidth: 270, aspectRatio: 9 / 16, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', borderRadius: radius.l, backgroundColor: color.flat, padding: space.l },
  lengths: { flexDirection: 'row', justifyContent: 'center', gap: space.s },
  length: { minWidth: 56, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong, paddingHorizontal: space.m },
  lengthOn: { borderColor: color.chalk, backgroundColor: color.flat },
  center: { textAlign: 'center' },
  actions: { gap: space.xs },
});

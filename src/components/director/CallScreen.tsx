import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { ChevronDown, Mic, MicOff, Minimize2, PhoneOff, Scissors, SwitchCamera, Video, VideoOff, X, type LucideIcon } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { formatTime, nextActions, type NextAction } from '@/engine/director';
import { currentStage } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { useRunAction } from '@/lib/useRunAction';
import { firstName } from '@/lib/names';
import { clipThat, dismissCall, endCall, flipCamera, setCamera, setMuted, setView, startCall, useCall } from '@/live/call';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorFace, DirectorLoop, MyCamera } from './DirectorFace';
import { DirectorPicker } from './DirectorPicker';

/** The one next step for the video, as something to do from the call. */
export function nextFromCall(p: Project | undefined): (NextAction & { go?: string }) | null {
  if (!p) return { label: 'Bring your song', go: '/new' };
  const stage = currentStage(p);
  // The plan is a few questions, not one tap: it opens where they're asked.
  if (stage?.id === 'looks' && !p.planApproved) return { label: 'Open your plan', go: `/project/${p.id}` };
  return nextActions(p).primary;
}

/** Runs the next step and leaves the director floating over it. */
export function useNextStep(project: Project | undefined): { label: string; run: () => void } | undefined {
  const run = useRunAction(project?.id ?? '');
  const next = nextFromCall(project);
  if (!next) return undefined;
  return {
    label: next.label,
    run: () => {
      setView('mini');
      if (next.go) router.push(next.go as never);
      else run(next);
    },
  };
}

/** The director, face to face, over the whole screen: their face, you in the corner, and what's next. */
export function CallScreen() {
  const insets = useSafeAreaInsets();
  const s = useCall();
  const project = useApp((a) => (s.projectId ? a.projects[s.projectId] : undefined));
  const member = useDirector();
  const next = useNextStep(project);
  const live = s.status === 'live';
  const name = s.name ?? member?.name ?? 'Your director';
  const left = useTimeLeft(live ? s.until : undefined);
  const [picking, setPicking] = useState(false);

  const clip = async () => {
    haptic.success();
    const sec = await clipThat();
    showToast(sec ? `Kept the last ${sec} seconds. It's here when you hang up.` : 'Give it a few seconds to have something to keep.');
  };

  return (
    <View style={styles.page} accessibilityViewIsModal accessibilityLabel={`On a call with ${name}, your AI director`}>
      <DirectorLoop member={member} style={[StyleSheet.absoluteFill, !live && styles.waiting]} />
      {s.video ? <DirectorFace style={StyleSheet.absoluteFill} /> : null}
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)']} locations={[0, 0.2, 0.5, 1]} style={StyleSheet.absoluteFill} />

      <View style={[styles.top, { paddingTop: insets.top + space.m }]}>
        <View style={styles.who}>
          <Press onPress={() => setPicking(true)} hitSlop={8} accessibilityLabel={`${name}. Pick a different director`} style={styles.nameRow}>
            <T v="label" numberOfLines={1}>
              {name}
            </T>
            <ChevronDown size={16} color={color.smoke} />
          </Press>
          {/* Always on: nobody should wonder if this is a person. */}
          <View style={styles.tag}>
            <T v="micro">AI director</T>
          </View>
          {left !== undefined && left <= 60 ? (
            <T v="caption" c="smoke" style={styles.tabular}>{`${formatTime(left)} left`}</T>
          ) : null}
        </View>
        <Press onPress={() => (s.status === 'error' ? dismissCall() : setView('mini'))} hitSlop={10} style={styles.round} accessibilityLabel={s.status === 'error' ? 'Close' : 'Keep talking while you work'}>
          {s.status === 'error' ? <X size={20} color={color.chalk} /> : <Minimize2 size={18} color={color.chalk} />}
        </Press>
      </View>

      {live ? (
        <View style={[styles.me, { top: insets.top + 72 }]}>
          {s.camera ? (
            <>
              <MyCamera style={StyleSheet.absoluteFill} />
              <Press onPress={() => void flipCamera()} hitSlop={8} style={styles.flip} accessibilityLabel={s.facing === 'user' ? 'Turn the camera around and show your director the room' : 'Turn the camera back to you'}>
                <SwitchCamera size={16} color={color.chalk} />
              </Press>
            </>
          ) : (
            <Press onPress={() => void setCamera(true)} style={styles.meOff} accessibilityLabel="Turn your camera on so your director can see you">
              <VideoOff size={20} color={color.smoke} />
              <T v="caption" c="smoke" style={styles.center}>
                {"They can't see you"}
              </T>
            </Press>
          )}
        </View>
      ) : null}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.l }]}>
        {s.status === 'error' ? (
          <CallError name={name} />
        ) : (
          <>
            {live ? (
              <View style={styles.captionBox} accessibilityLiveRegion="polite">
                {s.caption ? (
                  <T v={s.caption.from === 'director' ? 'title' : 'body'} c={s.caption.from === 'director' ? 'chalk' : 'smoke'} style={styles.caption}>
                    {s.caption.text}
                  </T>
                ) : (
                  <T v="body" c="smoke" style={styles.caption}>
                    {s.thinking ? '' : s.muted ? 'Your mic is off' : s.hearing ? '' : `Go ahead, ${firstName(name)}'s listening`}
                  </T>
                )}
              </View>
            ) : (
              <View style={styles.getting}>
                <ActivityIndicator color={color.chalk} />
                <T v="heading">{`Getting ${firstName(name)} on`}</T>
                <T v="caption" c="smoke" style={styles.center}>
                  They see and hear you live. The call isn&apos;t recorded: a clip only leaves this device if you share it.
                </T>
              </View>
            )}
            {live && next ? <Button label={next.label} onPress={next.run} /> : null}
            <View style={styles.controls}>
              <Control icon={s.muted ? MicOff : Mic} label={s.muted ? 'Unmute' : 'Mute'} off={s.muted} disabled={!live} onPress={() => setMuted(!s.muted)} />
              <Control icon={s.camera ? Video : VideoOff} label="Camera" off={!s.camera} disabled={!live} onPress={() => void setCamera(!s.camera)} />
              {s.canClip ? <Control icon={Scissors} label={s.clips.length ? `Clip it (${s.clips.length})` : 'Clip it'} disabled={!live} onPress={() => void clip()} hint="Keeps what just happened as a video you can post" /> : null}
              <Control icon={PhoneOff} label="Hang up" onPress={() => endCall()} />
            </View>
          </>
        )}
      </View>
      <DirectorPicker visible={picking} onClose={() => setPicking(false)} projectId={s.projectId} />
    </View>
  );
}

function CallError({ name }: { name: string }) {
  const s = useCall();
  const again = () => void startCall({ projectId: s.projectId, castId: s.castId });
  const leave = (to: string) => {
    dismissCall();
    router.push(to as never);
  };
  const back = s.projectId ? `/project/${s.projectId}` : '/';
  return (
    <View style={styles.error}>
      <T v="title" style={styles.center} accessibilityRole="alert">
        {s.error}
      </T>
      {s.fix === 'signin' ? (
        <Button label="Sign in" onPress={() => leave(`/signin?next=${encodeURIComponent(`${back}?ring=1`)}`)} />
      ) : s.fix === 'credits' ? (
        <Button label="Get credits" onPress={() => leave('/paywall')} />
      ) : s.fix === 'tomorrow' ? (
        <Button label={`Type to ${firstName(name)} instead`} onPress={() => (s.projectId ? leave(back) : dismissCall())} />
      ) : (
        <Button label="Call back" onPress={again} />
      )}
      <Button label="Close" variant="quiet" onPress={() => dismissCall()} />
    </View>
  );
}

function Control({ icon: Icon, label, onPress, off, disabled, hint }: { icon: LucideIcon; label: string; onPress: () => void; off?: boolean; disabled?: boolean; hint?: string }) {
  return (
    <Press
      onPress={() => {
        haptic.select();
        onPress();
      }}
      disabled={disabled}
      style={[styles.control, disabled && styles.controlDim]}
      accessibilityLabel={label}
      accessibilityHint={hint}>
      <View style={[styles.controlIcon, off && styles.controlOff]}>
        <Icon size={22} color={off ? color.stage : color.chalk} strokeWidth={2.1} />
      </View>
      <T v="caption">{label}</T>
    </Press>
  );
}

/** Seconds until the call's time is up, ticking once a second. */
function useTimeLeft(until: number | undefined): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.round((until - now) / 1000)) : undefined;
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: '#000', zIndex: 60 },
  waiting: { opacity: 0.55 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m, paddingHorizontal: space.l },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' },
  tag: { paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  tabular: { fontVariant: ['tabular-nums'] },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  me: { position: 'absolute', right: space.l, width: 104, height: 146, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  meOff: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s, padding: space.s },
  flip: { position: 'absolute', right: 6, bottom: 6, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.l, gap: space.l, width: '100%', maxWidth: 560, alignSelf: 'center', marginHorizontal: 'auto' },
  captionBox: { minHeight: 72, justifyContent: 'flex-end' },
  caption: { textAlign: 'center' },
  getting: { alignItems: 'center', gap: space.m, paddingBottom: space.l },
  center: { textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'space-evenly' },
  control: { alignItems: 'center', gap: 6, minWidth: 68 },
  controlDim: { opacity: 0.4 },
  controlIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  controlOff: { backgroundColor: color.chalk },
  error: { gap: space.m },
});

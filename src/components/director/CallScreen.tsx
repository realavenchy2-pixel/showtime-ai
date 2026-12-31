import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { ArrowUp, ChevronDown, Keyboard, Mic, MicOff, Minimize2, PhoneOff, Scissors, SwitchCamera, Video, VideoOff, Volume2, X, type LucideIcon } from '@/components/icons';
import { Press } from '@/components/Press';
import { RecordButton } from '@/components/record/RecordButton';
import { SaveBanner } from '@/components/SaveBanner';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { videoRange } from '@/engine/actions';
import { formatTime, nextActions, type NextAction } from '@/engine/director';
import { onSet } from '@/engine/onSet';
import { currentStage } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { hasSaved } from '@/engine/versions';
import { whyFor } from '@/lib/allowCamera';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { paywallPath } from '@/lib/paying';
import { rollTake } from '@/lib/runSet';
import { clipThat, dismissCall, endCall, flipCamera, hearThem, say, setBig, setCamera, setMuted, setShowing, setTyping, setView, startCall, stillTyping, typeInstead, useCall } from '@/live/call';
import { useDirector } from '@/live/cast';
import { color, radius, space, type } from '@/theme/tokens';

import { CALL_NOTE, HOOK_NOTE } from './callNote';
import { CallWork, useCallStep, useSetup } from './CallWork';
import { Captions } from './Captions';
import { DirectorFace, DirectorLoop, MyCamera } from './DirectorFace';
import { DirectorPicker } from './DirectorPicker';
import { HoldToTalk } from './HoldToTalk';
import { KeepOrAgain } from './KeepOrAgain';
import { ShowVideo } from './ShowVideo';
import { WatchTogether } from './WatchTogether';

/** The one next step for the video, as something to do from the call. */
export function nextFromCall(p: Project | undefined): (NextAction & { go?: string }) | null {
  if (!p) return { label: 'Bring your song', go: '/new' };
  const stage = currentStage(p);
  // The plan is a few questions, not one tap: it opens where they're asked.
  if (stage?.id === 'looks' && !p.planApproved) return { label: 'Open your plan', go: `/project/${p.id}` };
  return nextActions(p).primary;
}

/**
 * The director, face to face, over the whole screen: their face, you in the corner, what you're working
 * on, and what's next. Showing them a room or checking the frame, it's your camera that's big and them in
 * the corner.
 */
export function CallScreen() {
  const insets = useSafeAreaInsets();
  const s = useCall();
  const project = useApp((a) => (s.projectId ? a.projects[s.projectId] : undefined));
  const member = useDirector();
  const step = useCallStep(project);
  const live = s.status === 'live';
  // Coming back from a take, what you're on is still on the screen while they get back on the line.
  const back = !live && !!project && project.takes.length > 0 && !!onSet(project);
  const mine = live && s.big === 'me' && s.camera;
  // A video they're showing takes the big part of the call, with the director watching under it.
  const together = live && s.together ? project?.shown : undefined;
  // With room at the side, what you're working on goes there and leaves their face alone.
  const { width, height } = useWindowDimensions();
  const side = width >= 900;
  // How much of the bottom is taken, so a video gets the rest.
  const [under, setUnder] = useState({ bottom: 0, side: 0 });
  // On a short phone there's not always room for all of it: the artist's own picture gives.
  /** All of their picture, in a square under the top bar, with nothing of ours over it. */
  const square = s.whole && !side ? { top: insets.top + 56, height: Math.max(150, Math.min(width, 520, height - under.bottom - insets.top - 56 - (live && !together ? 104 : space.m))) } : undefined;
  const tight = !side && height - under.bottom < insets.top + 72 + ME.height + space.s + 40;
  const cramped = tight || (!!square && !mine);
  // On a phone the setup in 3D takes the room your camera was in, until it's closed.
  const setup = useSetup(project);
  const name = s.name ?? member?.name ?? 'Your director';
  const left = useTimeLeft(live ? s.until : undefined);
  const [picking, setPicking] = useState(false);
  // Before a hook there's one thing to do: they say their line, and the red button's right there.
  const hook = !!project?.hook && s.status !== 'error' && onSet(project)?.step === 'roll' ? project : undefined;
  const firstEver = useApp((a) => !hasSaved(Object.values(a.projects)));

  const heightOf = (part: 'bottom' | 'side', e: LayoutChangeEvent) => {
    const { height } = e.nativeEvent.layout;
    setUnder((u) => (Math.abs(u[part] - height) < 1 ? u : { ...u, [part]: height }));
  };
  const clip = async () => {
    haptic.success();
    const sec = await clipThat();
    showToast(sec ? `Kept the last ${sec} seconds. It's here when you hang up.` : 'Give it a few seconds to have something to keep.');
  };

  return (
    <View style={styles.page} accessibilityViewIsModal accessibilityLabel={`On a call with ${name}, your AI director`}>
      {/* On a phone the bottom half is the work and the buttons, so their face sits a little higher. */}
      <View style={[StyleSheet.absoluteFill, !side && !square && styles.lift]}>
        <DirectorLoop member={member} style={[StyleSheet.absoluteFill, !live && styles.waiting]} />
        {!mine && s.video ? <DirectorFace style={square ? [styles.square, square] : StyleSheet.absoluteFill} /> : null}
      </View>
      {mine ? <MyCamera style={StyleSheet.absoluteFill} /> : null}
      {square && !mine ? null : <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)']} locations={[0, 0.2, 0.5, 1]} style={StyleSheet.absoluteFill} />}
      {together ? <WatchTogether shown={together} name={name} floor={Math.max(under.bottom, side ? under.side + insets.bottom + space.l : 0)} /> : null}

      <View style={[styles.top, { paddingTop: insets.top + space.m }]}>
        <View style={styles.who}>
          <Press onPress={() => setPicking(true)} disabled={!!hook && firstEver} hitSlop={8} accessibilityLabel={hook && firstEver ? name : `${name}. Pick a different director`} style={styles.nameRow}>
            <T v="label" numberOfLines={1}>
              {name}
            </T>
            {hook && firstEver ? null : <ChevronDown size={16} color={color.smoke} />}
          </Press>
          {/* Always on: nobody should wonder if this is a person. */}
          <View style={styles.tag}>
            <T v="micro">AI director</T>
          </View>
          {left !== undefined && left <= 60 ? (
            <T v="caption" c="smoke" style={styles.tabular}>{`${formatTime(left)} left`}</T>
          ) : null}
        </View>
        {hook ? (
          <Press
            onPress={() => {
              // Not on the line, the camera's still there: it's the same button on it.
              dismissCall();
              router.push(`/project/${hook.id}/record?scene=0`);
            }}
            hitSlop={10}
            style={styles.round}
            accessibilityLabel={`Hang up and shoot without ${firstName(name)}`}>
            <PhoneOff size={18} color={color.chalk} />
          </Press>
        ) : (
          <Press onPress={() => (s.status === 'error' ? dismissCall() : setView('mini'))} hitSlop={10} style={styles.round} accessibilityLabel={s.status === 'error' ? 'Close' : 'Keep talking while you work'}>
            {s.status === 'error' ? <X size={20} color={color.chalk} /> : <Minimize2 size={18} color={color.chalk} />}
          </Press>
        )}
      </View>

      {live && !together && (side || !setup.open) ? (
        <View style={[styles.corner, { top: square && !mine ? (width - square.height >= 236 ? square.top : square.top + square.height + space.s) : insets.top + 72 }, cramped && styles.cornerRow]}>
          <View style={[styles.me, cramped && styles.meSmall]}>
            {s.camera ? (
              <Press onPress={() => setBig(mine ? 'director' : 'me')} style={StyleSheet.absoluteFill} accessibilityLabel={mine ? `Make ${firstName(name)} big again` : 'Make your camera big'}>
                {mine ? <DirectorFace style={StyleSheet.absoluteFill} /> : <MyCamera style={StyleSheet.absoluteFill} />}
              </Press>
            ) : (
              <Press onPress={() => void setCamera(true)} style={styles.meOff} accessibilityLabel="Turn your camera on so your director can see you">
                <VideoOff size={20} color={color.smoke} />
                {cramped ? null : (
                  <T v="caption" c="smoke" style={styles.center}>
                    {"They can't see you"}
                  </T>
                )}
              </Press>
            )}
          </View>
          {s.camera ? (
            <Press onPress={() => void flipCamera()} hitSlop={8} style={styles.round} accessibilityLabel={s.facing === 'user' ? 'Turn the camera around and show your director the room' : 'Turn the camera back to you'}>
              <SwitchCamera size={18} color={color.chalk} />
            </Press>
          ) : null}
        </View>
      ) : null}

      {side && project && !hook && (live || back) && !s.filming ? (
        <View pointerEvents="box-none" style={[styles.side, { bottom: insets.bottom + space.l }]} onLayout={(e) => heightOf('side', e)}>
          <CallWork project={project} setup={setup} />
        </View>
      ) : null}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} pointerEvents="box-none" style={[styles.bottom, { paddingBottom: insets.bottom + space.l }]} onLayout={(e) => heightOf('bottom', e)}>
        {s.status === 'error' ? (
          <CallError name={name} />
        ) : hook ? (
          <HookCall project={hook} name={name} />
        ) : (
          <>
            <SaveBanner inset />
            {!side && project && (live || back) && !s.filming ? <CallWork project={project} setup={setup} /> : null}
            {s.filming ? (
              <View style={styles.over} accessibilityLiveRegion="polite">
                <T v="heading">{`${firstName(name)}'s watching`}</T>
                <T v="body" c="smoke" style={styles.center}>
                  {`${s.facing === 'environment' ? 'Point it at the screen' : 'Hold it up to your camera'} and let it play, up to 30 seconds. Say what you like about it.`}
                </T>
              </View>
            ) : live ? (
              // With a video up on a phone, the words are next to their face.
              together && !side ? null : <Captions name={name} />
            ) : (
              <View style={styles.getting} accessibilityLiveRegion="polite">
                <ActivityIndicator color={color.chalk} />
                <T v="heading">{s.asking ? `Let ${firstName(name)} see and hear you` : back ? `${firstName(name)}'s coming back on` : `Getting ${firstName(name)} on`}</T>
                {s.asking ? (
                  <T v="body" c="smoke" style={styles.center}>
                    Your browser is asking for your camera and mic. Tap Allow.
                  </T>
                ) : back ? null : (
                  <T v="caption" c="smoke" style={styles.center}>
                    {CALL_NOTE}
                  </T>
                )}
                {s.asking ? <Button label="Type instead" icon={Keyboard} variant="quiet" onPress={typeInstead} /> : null}
              </View>
            )}
            {live && s.typing ? <TypeBox name={firstName(name)} /> : null}
            {live && s.tapForSound ? (
              <Button label="Tap for sound" icon={Volume2} onPress={hearThem} />
            ) : live || back ? (
              <View>
                {step.take ? <KeepOrAgain {...step.take} /> : null}
                {step.main ? <Button label={step.main.label} icon={step.main.icon} busy={step.main.busy} variant={step.main.soft ? 'secondary' : 'primary'} onPress={step.main.run} /> : null}
                {step.other && !s.typing && !together ? <Button label={step.other.label} icon={step.other.icon} variant="quiet" onPress={step.other.run} /> : null}
              </View>
            ) : null}
            {live && s.muted && !s.noMic && !s.typing ? <HoldToTalk /> : null}
            <View style={styles.controls}>
              {s.noMic ? null : <Control icon={s.muted ? MicOff : Mic} label={s.muted ? 'Unmute' : 'Mute'} off={s.muted} onPress={() => setMuted(!s.muted)} />}
              <Control icon={Keyboard} label="Type" off={s.typing} disabled={!live} onPress={() => setTyping(!s.typing)} hint="Type to your director instead of talking. They still answer out loud, with captions." />
              <Control icon={s.camera ? Video : VideoOff} label="Camera" off={!s.camera} disabled={!live} onPress={() => void setCamera(!s.camera)} />
              {s.canClip ? <Control icon={Scissors} label={s.clips.length ? `Clip it (${s.clips.length})` : 'Clip it'} disabled={!live} onPress={() => void clip()} hint="Keeps what just happened as a video you can post" /> : null}
              <Control icon={PhoneOff} label="Hang up" onPress={() => endCall()} />
            </View>
          </>
        )}
      </KeyboardAvoidingView>
      <DirectorPicker visible={picking} onClose={() => setPicking(false)} projectId={s.projectId} />
      {s.projectId ? <ShowVideo visible={s.showing && live} onClose={() => setShowing(false)} projectId={s.projectId} onCall /> : null}
    </View>
  );
}

/**
 * Before a hook: what they're saying, and the red button. It's there from the first second, so nobody waits for a
 * call to connect to shoot, and pressing it is the whole answer. The mic's own button is there for whoever wants
 * it off.
 */
function HookCall({ project, name }: { project: Project; name: string }) {
  const s = useCall();
  const live = s.status === 'live';
  const who = firstName(name);
  const { start, end } = videoRange(project);
  // Said once and then quiet: while they get set, the line stays up to look back at.
  const line = s.caption?.text ?? (s.thinking ? ' ' : (s.lastLine ?? `${formatTime(start)} to ${formatTime(end)}. Hit it when you're set.`));
  return (
    <>
      <View style={styles.said} accessibilityLiveRegion="polite">
        {live ? (
          <T v="heading" c={s.caption?.from === 'user' ? 'smoke' : 'chalk'} style={styles.center}>
            {line}
          </T>
        ) : s.asking ? (
          <T v="title" style={styles.center}>
            {whyFor(who)}
          </T>
        ) : (
          <>
            <View style={styles.gettingRow}>
              <ActivityIndicator color={color.chalk} />
              <T v="heading">{`Getting ${who} on`}</T>
            </View>
            <T v="caption" c="smoke" style={styles.center}>
              {HOOK_NOTE}
            </T>
          </>
        )}
      </View>
      {live && s.tapForSound ? <Button label="Tap for sound" icon={Volume2} variant="secondary" onPress={hearThem} /> : null}
      {live && s.muted && !s.noMic ? <HoldToTalk /> : null}
      <View style={styles.roll}>
        <View style={styles.rollSide}>
          {live && !s.noMic ? (
            <Press onPress={() => setMuted(!s.muted)} hitSlop={8} style={[styles.round, styles.mute, s.muted && styles.controlOff]} accessibilityLabel={s.muted ? 'Unmute' : 'Mute'}>
              {s.muted ? <MicOff size={18} color={color.stage} /> : <Mic size={18} color={color.chalk} />}
            </Press>
          ) : null}
        </View>
        <RecordButton state={s.asking ? 'off' : 'ready'} size={112} label="Start recording" onPress={s.asking ? undefined : () => rollTake(project.id)} />
        <View style={styles.rollSide} />
      </View>
    </>
  );
}

/** For anyone who can't talk, or can't right now: they type, the director answers out loud. */
function TypeBox({ name }: { name: string }) {
  const [text, setText] = useState('');
  const send = () => {
    if (!text.trim()) return;
    haptic.select();
    say(text);
    setText('');
  };
  return (
    <View style={styles.typeRow}>
      <TextInput
        value={text}
        onChangeText={(x) => {
          setText(x);
          stillTyping();
        }}
        onSubmitEditing={send}
        submitBehavior="submit"
        returnKeyType="send"
        autoFocus
        maxLength={500}
        placeholder={`Type to ${name}`}
        placeholderTextColor={color.smoke}
        style={styles.typeBox}
        accessibilityLabel={`Type to ${name}`}
      />
      <Press onPress={send} disabled={!text.trim()} style={[styles.send, !!text.trim() && styles.sendOn]} accessibilityLabel="Send">
        <ArrowUp size={20} color={text.trim() ? color.stage : color.ash} strokeWidth={2.4} />
      </Press>
    </View>
  );
}

function CallError({ name }: { name: string }) {
  const s = useCall();
  const again = () => void startCall({ projectId: s.projectId, castId: s.castId, muted: s.muted, loud: s.loud, typing: s.typing });
  const leave = (to: string) => {
    dismissCall();
    router.push(to as never);
  };
  const back = s.projectId ? `/project/${s.projectId}` : '/';
  const hook = useApp((a) => !!s.projectId && !!a.projects[s.projectId]?.hook && !a.projects[s.projectId].shootLocked);
  return (
    <View style={styles.error}>
      <T v="title" style={styles.center} accessibilityRole="alert">
        {s.error}
      </T>
      {hook ? <Button label="Shoot it without them" onPress={() => leave(`/project/${s.projectId}/record?scene=0`)} /> : null}
      {s.fix === 'signin' ? (
        <Button label="Sign in" onPress={() => leave(`/signin?next=${encodeURIComponent(`${back}?ring=1`)}`)} />
      ) : s.fix === 'pay' ? (
        <>
          <Button label="Get more time" variant={hook ? 'secondary' : 'primary'} onPress={() => leave(paywallPath(s.projectId ? { back } : {}))} />
          {s.projectId ? <Button label={`Type to ${firstName(name)} instead`} variant="secondary" onPress={() => leave(back)} /> : null}
        </>
      ) : s.fix === 'tomorrow' ? (
        <Button label={`Type to ${firstName(name)} instead`} variant={hook ? 'secondary' : 'primary'} onPress={() => (s.projectId ? leave(back) : dismissCall())} />
      ) : (
        <>
          <Button label="Call back" variant={hook ? 'secondary' : 'primary'} onPress={again} />
          {/* The scene they're on is still there, and so is the chat. */}
          {s.projectId ? <Button label={`Type to ${firstName(name)} instead`} variant="secondary" onPress={() => leave(back)} /> : null}
        </>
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

/** The artist's own picture, in the corner. */
const ME = { width: 104, height: 146 };

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: '#000', zIndex: 60 },
  waiting: { opacity: 0.55 },
  square: { position: 'absolute', left: 0, right: 0 },
  lift: { transform: [{ translateY: -56 }] },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m, paddingHorizontal: space.l },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' },
  tag: { paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  tabular: { fontVariant: ['tabular-nums'] },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  corner: { position: 'absolute', right: space.l, alignItems: 'flex-end', gap: space.s },
  cornerRow: { flexDirection: 'row-reverse', alignItems: 'flex-start' },
  meSmall: { width: 64, height: 88 },
  me: { ...ME, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  meOff: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s, padding: space.s },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.l, gap: space.m, width: '100%', maxWidth: 560, alignSelf: 'center', marginHorizontal: 'auto' },
  side: { position: 'absolute', left: space.l, width: 380, paddingHorizontal: space.l, overflow: 'hidden' },
  getting: { alignItems: 'center', gap: space.m, paddingBottom: space.l },
  // Over whatever the camera's pointed at, which can be a bright screen.
  over: { alignItems: 'center', gap: space.xs, padding: space.m, borderRadius: radius.m, backgroundColor: color.scrim },
  center: { textAlign: 'center' },
  said: { minHeight: 64, justifyContent: 'flex-end', alignItems: 'center', gap: space.s },
  gettingRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  roll: { flexDirection: 'row', alignItems: 'center' },
  rollSide: { flex: 1, alignItems: 'center' },
  mute: { width: 48, height: 48, borderRadius: 24 },
  controls: { flexDirection: 'row', justifyContent: 'space-evenly' },
  control: { alignItems: 'center', gap: 6, minWidth: 60 },
  controlDim: { opacity: 0.4 },
  controlIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  controlOff: { backgroundColor: color.chalk },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  typeBox: { ...type.body, flex: 1, minHeight: 48, color: color.chalk, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong, borderRadius: radius.pill, paddingHorizontal: space.l, paddingVertical: space.m },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  sendOn: { backgroundColor: color.chalk },
  error: { gap: space.m },
});

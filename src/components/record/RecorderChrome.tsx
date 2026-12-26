import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { ChevronLeft, ChevronRight, Pause, Play, RefreshCcw, Smartphone, X } from '@/components/icons';
import { formatTime } from '@/engine/director';
import { barSec } from '@/engine/samples';
import type { StartPreset } from '@/engine/takePart';
import { cameraLook } from '@/engine/cameraLooks';
import type { CameraLookId, LyricLine, PlannedTake, Section, Song, Take } from '@/engine/types';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

import { LookDial } from '../camera/LookDial';
import { Frame } from '../Frame';
import { Press } from '../Press';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';

import { SongSlider, type SliderScene } from './SongSlider';

export type RecorderPhase = 'opening' | 'blocked' | 'idle' | 'countin' | 'recording' | 'saving';

interface Props {
  phase: RecorderPhase;
  /** Count-in number on screen, 4 down to 1. Higher is the bar before it: time to get on the mark. */
  beat: number;
  song: Song;
  /** Song time under the playhead. */
  songTime: number;
  /** The stretch of the song this take covers. */
  from: number;
  to: number;
  takes: Take[];
  planned?: PlannedTake;
  /** Nothing is shot yet: where this take starts is where the video starts. */
  first: boolean;
  /** The latest it can start. */
  latest: number;
  /** Where it would stop if it started at `t`. */
  endOf: (t: number) => number;
  scenes: SliderScene[];
  presets: StartPreset[];
  /** What the take covers, when that isn't simply its scene. */
  note?: string;
  /** The phone is held the wrong way for this video: how to turn it. */
  turn?: string;
  /** What the friend holding the phone does during the take. */
  cue?: string;
  peaks?: number[];
  blocked?: { title: string; body: string };
  /** The song is playing so the artist can hear where to start. */
  listening?: boolean;
  /** Sliding the song: play from under the start line. */
  onSlide: (songTime: number) => void;
  /** Let go: the take starts there. Returns the start as it's used, on the beat. */
  onStartAt: (songTime: number) => number;
  /** A preset: start exactly there. */
  onPreset: (songTime: number) => void;
  onTrimStart: (songTime: number) => void;
  onTrimEnd: (songTime: number) => void;
  /** While listening: start the take where the song is now. */
  onStartHere?: () => void;
  onListen?: () => void;
  /** Tapped during the count-in: call it off. */
  onCancel?: () => void;
  onRecord: () => void;
  onStop: () => void;
  onFlip?: () => void;
  onClose: () => void;
  /** The live camera picture, filling the screen. */
  children: ReactNode;
  /** The scene this take is for, shown at the top. */
  sceneLabel?: string;
  /** Which take of the scene this one is. Without a scene, takes count across the video. */
  takeNumber?: number;
  /** The camera look on the viewfinder, and what happens as they turn the dial and when they stop on one. */
  camera?: { value?: CameraLookId; onPass: (id: CameraLookId) => void; onPick: (id: CameraLookId) => void };
  /** Pro camera: frame lines and exposure tools over the picture, under the controls. */
  viewfinder?: ReactNode;
  /** Pro camera: standby or REC with timecode, in place of the plain status line. */
  status?: ReactNode;
  /** Pro camera: scopes, the tool rail and lens sliders, on top of everything. */
  tools?: ReactNode;
  /** Pro camera: recording time left, shown beside the camera look. */
  readout?: string;
  /** Just the picture, the words and the button: a hook, where the part of the song is picked already. */
  simple?: boolean;
  /** What the director says while they get set, over the picture. */
  says?: ReactNode;
}

const RING = 2 * Math.PI * 42;

function sectionAt(sections: Section[], t: number): Section | undefined {
  return sections.find((s) => t >= s.start && t < s.end) ?? sections[sections.length - 1];
}

/** The lyric line under the playhead and the one after it. */
function currentLines(lines: LyricLine[], t: number): { current?: LyricLine; next?: LyricLine } {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].words[0].t <= t + 0.6) idx = i;
  }
  if (idx === -1) return { current: undefined, next: lines.find((l) => l.words[0].t > t) };
  const current = lines[idx];
  const lastWord = current.words[current.words.length - 1];
  if (t > lastWord.t + 2.5) return { current: undefined, next: lines[idx + 1] };
  return { current, next: lines[idx + 1] };
}

/** Everything on top of the camera: the take, the count-in, the prompter, the song and the record button. */
export function RecorderChrome(props: Props) {
  const { phase, beat, song, songTime, from, to, takes, planned, first, latest, endOf, scenes, presets, note, turn, cue, peaks, blocked, listening, onSlide, onStartAt, onPreset, onTrimStart, onTrimEnd, onStartHere, onListen, onCancel, onRecord, onStop, onFlip, onClose, children, sceneLabel, takeNumber, camera, viewfinder, status, tools, readout, simple, says } = props;
  const insets = useSafeAreaInsets();
  const [sliding, setSliding] = useState<number | undefined>();
  const n = takes.length;
  const recording = phase === 'recording';
  const idle = phase === 'idle';
  /** The camera dial is open. Nothing's on it once the count-in starts. */
  const [turning, setTurning] = useState(false);
  const dialOn = turning && idle;
  const counting = phase === 'countin';
  const t = (idle && !listening && sliding === undefined) || phase === 'opening' || phase === 'blocked' ? from : songTime;
  // Outside the video's scenes it's just bars of the song.
  const found = sectionAt(song.sections, Math.max(0, t));
  const section = found?.scene ? found : undefined;
  const bar = barSec(song.bpm);
  const shown = section ?? found;
  const barInSection = shown ? Math.floor(Math.max(0, t - shown.start) / bar) + 1 : 1;
  const barsInSection = shown ? Math.max(1, Math.round((shown.end - shown.start) / bar)) : 1;
  const songBar = Math.max(1, Math.floor((t - song.downbeatSec) / bar) + 1);
  const where = section ? `${section.label}, bar ${Math.min(barInSection, barsInSection)} of ${barsInSection}` : found && !found.scene && found.kind !== 'intro' && found.kind !== 'outro' ? `${found.label}, bar ${Math.min(barInSection, barsInSection)} of ${barsInSection}` : `Bar ${songBar} of the song`;
  const lyric = currentLines(song.lyrics, t);
  const progress = to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 0;
  const beatSec = 60 / song.bpm;
  const start = sliding ?? from;
  const end = sliding !== undefined ? endOf(sliding) : to;

  // The record ring breathes on the beat while a take rolls.
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (recording) {
      const beatMs = 60000 / song.bpm;
      pulse.set(withRepeat(withSequence(withTiming(1.07, { duration: 70, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: Math.max(80, beatMs - 70), easing: Easing.out(Easing.cubic) })), -1));
    } else {
      cancelAnimation(pulse);
      pulse.set(withTiming(1, { duration: 120 }));
    }
  }, [recording, song.bpm, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <View style={styles.page}>
      <View style={StyleSheet.absoluteFill}>{children}</View>
      {viewfinder}

      <LinearGradient colors={['rgba(0,0,0,0.72)', 'rgba(0,0,0,0)']} style={[styles.top, { paddingTop: insets.top + space.s }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          <Press onPress={onClose} accessibilityLabel="Close recorder" style={styles.iconBtn} hitSlop={8} disabled={recording || phase === 'saving'}>
            <X size={24} color={color.chalk} />
          </Press>
          <View style={styles.topText}>
            {status ? (
              status
            ) : recording ? (
              <View style={styles.rec}>
                <View style={styles.recDot} />
                <T v="micro" style={styles.tabular}>{`REC ${formatTime(Math.max(0, songTime - from))}`}</T>
              </View>
            ) : (
              <T v="micro" c="smoke">
                {phase === 'saving' ? 'Saving' : sceneLabel || simple ? 'Ready when you are' : planned ? `${planned.angle}, a shot that cuts well` : 'Any angle you like'}
              </T>
            )}
            <T v="label" numberOfLines={1}>{`Take ${takeNumber ?? n + 1}`}</T>
          </View>
          {onFlip ? (
            <Press onPress={onFlip} accessibilityLabel="Flip camera" style={styles.iconBtn} hitSlop={8} disabled={!idle}>
              <RefreshCcw size={22} color={idle ? color.chalk : color.ash} />
            </Press>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>
        {sceneLabel || camera || readout ? (
          <View style={styles.pills} pointerEvents="box-none">
            {sceneLabel ? (
              <View style={styles.topPill}>
                <T v="micro" c="chalk">
                  {sceneLabel}
                </T>
              </View>
            ) : null}
            {camera ? (
              <Press onPress={() => setTurning((on) => !on)} disabled={!idle} style={[styles.topPill, styles.lookPill, dialOn && styles.lookPillOn]} accessibilityState={{ expanded: dialOn }} accessibilityLabel={`Camera: ${cameraLook(camera.value).name}. ${dialOn ? 'Close the dial' : 'Change it'}`}>
                <T v="micro" c={dialOn ? 'stage' : 'chalk'}>{`Camera · ${cameraLook(camera.value).name}`}</T>
              </Press>
            ) : null}
            {readout ? (
              <View style={styles.topPill} accessibilityLabel={`Recording time left: ${readout}`}>
                <T v="micro" c="smoke" style={styles.tabular}>{`Rem ${readout}`}</T>
              </View>
            ) : null}
          </View>
        ) : null}
        {camera && dialOn ? <LookDial value={camera.value} onPass={camera.onPass} onPick={camera.onPick} /> : null}
      </LinearGradient>

      {says && idle && !dialOn && !turn ? <View style={[styles.says, { top: insets.top + 118 }]} pointerEvents="box-none">{says}</View> : null}

      {/* A friend has the phone: the move they make, right where they're looking. */}
      {cue && !dialOn && (idle || recording || phase === 'countin') ? (
        <View style={[styles.cue, { top: insets.top + 142 }]} pointerEvents="none">
          <View style={styles.pill}>
            <T v="callout" style={styles.turnText}>
              {cue}
            </T>
          </View>
        </View>
      ) : null}

      {phase === 'countin' ? (
        <View style={styles.centerFill} pointerEvents="none">
          <Animated.View key={beat} entering={ZoomIn.duration(140)}>
            <T v="display" style={beat > 4 ? styles.getSet : styles.count} accessibilityLiveRegion="assertive">
              {beat > 4 ? 'Get set' : String(beat)}
            </T>
          </Animated.View>
        </View>
      ) : null}

      {turn && idle ? (
        <View style={styles.centerFill} pointerEvents="none">
          <View style={[styles.pill, styles.turn]} accessibilityLiveRegion="polite">
            <Smartphone size={18} color={color.chalk} />
            <T v="callout" style={styles.turnText}>
              {turn}
            </T>
          </View>
        </View>
      ) : null}

      {phase === 'opening' || phase === 'saving' ? (
        <View style={styles.centerFill} pointerEvents="none">
          <View style={styles.pill}>
            <StageGlyph status="working" size={18} />
            <T v="callout">{phase === 'opening' ? 'Opening the camera' : 'Saving and lining it up with the song'}</T>
          </View>
        </View>
      ) : null}

      {phase === 'blocked' && blocked ? (
        <View style={styles.centerFill}>
          <View style={styles.blocked}>
            <T v="label">{blocked.title}</T>
            <T v="body" c="smoke">
              {blocked.body}
            </T>
          </View>
        </View>
      ) : null}

      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.82)']} locations={[0, 0.42]} style={[styles.bottom, { paddingBottom: insets.bottom + space.l }]} pointerEvents="box-none">
        <View style={styles.column}>
          {/* Before the take, the room goes to the picture unless there are words to read. */}
          {idle && !song.lyrics.length ? null : (
          <View style={styles.prompter} accessibilityLabel="Prompter">
            <T v="micro" c="smoke">
              {where}
            </T>
            {lyric.current ? (
              <T v="heading" style={styles.lyric}>
                {lyric.current.words.map((w, i) => (
                  <T key={i} v="heading" style={[styles.lyric, { color: recording && w.t <= songTime ? color.chalk : color.smoke }]}>
                    {`${w.text} `}
                  </T>
                ))}
              </T>
            ) : (
              <T v="heading" c="smoke" style={styles.lyric}>
                {song.lyrics.length ? 'Instrumental' : found?.kind === 'hook' ? 'Give the hook everything' : 'Perform it like the room is full'}
              </T>
            )}
            {lyric.next ? (
              <T v="callout" c="ash" numberOfLines={1}>
                {lyric.next.words.map((w) => w.text).join(' ')}
              </T>
            ) : null}
          </View>
          )}

          <View style={styles.song}>
            {idle && !simple ? (
              <View style={styles.ask}>
                <View style={styles.askText}>
                  <T v="label" style={styles.tabular}>{`${formatTime(start)} to ${formatTime(end)}`}</T>
                  <T v="caption" c="smoke" numberOfLines={2}>
                    {note ?? (first ? 'Slide the song to start anywhere. Your video starts there.' : 'Slide the song to start anywhere, or drag either bar.')}
                  </T>
                </View>
                <View style={styles.nudges}>
                  <Press onPress={() => onStartAt(from - beatSec)} style={styles.nudge} accessibilityLabel="Start one beat earlier">
                    <ChevronLeft size={20} color={color.chalk} />
                  </Press>
                  <T v="micro" c="smoke">
                    Beat
                  </T>
                  <Press onPress={() => onStartAt(from + beatSec)} style={styles.nudge} accessibilityLabel="Start one beat later">
                    <ChevronRight size={20} color={color.chalk} />
                  </Press>
                </View>
              </View>
            ) : null}
            <SongSlider
              song={song}
              peaks={peaks}
              from={from}
              to={to}
              endOf={endOf}
              latest={latest}
              at={t}
              rolling={recording || !!listening}
              recording={recording}
              enabled={idle && !simple}
              scenes={scenes}
              onSlide={(x) => {
                setSliding(x);
                onSlide(x);
              }}
              onStart={(x) => {
                setSliding(undefined);
                return onStartAt(x);
              }}
              onTrimStart={onTrimStart}
              onTrimEnd={onTrimEnd}
            />
            {recording || counting ? <T v="micro" c="smoke" style={[styles.tabular, styles.center]}>{`${formatTime(t)} / ${formatTime(to)}`}</T> : null}
          </View>

          {idle && !simple ? (
            <View style={styles.pickRow}>
              {onListen ? (
                <Press onPress={onListen} style={[styles.listen, listening && styles.scopeOn]} accessibilityLabel={listening ? 'Stop listening' : `Hear it from ${formatTime(from)}`}>
                  {listening ? <Pause size={16} color={color.stage} /> : <Play size={16} color={color.chalk} />}
                  <T v="caption" style={{ color: listening ? color.stage : color.chalk }}>
                    {listening ? 'Stop' : 'Listen'}
                  </T>
                </Press>
              ) : null}
              {listening && onStartHere ? (
                <Press onPress={onStartHere} style={[styles.scope, styles.startHere]} accessibilityLabel={`Start here, at ${formatTime(songTime)}`}>
                  <T v="caption" c="ink" style={styles.tabular}>
                    {`Start here ${formatTime(songTime)}`}
                  </T>
                </Press>
              ) : null}
              {/* Presets only move the start, and say where to: the song still slides from there. */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scopes} accessibilityRole="radiogroup" accessibilityLabel="Where this take starts">
                {presets.map((x) => {
                  const on = Math.abs(x.at - from) < 0.3;
                  return (
                    <Press key={x.id} onPress={() => onPreset(x.at)} style={[styles.scope, on && styles.scopeOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${x.label}, ${formatTime(x.at)}`}>
                      <T v="caption" style={[styles.tabular, { color: on ? color.stage : color.chalk }]}>{`${x.label} · ${formatTime(x.at)}`}</T>
                    </Press>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.controls}>
            <View style={styles.side}>
              {n > 0 ? (
                <View style={styles.reel} accessibilityLabel={`${n} ${n === 1 ? 'take' : 'takes'} in`}>
                  {takes.slice(-3).map((take) => (
                    <View key={take.id} style={styles.reelThumb}>
                      <Frame kind="room" thumb={take.thumb} relit={false} rounded={false} fill />
                    </View>
                  ))}
                </View>
              ) : (
                <T v="caption" c="smoke" style={styles.center}>
                  {counting ? 'Tap to cancel' : recording ? 'Tap to stop' : 'Tap to record'}
                </T>
              )}
            </View>
            <Animated.View style={pulseStyle}>
              <Press
                onPress={idle ? onRecord : recording ? onStop : counting ? onCancel : undefined}
                disabled={!idle && !recording && !(counting && onCancel)}
                accessibilityLabel={recording ? 'Stop recording' : counting ? 'Cancel the count-in' : 'Start recording'}
                style={styles.recordBtn}>
                <Svg width={92} height={92} style={StyleSheet.absoluteFill}>
                  <Circle cx={46} cy={46} r={42} stroke="rgba(242,240,236,0.35)" strokeWidth={4} fill="none" />
                  {recording ? (
                    <Circle cx={46} cy={46} r={42} stroke={color.chalk} strokeWidth={4} fill="none" strokeDasharray={`${RING * progress} ${RING}`} strokeLinecap="round" transform="rotate(-90 46 46)" />
                  ) : (
                    <Circle cx={46} cy={46} r={42} stroke={idle ? color.chalk : color.ash} strokeWidth={4} fill="none" />
                  )}
                </Svg>
                <View style={[styles.recordInner, recording && styles.recordStop, !idle && !recording && styles.recordOff]} />
              </Press>
            </Animated.View>
            <View style={styles.side}>
              {idle && n > 0 ? (
                <Press onPress={onClose} style={styles.done} accessibilityLabel="Done recording">
                  <T v="callout">Done</T>
                </Press>
              ) : n > 0 ? (
                <T v="caption" c="smoke" style={styles.center}>
                  {counting ? 'Tap to cancel' : recording ? 'Tap to stop' : ''}
                </T>
              ) : null}
            </View>
          </View>
        </View>
      </LinearGradient>
      {tools}
    </View>
  );
}

const styles = StyleSheet.create({
  says: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: gutter },
  pills: { flexDirection: 'row', justifyContent: 'center', gap: space.s, marginTop: space.s, flexWrap: 'wrap' },
  topPill: { paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)' },
  lookPill: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  lookPillOn: { backgroundColor: color.chalk, borderColor: color.chalk },
  page: {
    flex: 1,
    backgroundColor: color.stage,
  },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: space.s,
    paddingBottom: space.xxl,
    alignItems: 'center',
  },
  topRow: {
    width: '100%',
    maxWidth,
    flexDirection: 'row',
    alignItems: 'center',
  },
  topText: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  iconBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rec: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: color.rec,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  centerFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: gutter,
  },
  count: {
    fontSize: 200,
    lineHeight: 200,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 24,
  },
  cue: { position: 'absolute', left: space.l, right: space.l, alignItems: 'center' },
  getSet: { fontSize: 56, lineHeight: 64, textAlign: 'center' },
  turn: { maxWidth: 300 },
  turnText: { flexShrink: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderRadius: radius.pill,
    backgroundColor: color.scrim,
  },
  blocked: {
    maxWidth: 420,
    gap: space.s,
    padding: space.xl,
    borderRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: gutter,
    paddingTop: 72,
    alignItems: 'center',
  },
  column: {
    width: '100%',
    maxWidth,
    gap: space.m,
  },
  prompter: {
    gap: 2,
    minHeight: 76,
    justifyContent: 'flex-end',
  },
  lyric: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
  },
  song: {
    gap: space.s,
  },
  ask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  askText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nudges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  nudge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(242,240,236,0.4)',
  },
  startHere: {
    backgroundColor: color.accent,
    borderColor: color.accent,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  listen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: space.m,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(242,240,236,0.4)',
  },
  scopes: {
    flexDirection: 'row',
    gap: space.s,
  },
  scope: {
    minHeight: 36,
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(242,240,236,0.4)',
    justifyContent: 'center',
  },
  scopeOn: {
    backgroundColor: color.chalk,
    borderColor: color.chalk,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  side: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    textAlign: 'center',
  },
  reel: {
    flexDirection: 'row',
    gap: 4,
  },
  reelThumb: {
    width: 40,
    height: 52,
    borderRadius: 4,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(242,240,236,0.4)',
  },
  done: {
    minHeight: 44,
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.chalk,
    justifyContent: 'center',
  },
  recordBtn: {
    width: 92,
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordInner: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: color.rec,
  },
  recordStop: {
    width: 32,
    height: 32,
    borderRadius: 7,
  },
  recordOff: {
    backgroundColor: color.rig,
  },
});

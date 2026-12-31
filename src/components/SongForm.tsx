import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Check, Music, Pause, Play, Upload } from '@/components/icons';
import { formatTime } from '@/engine/director';
import { quickPart, QUICK_SECONDS } from '@/engine/quickstart';
import { BEAT_FINDER, songFromImport, withScenes } from '@/engine/samples';
import { useApp } from '@/engine/store';
import type { Format, Song } from '@/engine/types';
import { whereSongsAre } from '@/lib/findSong';
import { haptic } from '@/lib/haptics';
import { useCall } from '@/live/call';
import { mapAgain } from '@/media/audio';
import { pickSong } from '@/media/pick';
import { useSongPreview } from '@/media/preview';
import { color, radius, space } from '@/theme/tokens';

import { AskForSong, type SongAsk } from './AskForSong';
import { Button } from './Button';
import { Chips } from './Chips';
import { Press } from './Press';
import { SectionTitle } from './Screen';
import { StageGlyph } from './StageGlyph';
import { T } from './T';
import { showToast } from './Toast';

/** Getting the song out of a video happens in the browser. */
const canUseVideo = Platform.OS === 'web';

export interface SongChoice {
  song?: Song;
  formats: Format[];
  /** Where the video starts in the song, in seconds, when the artist picked it. Left out, it's the strongest part. */
  from?: number;
}

interface Props {
  value: SongChoice;
  onChange: (v: SongChoice) => void;
  /** How long the video will be. */
  seconds?: number;
  /** The lengths it can be, when there's a choice. */
  lengths?: readonly number[];
  onSeconds?: (seconds: number) => void;
  /** Until there's a song, the page is this: the director asking for it, and the one button. */
  ask?: SongAsk;
  /** The song's in and there's nothing more to ask about it: the page goes straight on. False when it couldn't. */
  onSong?: (song: Song) => boolean | void;
  /** The part's picked on a video that's already going: this goes where hearing the song would. */
  part?: ReactNode;
  /** Right in the tap that brings the song, before anything's picked or read. */
  onTap?: () => void;
}

/** Stage 1: the track. Where it gets posted is picked at export. The video is laid out in scenes by time, not by verse and hook. */
export function SongForm({ value, onChange, seconds = QUICK_SECONDS, lengths, onSeconds, ask, onSong, part, onTap }: Props) {
  const [busy, setBusy] = useState(false);
  /** What's being read right now, by name. It stays up until the page it's for is there. */
  const [listening, setListening] = useState<string | undefined>();
  /** The song the artist just picked here: it plays as soon as it's loaded. */
  const [fresh, setFresh] = useState<string | undefined>();
  /** They went looking for it and came back without it. */
  const [lost, setLost] = useState(false);
  const song = value.song;
  // Songs from earlier videos, newest first. No demo beats: this is for your own music.
  const projects = useApp((st) => st.projects);
  const order = useApp((st) => st.order);
  const recent = recentSongs(order.map((id) => projects[id]).filter(Boolean).map((pr) => pr.song));
  const imported = song?.source === 'import' ? song : undefined;

  /** It's in. Either the page goes on with it, or it's theirs to look at here. */
  const has = (next: Song) => {
    if (onSong) {
      if (onSong(next) === false) setListening(undefined);
      return;
    }
    setListening(undefined);
    setFresh(next.audioId);
    onChange({ ...value, song: next, from: undefined });
  };

  const upload = async (inVideo = false) => {
    if (busy) return;
    onTap?.();
    try {
      // Only once there's a file: a browser doesn't always say when somebody backs out of picking one.
      const picked = await pickSong((name) => {
        setBusy(true);
        setListening(name.replace(/\.[a-z0-9]+$/i, ''));
      }, { inVideo });
      if (!picked) return setLost(true);
      if (picked.durationSec > 0 && picked.durationSec < 10) {
        showToast('That file is under 10 seconds. Pick the full song.');
        setListening(undefined);
        return;
      }
      const bpm = picked.bpm > 0 ? picked.bpm : 120;
      // No guessing at verses and hooks: the director lays the video out in scenes on the beat.
      haptic.success();
      has(withScenes(songFromImport({ ...picked, bpm, sections: [] }, true)));
    } catch {
      setListening(undefined);
      showToast(inVideo ? "There's no song to hear in that video. Try another one." : 'That file could not be read. Try an MP3, WAV or M4A.');
    } finally {
      setBusy(false);
    }
  };

  /** One from an earlier video. Mapped before the beat finder got better, it's mapped again first. */
  const again = async (r: Song) => {
    if (busy) return;
    onTap?.();
    haptic.select();
    let next = r;
    if ((r.mappedBy ?? 1) < BEAT_FINDER) {
      setBusy(true);
      setListening(r.title);
      const beat = await mapAgain(r).catch(() => undefined);
      if (beat) next = { ...r, ...beat, mappedBy: BEAT_FINDER };
      setBusy(false);
    }
    has(withScenes({ ...next, sections: [] }, undefined));
  };

  const earlier = recent.length ? (
    <>
      <T v="micro" c="ash" style={styles.or}>
        Recent songs
      </T>
      {recent.map((r) => {
        const selected = song?.source === 'import' && song.audioId === r.audioId;
        return (
          <Press
            key={r.audioId ?? r.id}
            onPress={() => void again(r)}
            disabled={busy}
            scaleTo={0.99}
            style={[styles.option, selected && styles.selected]}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${r.title}, ${formatTime(r.durationSec)}`}>
            <Music size={20} color={selected ? color.chalk : color.smoke} />
            <View style={styles.flex}>
              <T v="callout" numberOfLines={1}>
                {r.title}
              </T>
              <T v="caption" c="smoke">{`${formatTime(r.durationSec)} long`}</T>
            </View>
            {selected ? <Check size={20} color={color.chalk} /> : null}
          </Press>
        );
      })}
    </>
  ) : null;

  if (ask && (!song || onSong)) {
    const reading = listening !== undefined;
    return (
      <View style={styles.wrap}>
        <AskForSong {...ask} short={(ask.short || lost || recent.length > 0) && !reading} listening={listening} />
        {/* Being read, there's nothing to press: it goes on by itself. */}
        <View style={[styles.block, reading && styles.gone]} pointerEvents={reading ? 'none' : 'auto'} accessibilityElementsHidden={reading} importantForAccessibility={reading ? 'no-hide-descendants' : 'auto'}>
          <Button label="Upload a song" icon={Upload} disabled={busy} onPress={() => void upload()} />
          {/* Only for somebody who looked and didn't find it: until then it's one more thing to read. */}
          {lost ? (
            <>
              <T v="callout" style={styles.kinds} accessibilityLiveRegion="polite">
                {whereSongsAre(typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? ''))}
              </T>
              {canUseVideo ? <Button label="Use a video that has it" variant="quiet" disabled={busy} onPress={() => void upload(true)} /> : null}
            </>
          ) : (
            <T v="caption" c="smoke" style={styles.kinds}>
              {ask.under ?? 'MP3, WAV or M4A'}
            </T>
          )}
        </View>
        {recent.length && !reading ? <View style={styles.block}>{earlier}</View> : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.block}>
        <SectionTitle detail="Your master track. The finished video uses this audio, never the phone mic.">Song</SectionTitle>
        <Press onPress={() => void upload()} scaleTo={0.99} style={[styles.upload, imported && styles.selected]} accessibilityLabel={imported ? 'Upload a different song' : 'Upload a song'}>
          {busy ? <StageGlyph status="working" size={20} /> : <Upload size={20} color={color.chalk} />}
          <View style={styles.flex}>
            <T v="callout" numberOfLines={1}>
              {busy ? 'Reading your track' : imported ? imported.title : 'Upload a song'}
            </T>
            <T v="caption" c="smoke">
              {busy ? 'Listening to your track' : imported ? `${formatTime(imported.durationSec)} long. Tap to pick another.` : 'MP3, WAV or M4A'}
            </T>
          </View>
          {imported && !busy ? <Check size={20} color={color.chalk} /> : null}
        </Press>

        {earlier}
      </View>

      {song && part ? <View style={styles.mapped}>{part}</View> : song ? (
        <View style={styles.mapped}>
          <Listen song={song} autoplay={!!song.audioId && song.audioId === fresh} seconds={seconds} from={value.from} onFrom={(from) => onChange({ ...value, from })} />
          {lengths && onSeconds ? <Chips label="How long" value={seconds} onChange={onSeconds} options={lengths.map((n) => ({ value: n, label: `${n} seconds` }))} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The part of the song the video will be, to hear before anything's planned: it's lit on the bar, it's
 * what plays, and it stops where the video would. Drag anywhere else and "Start here" moves it.
 */
function Listen({ song, autoplay, seconds, from, onFrom }: { song: Song; autoplay?: boolean; seconds: number; from?: number; onFrom: (from: number | undefined) => void }) {
  const part = quickPart(song, from, seconds);
  const whole = part.end - part.start >= song.durationSec - 0.1;
  /** They went looking around the song, so it plays on past the part. */
  const [roaming, setRoaming] = useState(false);
  const preview = useSongPreview(song, { stopAt: roaming ? undefined : part.end });
  const onCall = useCall((s) => s.status === 'live' || s.status === 'connecting');
  // A song just picked plays straight away from the part the video uses, so the artist hears they picked
  // the right one. Not over a call: the director's talking.
  const started = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!autoplay || !preview.ready || started.current === song.audioId) return;
    started.current = song.audioId;
    if (!onCall) preview.play(quickPart(song, undefined, seconds).start);
  }, [autoplay, onCall, preview, seconds, song]);
  const duration = Math.max(0.001, song.durationSec);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | undefined>();
  const shown = drag ?? preview.time;
  const inPart = shown >= part.start - 0.1 && shown < part.end - 0.2;
  const toggle = () => {
    haptic.select();
    if (preview.playing) preview.pause();
    else if (roaming) preview.play(preview.time >= duration - 0.2 ? 0 : undefined);
    else preview.play(inPart ? undefined : part.start);
  };
  const pickStart = (at: number | undefined) => {
    haptic.success();
    setRoaming(false);
    onFrom(at);
    preview.play(quickPart(song, at, seconds).start);
  };
  // Worth offering once they're somewhere that would change it.
  const here = quickPart(song, shown, seconds);
  const canStart = !whole && roaming && Math.abs(here.start - part.start) > 0.75;
  const timeAt = (e: GestureResponderEvent) => Math.max(0, Math.min(duration, (e.nativeEvent.locationX / Math.max(1, width)) * duration));
  const nudge = (by: number) => {
    setRoaming(true);
    preview.seek(Math.max(0, Math.min(duration - 0.5, preview.time + by)));
  };
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / duration) * 100))}%` as const;
  return (
    <View style={styles.listen}>
      <Press onPress={toggle} disabled={!preview.ready} style={[styles.play, !preview.ready && styles.playOff]} accessibilityLabel={preview.playing ? 'Pause the song' : 'Play the song'}>
        {preview.playing ? <Pause size={18} color={color.stage} /> : <Play size={18} color={color.stage} />}
      </Press>
      <View style={styles.flex}>
        <View
          style={styles.scrub}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => preview.ready}
          onMoveShouldSetResponder={() => preview.ready}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            setRoaming(true);
            setDrag(timeAt(e));
          }}
          onResponderMove={(e) => setDrag(timeAt(e))}
          onResponderRelease={(e) => {
            preview.seek(timeAt(e));
            setDrag(undefined);
          }}
          onResponderTerminate={() => setDrag(undefined)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Song position"
          accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(shown), text: formatTime(shown) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 10 : -10)}>
          <View style={styles.track} pointerEvents="none">
            {/* The part the video uses. */}
            <View style={[styles.part, { left: pct(part.start), width: pct(part.end - part.start) }]} />
          </View>
          <View style={[styles.knob, { left: pct(shown) }]} pointerEvents="none" />
        </View>
        <T v="caption" c="smoke" style={styles.tabular}>
          {`${formatTime(shown)} / ${formatTime(duration)}`}
        </T>
      </View>
      {whole ? null : (
        <View style={styles.partRow}>
          <View style={styles.flex}>
            <T v="callout" style={styles.tabular}>{`${from === undefined ? 'Strongest part' : 'My pick'}: ${formatTime(part.start)} to ${formatTime(part.end)}`}</T>
            <T v="caption" c="smoke">
              {canStart ? `Or make it ${formatTime(here.start)} to ${formatTime(here.end)}.` : from === undefined ? `Your video is these ${seconds} seconds. Drag to find another part.` : 'Your video starts where you said.'}
            </T>
          </View>
          {canStart ? (
            <Press onPress={() => pickStart(shown)} style={styles.start} accessibilityLabel={`Start the video here, at ${formatTime(here.start)}`}>
              <T v="callout">Start here</T>
            </Press>
          ) : from !== undefined ? (
            <Press onPress={() => pickStart(undefined)} style={styles.start} accessibilityLabel="Go back to the strongest part">
              <T v="callout">Undo</T>
            </Press>
          ) : null}
        </View>
      )}
    </View>
  );
}

export function songChoiceReady(v: SongChoice): v is Required<SongChoice> {
  return !!v.song && v.formats.length > 0;
}

const styles = StyleSheet.create({
  wrap: {
    gap: space.xl,
  },
  block: {
    gap: space.s,
  },
  kinds: {
    textAlign: 'center',
  },
  gone: {
    opacity: 0,
  },
  flex: {
    flex: 1,
    gap: 2,
  },
  upload: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.hairlineStrong,
  },
  mapped: {
    gap: space.s,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  listen: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.m,
  },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.chalk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playOff: {
    opacity: 0.4,
  },
  scrub: {
    height: 24,
    justifyContent: 'center',
  },
  knob: {
    position: 'absolute',
    width: 14,
    height: 14,
    marginLeft: -7,
    top: 5,
    borderRadius: 7,
    backgroundColor: color.chalk,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: color.flat,
    overflow: 'hidden',
  },
  part: {
    position: 'absolute',
    top: 0,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.smoke,
  },
  partRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  start: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  link: {
    minHeight: 32,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  or: {
    marginTop: space.s,
  },
  option: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  selected: {
    borderStyle: 'solid',
    borderColor: color.chalk,
  },
  formats: {
    flexDirection: 'row',
    gap: space.m,
  },
  format: {
    flex: 1,
    minHeight: 112,
    padding: space.l,
    gap: 2,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  formatTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: space.s,
  },
  tapWrap: {
    gap: space.s,
  },
  tapRow: {
    flexDirection: 'row',
    gap: space.m,
    alignItems: 'stretch',
  },
  tapPad: {
    width: 120,
    height: 84,
    borderRadius: radius.m,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapUse: {
    flex: 1,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.chalk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapUseOff: {
    borderColor: color.hairline,
  },
});

function recentSongs(songs: (Song | undefined)[]): Song[] {
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const sg of songs) {
    if (!sg || sg.source !== 'import' || !sg.audioId || seen.has(sg.audioId)) continue;
    seen.add(sg.audioId);
    out.push(sg);
  }
  return out.slice(0, 5);
}

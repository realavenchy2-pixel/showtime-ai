import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChevronLeft, ChevronRight, Pause, Play } from '@/components/icons';
import { choosePart, partOpen, SNIPPET_LENGTHS, snippetRange, videoLength, videoRange } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { smartSnippetStart } from '@/engine/production';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { videoLines } from '@/engine/words';
import { haptic } from '@/lib/haptics';
import { hearPart } from '@/lib/hear';
import { hushMic } from '@/live/call';
import { useSongPreview } from '@/media/preview';
import { color, radius, space } from '@/theme/tokens';

import { Chips } from './Chips';
import { Press } from './Press';
import { RangeBar } from './RangeBar';
import { T } from './T';
import { TimeRow } from './TimeRow';

/** One step of the arrows, for the last bit a thumb can't do. */
const NUDGE_SEC = 0.5;

/**
 * The part of the song the video is: how long, and where. The lit window slides under a thumb and it's saved the moment
 * it's let go, so there's nothing to press. On a call it's the same thing in less room.
 */
export function PartPick({ project, onCall }: { project: Project; onCall?: boolean }) {
  const apply = useApp((s) => s.apply);
  const song = project.song!;
  const saved = videoRange(project);
  /** Where it is under their thumb, until they let go. */
  const [drag, setDrag] = useState<{ start: number; end: number }>();
  const range = drag ?? saved;
  const kind = videoLength(project);
  const picked = !!project.partPicked;
  const open = partOpen(project);
  const preview = useSongPreview(song, { stopAt: range.end });
  const { playing } = preview;
  // On a call their mic goes off while the song's playing, or the director hears it as them talking.
  useEffect(() => {
    if (!onCall || !playing) return;
    hushMic(true);
    return () => hushMic(false);
  }, [onCall, playing]);

  // They picked it, so the words in it get listened to up close, once it's stopped moving.
  const { start: partAt, end: partTo } = saved;
  useEffect(() => {
    if (!picked || kind !== 'snippet') return;
    const later = setTimeout(() => hearPart(project.id), 700);
    return () => clearTimeout(later);
  }, [picked, kind, partAt, partTo, project.id]);
  const words = picked && kind === 'snippet' ? videoLines(project).map((l) => l.text) : [];
  const listening = project.partRead === 'reading';

  const long = range.end - range.start;
  const save = (length: 'snippet' | 'full', to: { start: number; end: number }) => {
    setDrag(undefined);
    apply(project.id, (p) => choosePart(p, length, to));
  };
  const near = SNIPPET_LENGTHS.find((n) => Math.abs(snippetRange(song, 0, n).end - long) < 0.05);
  // Said out loud it can be any length: that one gets a chip of its own.
  const own = kind === 'snippet' && near === undefined ? Math.round(long) : undefined;
  const lengths = [...SNIPPET_LENGTHS, ...(own ? [own] : [])].filter((n) => n < song.durationSec - 1).sort((a, b) => a - b);
  const pickLength = (v: string) => {
    haptic.select();
    preview.pause();
    if (v === 'full') return save('full', { start: 0, end: song.durationSec });
    const n = Number(v);
    save('snippet', n === own ? range : snippetRange(song, picked && kind === 'snippet' ? range.start : smartSnippetStart(song, n), n));
  };
  const to = (start: number) => {
    const at = Math.max(0, Math.min(song.durationSec - long, start));
    if (kind === 'snippet') save('snippet', { start: at, end: at + long });
    else save('full', { start: Math.min(Math.max(0, start), range.end - 5), end: range.end });
  };
  const play = () => {
    haptic.select();
    if (playing) preview.pause();
    else preview.play(preview.time > range.start + 0.05 && preview.time < range.end - 0.3 ? undefined : range.start);
  };

  return (
    <View style={styles.wrap}>
      {open ? (
        <Chips<string>
          label="How long"
          value={kind === 'full' ? (picked ? 'full' : undefined) : String(own ?? near)}
          onChange={pickLength}
          options={[...lengths.map((n) => ({ value: String(n), label: onCall ? `${n}s` : `${n} seconds` })), { value: 'full', label: 'Full song' }]}
        />
      ) : null}
      <View pointerEvents={open ? 'auto' : 'none'} style={!open && styles.off}>
        <RangeBar
          song={song}
          range={range}
          mode={kind === 'full' ? 'trim' : 'window'}
          playhead={playing ? preview.time : undefined}
          onChange={(r) => {
            if (playing) preview.pause();
            setDrag(r);
          }}
          onEnd={() => {
            if (!drag) return;
            haptic.select();
            save(kind, drag);
          }}
        />
      </View>
      <View style={styles.row}>
        <Press onPress={play} disabled={!preview.ready} style={[styles.play, !preview.ready && styles.off]} accessibilityLabel={playing ? 'Pause' : 'Play this part'}>
          {playing ? <Pause size={18} color={color.stage} /> : <Play size={18} color={color.stage} />}
        </Press>
        <View style={styles.flex}>
          <T v="callout" style={styles.tabular}>{`${formatTime(range.start)} to ${formatTime(range.end)}`}</T>
          <T v="caption" c="smoke">
            {!open ? 'You shot this part. Another part is another video.' : kind === 'full' ? 'Drag either end to trim it.' : 'Slide it, or say where it starts.'}
          </T>
        </View>
        {open && kind === 'snippet' ? (
          <>
            <Press onPress={() => to(range.start - NUDGE_SEC)} style={styles.step} accessibilityLabel="A little earlier">
              <ChevronLeft size={20} color={color.chalk} />
            </Press>
            <Press onPress={() => to(range.start + NUDGE_SEC)} style={styles.step} accessibilityLabel="A little later">
              <ChevronRight size={20} color={color.chalk} />
            </Press>
          </>
        ) : null}
      </View>
      {picked && kind === 'snippet' && (listening || words.length) ? (
        <T v="caption" c="smoke" numberOfLines={onCall ? 2 : 6}>
          {listening ? "I'm listening to the words in this part" : words.join(' / ')}
        </T>
      ) : null}
      {open && !onCall ? <TimeRow label="Starts at" value={range.start} onChange={to} trailing="or type it, like 1:05" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  flex: { flex: 1, minWidth: 0 },
  off: { opacity: 0.5 },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.chalk, alignItems: 'center', justifyContent: 'center' },
  step: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
});

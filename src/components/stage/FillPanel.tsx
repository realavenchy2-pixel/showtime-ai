import { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, TextInput, View } from 'react-native';

import { Minus, Plus, X } from '@/components/icons';
import { videoRange } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { addFill, addFills, allTheWay, FILL_MAX_SEC, removeFill } from '@/engine/fill';
import { isOneTake } from '@/engine/formats';
import { scenesOf } from '@/engine/production';
import { useApp } from '@/engine/store';
import type { Fill, Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { dropStalled, fillSupported, makeFills, stillAt } from '@/live/fill';
import { aspectOf, previewFormat } from '@/media/composition';
import { prepareExportAudio } from '@/media/exporter';
import { color, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { Press } from '../Press';
import { T } from '../T';

const LENGTHS = [3, 5, 10] as const;
/** The longest one that's changed from start to finish: six passes. */
const WHOLE_MAX_SEC = 60;
const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** The box around the picked cells of a 3 by 3 grid. */
function boxOf(cells: number[]): Fill['box'] | undefined {
  if (cells.length === 0) return undefined;
  const cols = cells.map((c) => c % 3);
  const rows = cells.map((c) => Math.floor(c / 3));
  const x = Math.min(...cols);
  const y = Math.min(...rows);
  return {
    x: x / 3,
    y: y / 3,
    w: (Math.max(...cols) - x + 1) / 3,
    h: (Math.max(...rows) - y + 1) / 3,
  };
}

function inBox(cell: number, box: Fill['box'] | undefined): boolean {
  if (!box) return false;
  const cx = (cell % 3) / 3 + 1 / 6;
  const cy = Math.floor(cell / 3) / 3 + 1 / 6;
  return cx > box.x && cx < box.x + box.w && cy > box.y && cy < box.y + box.h;
}

/**
 * Change any part: pick a moment, tap the part of the frame to change, say what goes there.
 * Only that part is redrawn; the rest of the shot stays as it is.
 */
export function FillPanel({ project, start: said = '', only, onMade }: { project: Project; /** What goes there, when it's been said already. */ start?: string; /** Just this one: the changes made so far aren't listed. */ only?: boolean; onMade?: (fillIds: string[]) => void }) {
  const apply = useApp((s) => s.apply);
  const range = videoRange(project);
  const scenes = scenesOf(project);
  const [start, setStart] = useState(() => Math.round(scenes[0]?.section.start ?? range.start));
  // One take that never cuts away: the same spot can be changed from start to finish.
  const whole = isOneTake(project) && range.end - range.start <= WHOLE_MAX_SEC ? allTheWay(project) : [];
  const [length, setLength] = useState<(typeof LENGTHS)[number] | 0>(said && whole.length ? 0 : 5);
  const [cells, setCells] = useState<number[]>([]);
  const [prompt, setPrompt] = useState(said);
  const [still, setStill] = useState<string | undefined>();
  const box = useMemo(() => boxOf(cells), [cells]);
  const live = fillSupported(project);
  const aspect = aspectOf(previewFormat(project));
  const fills = project.fills ?? [];
  const lastStart = Math.max(range.start, Math.floor(range.end - 1));
  const moment = Math.min(lastStart, Math.max(range.start, start));

  useEffect(() => {
    let gone = false;
    const timer = setTimeout(() => {
      void stillAt(project, moment + 0.2).then((s) => !gone && setStill(s));
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
    // A new still only when the moment moves, not on every project change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moment, project.id]);

  // Nothing says "making" that isn't being made.
  useEffect(() => dropStalled(project.id), [project.id]);

  const toggle = (cell: number) => {
    haptic.select();
    setCells((xs) => (xs.includes(cell) ? xs.filter((c) => c !== cell) : [...xs, cell]));
  };

  const go = () => {
    if (!box || !prompt.trim()) return;
    // The song player starts inside this tap, so a phone lets it play while the stretch renders.
    const audio = prepareExportAudio(project.song);
    let made: string[] = [];
    apply(project.id, (p) => {
      const next = length ? addFill(p, { start: moment, end: moment + length, box, prompt }) : addFills(p, { spans: allTheWay(p), box, prompt });
      made = (next.fills ?? []).filter((f) => !p.fills?.some((o) => o.id === f.id)).map((f) => f.id);
      return next;
    });
    if (made.length) {
      onMade?.(made);
      void makeFills(project.id, made, audio);
    }
    setPrompt('');
    setCells([]);
  };

  return (
    <View style={styles.wrap}>
      {live ? null : (
        <T v="caption" c="smoke">
          Changing part of the video runs on the web app with the studio server connected.
        </T>
      )}

      <View style={styles.row}>
        <T v="caption" c="smoke">
          {length ? 'Starts at' : 'Showing you'}
        </T>
        <Press onPress={() => setStart(Math.max(range.start, moment - 1))} style={styles.step} accessibilityLabel="One second earlier">
          <Minus size={16} color={color.chalk} />
        </Press>
        <T v="callout">{formatTime(moment)}</T>
        <Press onPress={() => setStart(Math.min(lastStart, moment + 1))} style={styles.step} accessibilityLabel="One second later">
          <Plus size={16} color={color.chalk} />
        </Press>
      </View>
      {scenes.length > 1 ? (
        <Chips
          label="Jump to a scene"
          value={scenes.find((s) => Math.round(s.section.start) === moment)?.index ?? -1}
          onChange={(v) => setStart(Math.round(scenes[v].section.start))}
          options={scenes.map((s) => ({
            value: s.index,
            label: `Scene ${s.index + 1}`,
          }))}
        />
      ) : null}
      <Chips label="How long" value={length} onChange={(v) => setLength(v as (typeof LENGTHS)[number] | 0)} options={[...(whole.length ? [{ value: 0, label: 'All the way through' }] : []), ...LENGTHS.map((n) => ({ value: n as number, label: `${n} seconds` }))]} />

      <T v="caption" c="smoke">
        {length ? `Tap the part to change. Up to ${FILL_MAX_SEC} seconds at a time.` : 'Tap the part to change. It works when that part stays in about the same spot the whole way.'}
      </T>
      {/* The same shape the change is rendered in, so the box lands where it was marked. */}
      <View style={[styles.frame, aspect < 1 ? { height: 420, alignSelf: 'center' } : { width: '100%' }, { aspectRatio: aspect }]}>
        {still ? <Image source={{ uri: still }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
        <View style={styles.grid} accessibilityRole="none">
          {CELLS.map((cell) => {
            const on = inBox(cell, box);
            return (
              <Press
                key={cell}
                onPress={() => toggle(cell)}
                scaleTo={0.99}
                style={[styles.cell, on ? styles.cellOn : box ? styles.cellDim : null]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: cells.includes(cell) }}
                accessibilityLabel={`${['Top', 'Middle', 'Bottom'][Math.floor(cell / 3)]} ${['left', 'center', 'right'][cell % 3]}`}
              />
            );
          })}
        </View>
      </View>

      <TextInput
        value={prompt}
        onChangeText={setPrompt}
        placeholder="What goes there: a black Lambo, smoke, nothing at all"
        placeholderTextColor={color.ash}
        style={styles.input}
        accessibilityLabel="What goes in the box"
      />
      <Button label={box ? (length ? `Change ${formatTime(moment)} to ${formatTime(Math.min(range.end, moment + length))}` : 'Change it all the way through') : 'Tap the part to change'} onPress={go} disabled={!live || !box || !prompt.trim()} />

      {fills.length && !only ? (
        <View style={styles.list}>
          {fills.map((f) => (
            <View key={f.id} style={styles.item}>
              <View style={styles.flex}>
                <T v="callout" numberOfLines={1}>
                  {formatTime(f.start)} to {formatTime(f.end)}: {f.prompt}
                </T>
                <T v="caption" c={f.state === 'failed' ? 'smoke' : 'ash'}>
                  {f.state === 'making' ? 'Making the change' : f.state === 'ready' ? (project.versions?.length ? 'In. Export again to get it in the video.' : "It's in") : `Didn't work: ${f.error ?? 'try again'}`}
                </T>
              </View>
              {f.state === 'making' ? null : (
                <Press onPress={() => apply(project.id, (p) => removeFill(p, f.id))} hitSlop={8} accessibilityLabel={`Remove the change at ${formatTime(f.start)}`}>
                  <X size={18} color={color.smoke} />
                </Press>
              )}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: space.m,
    paddingHorizontal: space.l,
    paddingBottom: space.l,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  step: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  frame: {
    maxWidth: '100%',
    borderRadius: radius.m,
    overflow: 'hidden',
    backgroundColor: color.flat,
  },
  grid: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '33.333%',
    height: '33.333%',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairlineStrong,
  },
  cellOn: {
    borderWidth: 2,
    borderColor: color.chalk,
  },
  // Outside the box dims, so the part being changed stands out.
  cellDim: {
    backgroundColor: color.scrim,
  },
  input: {
    ...type.body,
    color: color.chalk,
    minHeight: 48,
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  list: {
    gap: space.s,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
});

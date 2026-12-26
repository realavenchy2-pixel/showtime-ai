import { type ComponentRef, memo, useEffect, useMemo, useRef, useState } from 'react';
import { type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { formatTime } from '@/engine/director';
import { barSec } from '@/engine/samples';
import type { Song } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { T } from '../T';

/** The start line sits here, as a share of the width, and the take fills this much of it. */
const LEAD = 0.18;
const SPAN = 0.6;
/** The scene names, the waveform and the times each get their own strip, so nothing's written over the bars. */
const TOP = 16;
const WAVE = 52;
const FOOT = 14;
const HEIGHT = TOP + WAVE + FOOT;
/** Pixels per second at the closest zoom: any closer and there's nothing more to see. */
const MAX_ZOOM = 24;
/** One drawing never gets wider than this many seconds, so long songs stay light. */
const CHUNK_SEC = 20;
/** Holding a bar at the edge keeps moving it this often. */
const HOLD_MS = 110;
const EDGE = 16;

// The browser would take a sideways drag on a bar for scrolling the page or the song.
const grabStyle = (Platform.OS === 'web' ? { touchAction: 'none', cursor: 'ew-resize' } : {}) as ViewStyle;

export interface SliderScene {
  label: string;
  start: number;
  end: number;
  /** The scene this take is for. */
  on: boolean;
}

interface Props {
  song: Song;
  /** Loudness over the whole song, evenly spaced. */
  peaks?: number[];
  from: number;
  to: number;
  /** Where the take would stop if it started at `t`: the end bar follows while the song slides. */
  endOf: (t: number) => number;
  /** The latest it can start. */
  latest: number;
  /** Song time under the playhead. */
  at: number;
  /** The song is playing, for listening or for a take. */
  rolling: boolean;
  recording: boolean;
  /** The artist can move things. */
  enabled: boolean;
  scenes: SliderScene[];
  /** Sliding: the song time under the start line. */
  onSlide: (t: number) => void;
  /** Let go: start here. Returns the start as it's used, on the beat. */
  onStart: (t: number) => number;
  onTrimStart: (t: number) => void;
  onTrimEnd: (t: number) => void;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, n));

/** Bars of the waveform between two song times, as one path. */
function wave(peaks: number[], duration: number, from: number, to: number, zoom: number, height: number): string {
  const step = 3;
  const count = Math.max(1, Math.floor(((to - from) * zoom) / step));
  let d = '';
  for (let i = 0; i < count; i++) {
    const a = ((from + (i * step) / zoom) / duration) * peaks.length;
    const b = ((from + ((i + 1) * step) / zoom) / duration) * peaks.length;
    let p = 0;
    if (b - a >= 1) for (let k = Math.floor(a); k < Math.min(peaks.length, b); k++) p = Math.max(p, peaks[k]);
    else {
      // Between two measured points the line goes straight from one to the other.
      const at = clamp(a - 0.5, 0, peaks.length - 1);
      const k = Math.floor(at);
      p = peaks[k] + ((peaks[Math.min(peaks.length - 1, k + 1)] ?? peaks[k]) - peaks[k]) * (at - k);
    }
    const h = Math.max(2, p * height * 0.92);
    d += `M${i * step} ${((height - h) / 2).toFixed(1)}h2v${h.toFixed(1)}h-2z`;
  }
  return d;
}

const Wave = memo(function Wave({ peaks, duration, zoom, height }: { peaks: number[]; duration: number; zoom: number; height: number }) {
  const chunks = useMemo(() => {
    const out: { at: number; width: number; d: string }[] = [];
    for (let t = 0; t < duration - 0.01; t += CHUNK_SEC) {
      const end = Math.min(duration, t + CHUNK_SEC);
      out.push({ at: t * zoom, width: Math.max(1, (end - t) * zoom), d: wave(peaks, duration, t, end, zoom, height) });
    }
    return out;
  }, [peaks, duration, zoom, height]);
  return chunks.map((c) => (
    <View key={c.at} style={[styles.chunk, { left: c.at, width: c.width, height }]}>
      <Svg width={c.width} height={height}>
        <Path d={c.d} fill={color.chalk} opacity={0.72} />
      </Svg>
    </View>
  ));
});

interface BarProps {
  x: number;
  enabled: boolean;
  label: string;
  onGrab: (e: GestureResponderEvent) => void;
  onMove: (e: GestureResponderEvent) => void;
  onRelease: (e: GestureResponderEvent) => void;
  onLost: () => void;
}

/** One end of the take: a bar with room around it for a thumb. */
function Bar({ x, enabled, label, onGrab, onMove, onRelease, onLost }: BarProps) {
  return (
    <View
      style={[styles.grab, grabStyle, { left: x - 22 }, !enabled && styles.grabOff]}
      onStartShouldSetResponder={() => enabled}
      onMoveShouldSetResponder={() => enabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrab}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onLost}
      accessibilityLabel={label}>
      <View style={styles.bar} />
    </View>
  );
}

/** Seconds between time labels, so they never crowd. */
function labelStep(zoom: number): number {
  return [2, 5, 10, 15, 30, 60].find((s) => s * zoom >= 54) ?? 60;
}

/**
 * Pick the part of the song for a take. The song slides under the start line: wherever it stops is
 * where you come in. The two bars drag on their own to start later or run longer, and the small strip
 * underneath is the whole song, to jump anywhere in it.
 */
export function SongSlider({ song, peaks, from, to, endOf, latest, at, rolling, recording, enabled, scenes, onSlide, onStart, onTrimStart, onTrimEnd }: Props) {
  const duration = Math.max(1, song.durationSec);
  const [width, setWidth] = useState(0);
  /** Sliding: the song time under the start line right now. */
  const [slide, setSlide] = useState<number | undefined>();
  /** Dragging one bar. */
  const [trim, setTrim] = useState<{ edge: 'start' | 'end'; t: number } | undefined>();
  const scroller = useRef<ComponentRef<typeof ScrollView> | null>(null);
  /** Where the app itself is scrolling to, so that motion isn't read as the artist's finger. */
  const aim = useRef({ x: -1, until: 0 });
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef({ x: 0, t: 0, bar: 0, over: 0 });
  const hold = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const x0 = Math.round(width * LEAD);
  const zoom = width ? Math.min(MAX_ZOOM, (width * SPAN) / Math.max(1, to - from)) : 0;
  const start = slide ?? from;
  const end = slide !== undefined ? endOf(slide) : trim?.edge === 'end' ? trim.t : to;
  const startX = x0 + ((trim?.edge === 'start' ? trim.t : start) - start) * zoom;
  const endX = clamp(x0 + (end - start) * zoom, x0 + 6, width - 4);
  const headX = x0 + (at - start) * zoom;
  const marks = labelStep(zoom || 1);
  const bar = barSec(song.bpm);

  const scrollTo = (t: number, animated: boolean) => {
    const x = Math.max(0, t * zoom);
    aim.current = { x, until: Date.now() + (animated ? 600 : 120) };
    scroller.current?.scrollTo({ x, y: 0, animated });
  };

  // The view follows the take: a preset, a nudge or a bar moved it, or the zoom changed to fit it.
  const shown = useRef({ zoom: 0 });
  useEffect(() => {
    if (!zoom) return;
    const same = Math.abs(shown.current.zoom - zoom) < 0.01;
    shown.current.zoom = zoom;
    const x = Math.max(0, from * zoom);
    aim.current = { x, until: Date.now() + (same ? 600 : 120) };
    scroller.current?.scrollTo({ x, y: 0, animated: same });
  }, [from, zoom]);

  useEffect(
    () => () => {
      clearTimeout(settle.current);
      clearInterval(hold.current);
    },
    [],
  );

  // A mouse drags the song too, not only a finger or a trackpad.
  const laidOut = width > 0;
  useEffect(() => {
    if (Platform.OS !== 'web' || !laidOut || !enabled) return;
    const node = scroller.current?.getScrollableNode?.() as unknown as HTMLElement | undefined;
    if (!node?.addEventListener) return;
    let down: { x: number; left: number } | undefined;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      down = { x: e.clientX, left: node.scrollLeft };
      aim.current = { x: -1, until: 0 };
    };
    const onMove = (e: PointerEvent) => {
      if (down) node.scrollLeft = down.left - (e.clientX - down.x);
    };
    const onUp = () => {
      down = undefined;
    };
    node.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      node.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [laidOut, enabled]);

  const letGo = (t: number) => {
    setSlide(undefined);
    scrollTo(onStart(t), true);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!enabled || !zoom) return;
    const x = e.nativeEvent.contentOffset.x;
    const { x: target, until } = aim.current;
    if (target >= 0 && Date.now() < until) {
      if (Math.abs(x - target) < 1.5) aim.current = { x: -1, until: 0 };
      return;
    }
    const t = clamp(x / zoom, 0, latest);
    if (slide === undefined && Math.abs(t - from) * zoom < 1.5) return;
    setSlide(t);
    onSlide(t);
    // Wherever it stops is the start: no button to press.
    clearTimeout(settle.current);
    settle.current = setTimeout(() => letGo(t), 170);
  };

  // ---------- The bars ----------

  const stopHold = () => {
    clearInterval(hold.current);
    hold.current = undefined;
  };
  const edgeTime = (edge: 'start' | 'end', pageX: number) => {
    const d = drag.current;
    const t = d.t + (pageX - d.x) / zoom + d.over;
    return edge === 'end' ? clamp(t, from + 1, duration) : clamp(t, 0, Math.min(latest, to - 1));
  };
  const grab = (edge: 'start' | 'end', e: GestureResponderEvent) => {
    drag.current = { x: e.nativeEvent.pageX, t: edge === 'end' ? to : from, bar: edge === 'end' ? endX : startX, over: 0 };
    setTrim({ edge, t: drag.current.t });
  };
  const move = (edge: 'start' | 'end', e: GestureResponderEvent) => {
    const { pageX } = e.nativeEvent;
    const barX = drag.current.bar + (pageX - drag.current.x);
    setTrim({ edge, t: edgeTime(edge, pageX) });
    // Held at the edge, it keeps going: longer to the right, earlier to the left.
    const out = edge === 'end' ? barX > width - EDGE : barX < EDGE;
    if (!out) return stopHold();
    if (hold.current) return;
    const by = (edge === 'end' ? 1 : -1) * bar * 0.5;
    hold.current = setInterval(() => {
      drag.current.over += by;
      setTrim({ edge, t: edgeTime(edge, pageX) });
    }, HOLD_MS);
  };
  const release = (edge: 'start' | 'end', e: GestureResponderEvent) => {
    const t = edgeTime(edge, e.nativeEvent.pageX);
    stopHold();
    setTrim(undefined);
    if (edge === 'end') onTrimEnd(t);
    else onTrimStart(t);
  };
  const lost = () => {
    stopHold();
    setTrim(undefined);
  };

  // ---------- The whole song ----------

  const mapTime = (e: GestureResponderEvent) => clamp((e.nativeEvent.locationX / Math.max(1, width)) * duration, 0, latest);
  const mapMove = (e: GestureResponderEvent) => {
    const t = mapTime(e);
    setSlide(t);
    scrollTo(t, false);
    onSlide(t);
  };
  const pct = (t: number) => `${clamp((t / duration) * 100, 0, 100)}%` as const;
  const nudge = (by: number) => onStart(clamp(from + by, 0, latest));

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      <View style={styles.view}>
        <View style={styles.strip} pointerEvents="none" />
        {width && peaks?.length ? (
          <ScrollView
            ref={scroller}
            horizontal
            showsHorizontalScrollIndicator={false}
            scrollEnabled={enabled}
            bounces={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onContentSizeChange={() => slide === undefined && scrollTo(from, false)}
            style={StyleSheet.absoluteFill}
            contentContainerStyle={{ width: Math.max(width, latest * zoom + width), height: HEIGHT }}
            accessibilityRole="adjustable"
            accessibilityLabel={`The take starts at ${formatTime(from)} and stops at ${formatTime(to)}. Slide the song to start somewhere else.`}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? bar : -bar)}>
            <View style={[styles.song, { left: x0, width: duration * zoom }]} pointerEvents="none">
              {scenes.map((s) => (
                <View key={s.label} style={[styles.scene, { left: s.start * zoom, width: Math.max(0, (s.end - s.start) * zoom - 2) }]}>
                  <T v="micro" c={s.on ? 'chalk' : 'smoke'} numberOfLines={1} style={styles.sceneLabel}>
                    {s.label}
                  </T>
                </View>
              ))}
              <Wave peaks={peaks} duration={duration} zoom={zoom} height={WAVE} />
              {Array.from({ length: Math.floor(duration / marks) + 1 }, (_, i) => i * marks).map((t) => (
                <View key={t} style={[styles.mark, { left: t * zoom }]}>
                  <T v="micro" c="smoke" style={styles.tabular}>
                    {formatTime(t)}
                  </T>
                </View>
              ))}
            </View>
          </ScrollView>
        ) : null}

        {width ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            {/* Outside the take is dimmed: what's bright is what you perform. */}
            <View style={[styles.dim, { left: 0, width: Math.max(0, startX) }]} pointerEvents="none" />
            <View style={[styles.dim, { left: endX, right: 0 }]} pointerEvents="none" />
            <View style={[styles.frame, { left: startX, width: Math.max(4, endX - startX) }]} pointerEvents="none" />
            {rolling && headX > x0 ? <View style={[styles.played, recording && styles.recorded, { left: x0, width: clamp(headX - x0, 0, width - x0) }]} pointerEvents="none" /> : null}
            {rolling && headX >= x0 - 1 && headX < width ? <View style={[styles.head, { left: headX }]} pointerEvents="none" /> : null}
            <Bar x={startX} enabled={enabled} label={`Start bar, ${formatTime(from)}. Drag to start earlier or later.`} onGrab={(e) => grab('start', e)} onMove={(e) => move('start', e)} onRelease={(e) => release('start', e)} onLost={lost} />
            <Bar x={endX} enabled={enabled} label={`End bar, ${formatTime(to)}. Drag to stop earlier or later.`} onGrab={(e) => grab('end', e)} onMove={(e) => move('end', e)} onRelease={(e) => release('end', e)} onLost={lost} />
            {trim ? (
              <View style={[styles.bubble, { left: clamp((trim.edge === 'end' ? endX : startX) - 24, 0, width - 48) }]} pointerEvents="none">
                <T v="micro" c="stage" style={styles.tabular}>
                  {formatTime(trim.t)}
                </T>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View
        style={[styles.map, grabStyle]}
        onStartShouldSetResponder={() => enabled}
        onMoveShouldSetResponder={() => enabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={mapMove}
        onResponderMove={mapMove}
        onResponderRelease={(e) => letGo(mapTime(e))}
        onResponderTerminate={() => setSlide(undefined)}
        accessibilityLabel="The whole song. Tap anywhere to start there.">
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {width && peaks?.length ? (
            <Svg width={width} height={18}>
              <Path d={wave(peaks, duration, 0, duration, width / duration, 18)} fill={color.chalk} opacity={0.4} />
            </Svg>
          ) : null}
          <View style={[styles.mapPart, { left: pct(start), width: `${clamp(((end - start) / duration) * 100, 0.8, 100)}%` }]} />
          {rolling ? <View style={[styles.mapHead, { left: pct(at) }]} /> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  view: { height: HEIGHT, overflow: 'hidden' },
  strip: { position: 'absolute', left: 0, right: 0, top: TOP, bottom: FOOT, borderRadius: radius.s, backgroundColor: 'rgba(242,240,236,0.08)' },
  song: { position: 'absolute', top: 0, bottom: 0 },
  chunk: { position: 'absolute', top: TOP },
  scene: { position: 'absolute', top: 0, height: TOP, overflow: 'hidden', borderLeftWidth: 1, borderLeftColor: 'rgba(242,240,236,0.45)', paddingLeft: 5 },
  sceneLabel: { fontSize: 10, lineHeight: TOP - 2, letterSpacing: 0.4 },
  mark: { position: 'absolute', bottom: 0, height: FOOT, justifyContent: 'center', paddingLeft: 3, borderLeftWidth: 1, borderLeftColor: 'rgba(242,240,236,0.25)' },
  dim: { position: 'absolute', top: TOP, bottom: FOOT, backgroundColor: 'rgba(0,0,0,0.55)' },
  frame: { position: 'absolute', top: TOP, bottom: FOOT, borderTopWidth: 2, borderBottomWidth: 2, borderColor: color.chalk },
  played: { position: 'absolute', top: TOP + 2, bottom: FOOT + 2, backgroundColor: 'rgba(242,240,236,0.2)' },
  // REC red only while the camera rolls.
  recorded: { backgroundColor: 'rgba(255,71,87,0.34)' },
  head: { position: 'absolute', top: TOP, bottom: FOOT, width: 2, marginLeft: -1, backgroundColor: color.chalk },
  grab: { position: 'absolute', top: TOP, bottom: FOOT, width: 44, alignItems: 'center', justifyContent: 'center' },
  grabOff: { opacity: 0.5 },
  bar: { width: 8, height: '100%', borderRadius: 4, backgroundColor: color.chalk },
  bubble: { position: 'absolute', top: TOP + 4, width: 48, alignItems: 'center', paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.chalk },
  map: { height: 18, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(242,240,236,0.06)' },
  mapPart: { position: 'absolute', top: 0, bottom: 0, borderWidth: 1.5, borderColor: color.chalk, borderRadius: 3, backgroundColor: 'rgba(242,240,236,0.14)' },
  mapHead: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: color.chalk },
  tabular: { fontVariant: ['tabular-nums'], fontSize: 10, lineHeight: FOOT - 1, letterSpacing: 0.2, paddingHorizontal: space.xs / 2 },
});

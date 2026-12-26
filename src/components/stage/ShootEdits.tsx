import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChevronDown, ChevronRight, Clapperboard, Download, Video, Zap, type LucideIcon } from '@/components/icons';
import { formatTime } from '@/engine/director';
import { droppedEdits, keepEdit, rawTitle, revealPlans } from '@/engine/edits';
import { useApp } from '@/engine/store';
import type { Project, Take } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { removeMedia, saveMedia } from '@/media/library';
import { canMakeClips, makeReveal } from '@/media/reveal';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { Frame } from '../Frame';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { showToast } from '../Toast';
import { Toggle } from '../Toggle';
import { SaveRaw } from './SaveRaw';
import { stageStyles } from './StageChrome';

/**
 * More out of the same shoot, the artist's own way: raw flashing into the finished video with the flashes and
 * the labels they want, and the raw takes themselves. What gets made joins the clips that are ready to post.
 */
export function ShootEdits({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const reveal = useMemo(() => revealPlans(project), [project]);
  const [can, setCan] = useState(false);
  const [open, setOpen] = useState<string>();
  const [style, setStyle] = useState<'one' | 'each'>('one');
  const [labels, setLabels] = useState(true);
  const [raw, setRaw] = useState<Take>();
  const [progress, setProgress] = useState<number>();
  const making = useRef<AbortController>(undefined);
  useEffect(() => {
    let on = true;
    void canMakeClips().then((yes) => on && setCan(yes));
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => () => making.current?.abort(), []);

  const busy = progress !== undefined;
  const takes = project.takes.filter((t) => t.mediaId);
  const plan = reveal[style] ?? reveal.one ?? reveal.each;
  if (project.isSample || !takes.length) return null;

  const flip = (id: string) => {
    haptic.select();
    setOpen((x) => (x === id ? undefined : id));
  };
  const seconds = (s: { start: number; end: number }) => `${Math.round(s.end - s.start)} sec`;

  const make = async () => {
    if (!plan) return;
    haptic.select();
    const stop = (making.current = new AbortController());
    setProgress(0);
    try {
      const { blob, extension, seconds: long } = await makeReveal(project, plan, { labels, signal: stop.signal, onProgress: (x) => !stop.signal.aborted && setProgress(x) });
      if (stop.signal.aborted) return;
      const mediaId = await saveMedia(blob, 'export');
      const before = useApp.getState().projects[project.id];
      apply(project.id, (p) => keepEdit(p, { kind: 'reveal', title: labels ? undefined : 'Raw to finished, clean', mediaId, extension, seconds: long }));
      const after = useApp.getState().projects[project.id];
      for (const id of droppedEdits(before, after)) void removeMedia(id);
      setOpen(undefined);
      haptic.success();
      showToast("It's up there with the others, ready to post");
    } catch (err) {
      if (!stop.signal.aborted) showToast((err as Error)?.message || "That one didn't come out. Try it again.");
    }
    if (!stop.signal.aborted) setProgress(undefined);
  };

  return (
    <View style={stageStyles.block}>
      <SectionTitle>Your way</SectionTitle>
      {can && plan ? (
        <Row icon={Zap} title="Raw to finished, your way" detail="Pick how many flashes, and take the labels off." open={open === 'reveal'} onPress={() => flip('reveal')}>
          {reveal.one && reveal.each ? (
            <Chips<'one' | 'each'>
              label="How many flashes"
              value={style}
              disabled={busy}
              onChange={setStyle}
              options={[
                { value: 'one', label: 'One flash', detail: `${seconds(reveal.one)}, on the hardest hit` },
                { value: 'each', label: 'Every scene', detail: `${seconds(reveal.each)}, ${reveal.each.raw.length} flashes` },
              ]}
            />
          ) : null}
          <View style={styles.toggle}>
            <View style={stageStyles.flex}>
              <T v="callout">Labels on it</T>
              <T v="caption" c="smoke">
                Raw, then Showtime AI and the web address. Turn it off for a clean one.
              </T>
            </View>
            <Toggle value={labels} onChange={setLabels} label="Labels on the clip" disabled={busy} />
          </View>
          <Button label={busy ? `Making it, ${Math.round(progress * 100)}%` : 'Make the clip'} variant="secondary" icon={busy ? undefined : Clapperboard} disabled={busy} onPress={() => void make()} />
        </Row>
      ) : null}
      {takes.length ? (
        <Row icon={Video} title="Raw takes" detail={`${takes.length === 1 ? 'Your take' : takes.length === 2 ? 'Both takes' : `All ${takes.length} takes`}, straight from the camera, with the song playing under ${takes.length === 1 ? 'it' : 'them'}.`} open={open === 'raw'} onPress={() => flip('raw')}>
          {takes.map((t) => (
            <Press key={t.id} onPress={() => setRaw(t)} scaleTo={0.99} style={styles.take} accessibilityLabel={`Save ${rawTitle(project, t)}`}>
              <View style={styles.thumb}>
                <Frame kind="room" thumb={t.thumb} relit={false} rounded={false} fill />
              </View>
              <View style={stageStyles.flex}>
                <T v="callout">{rawTitle(project, t).replace(/, raw$/, '')}</T>
                <T v="caption" c="smoke">
                  {formatTime(t.end - t.start)}
                </T>
              </View>
              <Download size={20} color={color.chalk} />
            </Press>
          ))}
        </Row>
      ) : null}
      {raw ? <SaveRaw project={project} take={raw} onClose={() => setRaw(undefined)} /> : null}
    </View>
  );
}

function Row({ icon: Icon, title, detail, open, onPress, children }: { icon: LucideIcon; title: string; detail: string; open: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Press onPress={onPress} scaleTo={0.99} style={styles.head} accessibilityLabel={`${title}. ${detail}`} accessibilityState={{ expanded: open }}>
        <Icon size={20} color={color.chalk} />
        <View style={stageStyles.flex}>
          <T v="callout">{title}</T>
          <T v="caption" c="smoke">
            {detail}
          </T>
        </View>
        {open ? <ChevronDown size={18} color={color.smoke} /> : <ChevronRight size={18} color={color.smoke} />}
      </Press>
      {open ? <View style={styles.inside}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingHorizontal: space.l, paddingVertical: space.m },
  inside: { gap: space.m, paddingHorizontal: space.l, paddingBottom: space.l },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  take: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 62 },
  thumb: { width: 40, height: 56, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
});

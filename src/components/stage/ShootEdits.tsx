import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChevronDown, ChevronRight, Clapperboard, Download, Film, Share2, Trash, Video, Zap, type LucideIcon } from '@/components/icons';
import { behindPlan } from '@/engine/behind';
import { formatTime } from '@/engine/director';
import { dropEdit, droppedEdits, editFileName, keepEdit, rawTitle, renameEdit, revealPlans } from '@/engine/edits';
import { useApp } from '@/engine/store';
import type { Project, SavedEdit, Take } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { makeBehind } from '@/media/behind';
import { mediaBlob, mediaUrl, removeMedia, saveMedia, saveToDevice } from '@/media/library';
import { canMakeClips, makeReveal, revealAspect } from '@/media/reveal';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { ClipPlayer } from '../director/ClipPlayer';
import { Frame } from '../Frame';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { showToast } from '../Toast';
import { Toggle } from '../Toggle';
import { SaveRaw } from './SaveRaw';
import { stageStyles } from './StageChrome';

type Made = { blob: Blob; extension: string; seconds: number };
type Making = (opts: { onProgress: (fraction: number) => void; signal: AbortSignal }) => Promise<Made>;

/**
 * More out of the same shoot: the raw takes, raw flashing into the finished video, and how it got shot.
 * Every clip that's made is kept here under a title of its own.
 */
export function ShootEdits({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const reveal = useMemo(() => revealPlans(project), [project]);
  const behind = useMemo(() => behindPlan(project), [project]);
  const [can, setCan] = useState(false);
  const [open, setOpen] = useState<string>();
  const [style, setStyle] = useState<'one' | 'each'>('one');
  const [labels, setLabels] = useState(true);
  const [raw, setRaw] = useState<Take>();
  const [busy, setBusy] = useState<{ kind: SavedEdit['kind']; progress: number }>();
  const making = useRef<AbortController>(undefined);
  useEffect(() => {
    let on = true;
    void canMakeClips().then((yes) => on && setCan(yes));
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => () => making.current?.abort(), []);

  const takes = project.takes.filter((t) => t.mediaId);
  const edits = (project.edits ?? []).slice().reverse();
  const plan = reveal[style] ?? reveal.one ?? reveal.each;
  if (project.isSample || (!takes.length && !edits.length)) return null;

  const flip = (id: string) => {
    haptic.select();
    setOpen((x) => (x === id ? undefined : id));
  };
  const seconds = (s: { start: number; end: number }) => `${Math.round(s.end - s.start)} sec`;

  const make = async (kind: SavedEdit['kind'], how: Making) => {
    haptic.select();
    const stop = (making.current = new AbortController());
    setBusy({ kind, progress: 0 });
    try {
      const { blob, extension, seconds: long } = await how({ signal: stop.signal, onProgress: (progress) => !stop.signal.aborted && setBusy({ kind, progress }) });
      if (stop.signal.aborted) return;
      const mediaId = await saveMedia(blob, 'export');
      const before = useApp.getState().projects[project.id];
      apply(project.id, (p) => keepEdit(p, { kind, mediaId, extension, seconds: long }));
      const after = useApp.getState().projects[project.id];
      for (const id of droppedEdits(before, after)) void removeMedia(id);
      setOpen(after?.edits?.at(-1)?.id);
      haptic.success();
    } catch (err) {
      if (!stop.signal.aborted) showToast((err as Error)?.message || "That one didn't come out. Try it again.");
    }
    if (!stop.signal.aborted) setBusy(undefined);
  };
  const button = (kind: SavedEdit['kind'], how: Making) => (
    <Button
      label={busy?.kind === kind ? `Making it, ${Math.round(busy.progress * 100)}%` : 'Make the clip'}
      variant="secondary"
      icon={busy?.kind === kind ? undefined : Clapperboard}
      disabled={!!busy}
      onPress={() => void make(kind, how)}
    />
  );

  return (
    <View style={stageStyles.block}>
      <SectionTitle detail="Made on this device out of what you already shot. Each one keeps the title you give it, and so does its file.">More from this shoot</SectionTitle>
      {edits.length ? (
        <T v="micro" c="ash">
          Already made
        </T>
      ) : null}
      {edits.map((edit) => (
        <Row key={edit.id} icon={Film} title={edit.title} detail={`${edit.kind === 'reveal' ? 'Raw, then finished' : 'You and your director'} · ${edit.seconds} sec · ${when(edit.at)}`} open={open === edit.id} onPress={() => flip(edit.id)}>
          <EditOpen project={project} edit={edit} />
        </Row>
      ))}
      {edits.length && (takes.length || (can && behind)) ? (
        <T v="micro" c="ash" style={styles.more}>
          Make another
        </T>
      ) : null}
      {can && plan ? (
        <Row icon={Zap} title="Raw to finished" detail="You as the camera saw you, a flash on the beat, and the finished scene. Made for showing people how it's done." open={open === 'reveal'} onPress={() => flip('reveal')}>
          {reveal.one && reveal.each ? (
            <Chips<'one' | 'each'>
              label="How many flashes"
              value={style}
              disabled={!!busy}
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
            <Toggle value={labels} onChange={setLabels} label="Labels on the clip" disabled={!!busy} />
          </View>
          {button('reveal', (opts) => makeReveal(project, plan, { ...opts, labels }))}
        </Row>
      ) : null}
      {can && behind ? (
        <Row icon={Clapperboard} title="How we shot it" detail={`${firstName(behind.call.name)} calling the take, then the shot. ${Math.round(behind.call.seconds + behind.end - behind.start)} seconds, upright.`} open={open === 'behind'} onPress={() => flip('behind')}>
          {button('behind', (opts) => makeBehind(project, behind, opts))}
          <T v="caption" c="ash">
            It says AI director on it.
          </T>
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

function when(at: number): string {
  try {
    return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/** One kept clip, open: watch it, name it, post it, or throw it out. */
function EditOpen({ project, edit }: { project: Project; edit: SavedEdit }) {
  const apply = useApp((s) => s.apply);
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    let on = true;
    void mediaUrl(edit.mediaId).then((u) => on && setUrl(u ?? null));
    return () => {
      on = false;
    };
  }, [edit.mediaId]);
  const save = async () => {
    const blob = await mediaBlob(edit.mediaId);
    if (!blob) return showToast('That clip is no longer on this device. Make it again to get it back.');
    const how = await saveToDevice(blob, editFileName(project, edit.title, edit.extension));
    if (how !== 'cancelled') showToast(how === 'shared' ? 'Sent' : 'Saved to your downloads');
  };
  return (
    <>
      {url ? <ClipPlayer url={url} aspect={edit.kind === 'behind' ? 9 / 16 : revealAspect(project)} /> : null}
      {url === null ? (
        <T v="caption" c="smoke">
          This clip is no longer on this device. Make it again to get it back.
        </T>
      ) : null}
      <TitleField value={edit.title} onChange={(title) => apply(project.id, (p) => renameEdit(p, edit.id, title))} label="Title of this clip" />
      <Button label="Save or post it" variant="secondary" icon={Share2} disabled={!url} onPress={() => void save()} />
      <Button
        label="Delete this clip"
        variant="quiet"
        icon={Trash}
        onPress={() => {
          haptic.select();
          apply(project.id, (p) => dropEdit(p, edit.id));
          void removeMedia(edit.mediaId);
        }}
      />
    </>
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
  more: { marginTop: space.s },
  row: { borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingHorizontal: space.l, paddingVertical: space.m },
  inside: { gap: space.m, paddingHorizontal: space.l, paddingBottom: space.l },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  take: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 62 },
  thumb: { width: 40, height: 56, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
});

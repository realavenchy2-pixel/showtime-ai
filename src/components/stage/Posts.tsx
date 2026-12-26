import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Check, Clapperboard, Play, Share2, Trash } from '@/components/icons';
import { droppedEdits, dropEdit, editFileName, keepEdit, renameEdit } from '@/engine/edits';
import { madeFor, postsFor, type Post } from '@/engine/posts';
import { useApp } from '@/engine/store';
import type { Project, SavedEdit } from '@/engine/types';
import { stayAwake } from '@/lib/awake';
import { captionFor, directorCredit } from '@/lib/credit';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { mediaBlob, mediaUrl, removeMedia, saveAllToDevice, saveMedia, saveToDevice } from '@/media/library';
import { makePost } from '@/media/posts';
import { canMakeClips, revealAspect } from '@/media/reveal';
import { color, gutter, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { ClipPlayer } from '../director/ClipPlayer';
import { Frame } from '../Frame';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { showToast } from '../Toast';
import { stageStyles } from './StageChrome';

/** Every clip has the shape it was made for: a wide video still gets upright reels. */
const aspectOfEdit = (p: Project, edit: SavedEdit) => (edit.kind === 'reveal' || edit.kind === 'again' ? revealAspect(p) : 9 / 16);

/** The take that's on screen when a clip opens, for its picture. */
function thumbFor(p: Project, post: Post): string | undefined {
  const at = post.kind === 'again' ? post.plan.raw[0].end : post.plan.start;
  const seg = p.cut.segments.find((s) => !!s.takeId && at >= s.start - 0.05 && at < s.end);
  return (p.takes.find((t) => t.id === seg?.takeId) ?? p.takes.find((t) => t.thumb))?.thumb;
}

/**
 * What else this shoot is good for: the clips the director picked out of it, ready to post. One tap makes
 * them all, on this device, and they cost nothing.
 */
export function Posts({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const director = useDirector();
  const by = director ? firstName(director.name) : undefined;
  const posts = useMemo(() => postsFor(project, by), [project, by]);
  const [can, setCan] = useState(false);
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState<{ id: string; progress: number; n: number; of: number }>();
  const making = useRef<AbortController>(undefined);
  useEffect(() => {
    let on = true;
    void canMakeClips().then((yes) => on && setCan(yes));
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => () => making.current?.abort(), []);

  const edits = project.edits ?? [];
  const mine = new Set(posts.map((x) => x.id));
  // Made for an earlier version, or by hand: they're still theirs.
  const others = edits.filter((e) => !e.post || !mine.has(e.post)).slice().reverse();
  if (project.isSample || (!others.length && (!can || !posts.length))) return null;
  const todo = posts.filter((x) => !madeFor(project, x));
  const done = posts.flatMap((x) => madeFor(project, x) ?? []);
  const reels = posts.filter((x) => x.kind === 'reel').length;
  const picked = open ? edits.find((e) => e.id === open) : undefined;

  const make = async (list: Post[]) => {
    if (busy || !list.length) return;
    haptic.select();
    const stop = (making.current = new AbortController());
    const sleep = stayAwake('posts');
    let failed = 0;
    try {
      for (const [i, post] of list.entries()) {
        const report = (progress: number) => !stop.signal.aborted && setBusy({ id: post.id, progress, n: i + 1, of: list.length });
        report(0);
        try {
          const now = useApp.getState().projects[project.id];
          if (!now) return;
          const credit = directorCredit();
          const { blob, extension, seconds } = await makePost(now, post, { by: credit.by, credit: now.exportState.noCredit ? undefined : credit, signal: stop.signal, onProgress: report });
          if (stop.signal.aborted) return;
          const mediaId = await saveMedia(blob, 'export');
          const before = useApp.getState().projects[project.id];
          apply(project.id, (p) => keepEdit(p, { kind: post.kind, post: post.id, title: post.title, mediaId, extension, seconds }));
          const after = useApp.getState().projects[project.id];
          for (const id of droppedEdits(before, after)) void removeMedia(id);
          if (list.length === 1) setOpen(after?.edits?.at(-1)?.id);
        } catch {
          if (stop.signal.aborted) return;
          failed += 1;
        }
      }
      if (failed) showToast(failed === list.length ? "That didn't come out. Try it again." : `${failed} didn't come out. Tap ${failed === 1 ? 'it' : 'them'} to try again.`);
      else haptic.success();
    } finally {
      sleep();
      if (!stop.signal.aborted) setBusy(undefined);
    }
  };

  const saveAll = async () => {
    const items: { blob: Blob; filename: string }[] = [];
    for (const e of done) {
      const blob = await mediaBlob(e.mediaId);
      if (blob) items.push({ blob, filename: editFileName(project, e.title, e.extension) });
    }
    if (!items.length) return showToast('Those clips are no longer on this device. Make them again to get them back.');
    const how = await saveAllToDevice(items);
    if (how !== 'cancelled') showToast(how === 'shared' ? 'Sent' : `Saved ${items.length} to your downloads`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(captionFor(project.title));
      haptic.select();
      showToast('Caption copied');
    } catch {
      showToast("Your browser didn't let me copy it.");
    }
  };

  return (
    <View style={stageStyles.block}>
      <SectionTitle detail={reels ? `${by ?? 'Your director'} chopped your video into ${reels} reels, upright and on the beat${posts.length > reels ? ', plus how it got made' : ''}. All included.` : 'Made on this phone out of what you just shot. All included.'}>Ready to post</SectionTitle>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.strip}>
        {(can ? posts : []).map((post) => {
          const edit = madeFor(project, post);
          const on = busy?.id === post.id;
          return (
            <Card
              key={post.id}
              title={post.title}
              line={on ? `${Math.round(busy.progress * 100)}%` : edit ? `${post.seconds} sec, ready` : `${post.seconds} sec`}
              thumb={thumbFor(project, post)}
              state={on ? 'making' : edit ? 'ready' : 'todo'}
              progress={on ? busy.progress : 0}
              picked={!!edit && edit.id === open}
              disabled={!!busy && !edit}
              hint={post.detail}
              onPress={() => {
                haptic.select();
                if (edit) setOpen((x) => (x === edit.id ? undefined : edit.id));
                else void make([post]);
              }}
            />
          );
        })}
        {others.map((edit) => (
          <Card
            key={edit.id}
            title={edit.title}
            line={`${edit.seconds} sec, ready`}
            thumb={project.takes.find((t) => t.thumb)?.thumb}
            state="ready"
            progress={0}
            picked={edit.id === open}
            hint="Made before"
            onPress={() => {
              haptic.select();
              setOpen((x) => (x === edit.id ? undefined : edit.id));
            }}
          />
        ))}
      </ScrollView>
      {picked ? <Opened key={picked.id} project={project} edit={picked} onGone={() => setOpen(undefined)} /> : null}
      {can && posts.length ? (
        <View style={styles.row}>
          {busy ? (
            <Button label={`Making ${busy.n} of ${busy.of}`} variant="secondary" onPress={() => undefined} disabled style={styles.flex} />
          ) : todo.length ? (
            <Button label={todo.length === posts.length ? posts.length === 1 ? 'Make it' : `Make all ${posts.length}` : `Make the other ${todo.length === 1 ? 'one' : todo.length}`} icon={Clapperboard} variant="secondary" onPress={() => void make(todo)} style={styles.flex} />
          ) : (
            <Button label={done.length === 1 ? 'Save it' : `Save all ${done.length}`} icon={Share2} variant="secondary" onPress={() => void saveAll()} style={styles.flex} />
          )}
          <Button label="Copy a caption" variant="quiet" onPress={() => void copy()} />
        </View>
      ) : null}
    </View>
  );
}

interface CardProps {
  title: string;
  line: string;
  thumb?: string;
  state: 'todo' | 'making' | 'ready';
  progress: number;
  picked: boolean;
  disabled?: boolean;
  hint: string;
  onPress: () => void;
}

/** One clip, the shape it'll be on their phone. */
function Card({ title, line, thumb, state, progress, picked, disabled, hint, onPress }: CardProps) {
  return (
    <Press onPress={onPress} disabled={disabled || state === 'making'} style={[styles.card, picked && styles.cardOn]} accessibilityLabel={`${title}, ${line}. ${hint}`} accessibilityHint={state === 'ready' ? 'Opens it to watch, name and post' : 'Makes this one'}>
      <Frame kind="room" thumb={thumb} relit={false} rounded={false} fill />
      <LinearGradient colors={['rgba(7,7,10,0.15)', 'rgba(7,7,10,0.92)']} locations={[0.3, 0.86]} style={StyleSheet.absoluteFill} />
      <View style={[styles.mark, state === 'ready' && styles.markOn]}>{state === 'ready' ? <Play size={14} color={color.stage} fill={color.stage} /> : <Clapperboard size={14} color={color.chalk} />}</View>
      <View style={styles.cardText}>
        <T v="callout" numberOfLines={2}>
          {title}
        </T>
        <T v="micro" c="smoke" style={styles.tabular}>
          {line}
        </T>
      </View>
      {state === 'making' ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      ) : null}
    </Press>
  );
}

/** One of them, open: watch it, name it, post it, or throw it out. */
function Opened({ project, edit, onGone }: { project: Project; edit: SavedEdit; onGone: () => void }) {
  const apply = useApp((s) => s.apply);
  const [url, setUrl] = useState<string | null>();
  const [sent, setSent] = useState(false);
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
    if (how === 'cancelled') return;
    setSent(true);
    showToast(how === 'shared' ? 'Sent' : 'Saved to your downloads');
  };
  return (
    <View style={styles.open}>
      {url ? <ClipPlayer url={url} aspect={aspectOfEdit(project, edit)} /> : null}
      {url === null ? (
        <T v="caption" c="smoke">
          This clip is no longer on this device. Make it again to get it back.
        </T>
      ) : null}
      <TitleField value={edit.title} onChange={(title) => apply(project.id, (p) => renameEdit(p, edit.id, title))} label="Title of this clip" />
      <Button label={sent ? 'Post it again' : 'Save or post it'} variant="secondary" icon={sent ? Check : Share2} disabled={!url} onPress={() => void save()} />
      <Button
        label="Delete this clip"
        variant="quiet"
        icon={Trash}
        onPress={() => {
          haptic.select();
          onGone();
          apply(project.id, (p) => dropEdit(p, edit.id));
          void removeMedia(edit.mediaId);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  bleed: { flexGrow: 0, marginHorizontal: -gutter },
  strip: { gap: space.m, paddingHorizontal: gutter },
  card: { width: 116, height: 206, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  cardOn: { borderColor: color.chalk },
  cardText: { position: 'absolute', left: space.s, right: space.s, bottom: space.m, gap: 2 },
  mark: { position: 'absolute', top: space.s, right: space.s, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  markOn: { backgroundColor: color.chalk },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: color.rig },
  fill: { height: 4, backgroundColor: color.chalk },
  open: { gap: space.m, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});

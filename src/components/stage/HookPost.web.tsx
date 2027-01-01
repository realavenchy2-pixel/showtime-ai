import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Ellipsis, Pencil, Play, Sparkles, X } from '@/components/icons';
import { putOnPhone } from '@/engine/versions';
import { markSaved } from '@/engine/actions';
import { named } from '@/engine/edits';
import { behindOnWords, fixHook, hookBehind, nextUp, reopenHook } from '@/engine/hook';
import { usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { BEHIND, behindThem } from '@/engine/whiteRoom';
import { videoLines } from '@/engine/words';
import { captionFor, finishing } from '@/lib/credit';
import { exportFileName, exportOver } from '@/lib/exportRun';
import { haptic } from '@/lib/haptics';
import { onPhone } from '@/lib/onPhone';
import { payNow } from '@/lib/payNow';
import { useExportRun } from '@/lib/useExportRun';
import { useDirector } from '@/live/cast';
import { catchUp } from '@/live/memory';
import { songUrl } from '@/media/audio.web';
import { buildComposition, samePicture, type Picture } from '@/media/composition';
import { canCutOut, useCutting, useSure } from '@/media/cutouts';
import { mediaBlob, removeMedia, saveToDevice } from '@/media/library';
import { Player } from '@/media/player.web';
import { holdTakePlayer } from '@/media/takeAudio.web';
import { useUnsaved } from '@/media/unsaved';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { Press } from '../Press';
import { SaveBanner } from '../SaveBanner';
import { T } from '../T';
import { showToast } from '../Toast';
import { FixWords } from './FixWords';

export const canShowPost = typeof document !== 'undefined';

/** Where the words are drawn, down the picture: tapping there fixes them. */
const WORDS = { top: '60%', height: '21%' } as const;
/** In the white room they're up over their head. */
const WORDS_HIGH = { top: '8%', height: '17%' } as const;
/** Around again after this long on the last frame, the way it will in a feed. */
const LOOP_MS = 350;

/** What's written on it. When it changes, what was made before isn't the video anymore. */
const writtenOn = (p: Project) => [p.title, ...videoLines(p).map((l) => l.text)].join('\n');

/** The copy goes first and nobody waits for it: a phone opens the share sheet only inside the tap. */
const copyText = (text: string): Promise<boolean> => (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))).then(() => true, () => false);

/**
 * They kept the take, and this is the post: it plays on the whole screen, the way it'll look in a feed, over and
 * over. The file gets made behind it, so by the time they've watched it, it's there. There's one thing to do, and
 * that's to save it. A word that was heard wrong is a tap on the word.
 */
export function HookPost({ project }: { project: Project }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { go } = useLocalSearchParams<{ go?: string }>();
  const apply = useApp((s) => s.apply);
  const run = useExportRun(project, { post: true });
  const { latest, due, balance, needsAccount, price, writes, hearing, stuck } = run;
  const director = useDirector();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<Player | null>(null);
  /** They paused it. Anything else that stops it doesn't count: the recorder's still putting itself away. */
  const paused = useRef(false);
  const [now, setNow] = useState({ playing: false, up: false, line: -1 });
  /** The words are open: on the line they tapped, or as a page to read. */
  const [editing, setEditing] = useState<{ at?: number }>();
  const [leaving, setLeaving] = useState(false);

  // ---------- Playing it ----------

  const [picture, setPicture] = useState<Picture>(project);
  if (picture !== project && !samePicture(picture, project)) setPicture(project);
  const { rawFirst, noCredit } = project.exportState;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const comp = useMemo(() => buildComposition(picture, { effects: true, ...finishing({ hook: true, exportState: { ...project.exportState, rawFirst, noCredit } }) }), [picture, rawFirst, noCredit, director]);
  const lines = useMemo(() => videoLines(project), [project]);
  const song = project.song;
  const lineAt = useEffectEvent((t: number) => lines.reduce((on, l, i) => (l.start <= t + 0.05 ? i : on), -1));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const hold = holdTakePlayer();
    let player: Player;
    try {
      player = new Player(canvas, hold.el);
    } catch {
      // No WebGL here: there's still a file to make and save.
      return hold.release;
    }
    playerRef.current = player;
    let started = false;
    let looping: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const off = player.subscribe((s) => {
      if (!started && s.ready) {
        started = true;
        player.seek(0);
        player.play();
      }
      const over = started && !s.playing && s.duration > 0 && s.time >= s.duration - 0.15;
      if (over && !paused.current) looping ??= setTimeout(() => ((looping = undefined), !paused.current && player.play()), LOOP_MS);
      const next = { playing: s.playing || (over && !paused.current), up: started, line: lineAt(s.time) };
      setNow((was) => (was.playing === next.playing && was.up === next.up && was.line === next.line ? was : next));
    });
    // Stopped by something other than them: the last screen letting go of the song, or a call coming in.
    const nudge = setInterval(() => {
      if (!started || paused.current || !hold.el.paused || looping || document.hidden || tries > 5) return;
      tries += 1;
      player.play();
    }, 400);
    return () => {
      clearInterval(nudge);
      clearTimeout(looping);
      off();
      player.dispose();
      playerRef.current = null;
      hold.release();
    };
  }, []);

  useEffect(() => {
    let live = true;
    if (!comp || !song) return;
    void songUrl(song).then((url) => {
      if (live) void playerRef.current?.load(comp, url);
    });
    return () => {
      live = false;
    };
  }, [comp, song]);

  const play = (on: boolean) => {
    paused.current = !on;
    if (on) playerRef.current?.play();
    else playerRef.current?.pause();
  };

  // ---------- Making it ----------

  // The words came in, or changed, after it was made or while it was being made: it's made again with them on it.
  const written = writtenOn(project);
  const made = useRef(written);
  const again = useEffectEvent(async () => {
    await exportOver(project.id, () => apply(project.id, reopenHook));
  });
  useEffect(() => {
    if (made.current === written) return;
    made.current = written;
    void again();
  }, [written]);
  const caughtUp = useEffectEvent(() => behindOnWords(project) && void again());
  useEffect(() => {
    caughtUp();
  }, []);

  // Back from paying for exactly this: that was the yes, so it goes.
  const paidFor = go === '1' && !!due && due <= balance && run.editable && run.joined && !!writes && !stuck;
  const startPaid = useEffectEvent(() => void run.start({ behind: true }));
  useEffect(() => {
    if (paidFor && !hearing) startPaid();
  }, [paidFor, hearing]);

  /** Changes what's on it, and it's made again that way. */
  const change = async (how: (p: Project) => Project) => {
    const before = useApp.getState().projects[project.id];
    await exportOver(project.id, () => apply(project.id, how));
    const after = useApp.getState().projects[project.id];
    made.current = writtenOn(after);
    run.clear();
    // The one it was before was never on anybody's phone. It goes.
    const kept = new Set((after.versions ?? []).flatMap((v) => v.files ?? []).map((f) => f.mediaId));
    for (const f of (before.versions ?? []).flatMap((v) => v.files ?? [])) if (!kept.has(f.mediaId)) void removeMedia(f.mediaId);
    playerRef.current?.seek(0);
    play(true);
  };
  const fix = (words: { lines?: string[]; title?: string }) => {
    setEditing(undefined);
    const how = (p: Project) => fixHook(p, words);
    if (writtenOn(how({ ...project, job: undefined })) !== written) return void change(how);
    // They looked, and it says what they say: there's nothing to make again.
    apply(project.id, how);
    play(true);
  };

  // What's behind them, where it can tell them from the room: a light, the white room, or what was really there. A car or
  // a skyline is worth seeing. One tap goes to the next one, and it's up right away.
  const shot = project.takes.map((t) => t.mediaId);
  const sure = useSure(shot);
  const cutting = useCutting(shot);
  const canChange = canCutOut() && sure !== false;
  const at = BEHIND.findIndex((x) => x.id === (behindThem(project.fx) ?? 'room'));
  const [behind, after] = [BEHIND[at], BEHIND[(at + 1) % BEHIND.length]];

  // ---------- Handing it over ----------

  const done = project.exportState.done ? latest : undefined;
  const wanted = done?.files?.[0];
  // In hand before the tap: a phone won't wait for a file to be read and still open its share sheet.
  const [file, setFile] = useState<{ id: string; blob: Blob | null }>();
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    void mediaBlob(wanted.mediaId).then((blob) => on && setFile({ id: wanted.mediaId, blob: blob ?? null }));
    return () => {
      on = false;
    };
  }, [wanted]);
  const mine = wanted && file?.id === wanted.mediaId ? file : undefined;

  const save = async () => {
    if (!done || !wanted || !mine?.blob) return;
    haptic.confirm();
    play(false);
    const copied = copyText(captionFor(project.title));
    const how = await saveToDevice(mine.blob, exportFileName(project.title, wanted.format, wanted.extension, done));
    const caption = await copied;
    if (how === 'cancelled') {
      if (caption) showToast("Your caption's copied. Save it whenever you're ready.");
      return;
    }
    haptic.success();
    const { projects, order } = useApp.getState();
    // What's next is worked out as if this one's saved, so the director names the right part.
    const up = nextUp(order.map((id) => (id === project.id ? markSaved(projects[id]) : projects[id])).filter(Boolean));
    apply(project.id, (p) => markSaved(putOnPhone(p, done.id), up));
    catchUp();
    showToast([how === 'downloaded' ? "It's in your downloads." : '', caption ? 'Caption copied. Paste it when you post.' : ''].filter(Boolean).join(' ') || "That one's yours.", { top: true });
    router.dismissTo('/');
  };
  const remake = () => {
    apply(project.id, reopenHook);
    run.clear();
  };
  const checkout = async () => {
    setLeaving(true);
    play(false);
    await payNow({ back: `/project/${project.id}/export?go=1`, doing: 'export', due });
    setLeaving(false);
  };
  const make = () => {
    // Where it's filmed as it plays, two of them playing at once would fight over it.
    if (!writes) play(false);
    void run.start({ behind: !!writes, pay: () => void checkout() });
  };

  const job = project.job?.stage === 'export' ? project.job : undefined;
  const pct = job ? Math.round(job.progress * 100) : 0;
  /** The one button, whatever stands between them and the file. With nothing to `do`, it's waiting on something. */
  const main: { label: string; note?: string; do?: 'signin' | 'save' | 'remake' | 'price' | 'make' | 'pay'; progress?: number } = needsAccount
    ? { label: 'Save', do: 'signin', note: "Sign in to save it. Your first one's free." }
    : job
      ? { label: `Finishing it, ${pct}%`, progress: job.progress, note: 'Keep this open for a few seconds.' }
      : done
        ? !wanted || mine?.blob === null
          ? { label: 'Make it again', do: 'remake', note: "The file isn't on this device anymore. Making it again is free." }
          : { label: 'Save', do: mine ? 'save' : undefined, note: 'Copies your caption and opens your share sheet.' }
        : hearing
          ? { label: 'Putting your words on it' }
          : price.state === 'failed'
            ? { label: 'Try again', do: 'price', note: "The studio didn't answer. Nothing was charged." }
            : stuck
              ? { label: 'Try again', do: 'make', note: "That one didn't come out. Nothing was lost." }
              : due === undefined || !run.joined || writes === undefined
                ? { label: 'Save' }
                : due > balance
                  ? { label: leaving ? 'Opening checkout' : `Save for ${usd(due)}`, do: leaving ? undefined : 'pay', note: 'Once, for this one. Fixing the words after is free.' }
                  : due > 0
                    ? { label: `Save for ${usd(due)}`, do: 'make', note: `You have ${usd(balance)} on your balance.` }
                    : writes
                      ? { label: 'Finishing it' }
                      : { label: 'Save', do: 'make', note: 'This browser films it while it plays, so it takes as long as the video does.' };
  const press = () => {
    switch (main.do) {
      case 'signin':
        return router.push(`/signin?next=${encodeURIComponent(`/project/${project.id}/export`)}`);
      case 'save':
        return void save();
      case 'remake':
        return remake();
      case 'price':
        return price.again();
      case 'pay':
        return void checkout();
      case 'make':
        return make();
    }
  };

  // ---------- On the screen ----------

  // Typing brings the keyboard up and the window gets shorter. The picture stays the size it was.
  const [tallest, setTallest] = useState(height);
  if (editing === undefined && tallest !== height) setTallest(height);
  const aspect = comp?.aspect ?? 9 / 16;
  const upright = aspect < 1;
  // Taller than the picture, the phone has room under it, and that's where the button goes.
  const { width: w, height: h, top } = upright ? onPhone({ width, height: tallest }, aspect) : { ...onPhone({ width, height: tallest * 0.62 }, aspect), top: insets.top + 64 };
  const loose = useUnsaved((s) => s.items.some((x) => !x.tab));
  const thumb = project.takes.find((t) => t.kept)?.thumb ?? project.takes.at(-1)?.thumb;
  // Until they've been over it, some of it could be something else.
  const wordsLabel = lines.length ? (lines.some((l) => l.or) ? 'Check the words' : 'Edit the words') : project.partRead === 'reading' ? 'Hearing your words' : 'Add your words';
  const edit = (at?: number) => {
    haptic.select();
    play(false);
    setEditing({ at });
  };

  return (
    <View style={styles.page} accessibilityViewIsModal>
      <View style={[styles.stage, { top, height: h }]}>
        <View style={{ width: w, height: h, overflow: 'hidden' }}>
          {thumb ? <img src={thumb} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : null}
          <canvas ref={canvasRef} style={{ position: 'relative', width: '100%', height: '100%', display: 'block', opacity: now.up ? 1 : 0, transition: 'opacity 120ms ease-out' }} />
        </View>
      </View>
      <Press onPress={() => play(!now.playing)} scaleTo={1} style={StyleSheet.absoluteFill} accessibilityLabel={now.playing ? 'Pause' : 'Play'}>
        {now.up && !now.playing && editing === undefined ? (
          <Animated.View entering={FadeIn.duration(120)} style={styles.center} pointerEvents="none">
            <View style={styles.play}>
              <Play size={28} color={color.stage} fill={color.stage} />
            </View>
          </Animated.View>
        ) : null}
      </Press>
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.86)']} locations={[0, 0.12, 0.72, 0.9]} style={StyleSheet.absoluteFill} />
      <View style={[styles.stage, { top, height: h }]} pointerEvents="box-none">
        <View style={{ width: w, height: h }} pointerEvents="box-none">
          <Press onPress={() => edit(Math.max(0, now.line))} disabled={!lines.length} scaleTo={1} style={[styles.words, behind.id === 'white' && canChange && aspect < 0.7 ? WORDS_HIGH : WORDS]} accessibilityLabel={`The words: ${lines[now.line]?.text ?? lines[0]?.text ?? 'none yet'}. Tap to fix them`} />
        </View>
      </View>

      <View style={[styles.top, { paddingTop: insets.top + space.s }]} pointerEvents="box-none">
        <Press onPress={() => router.dismissTo('/')} hitSlop={8} style={styles.round} accessibilityLabel="Close">
          <X size={22} color={color.chalk} />
        </Press>
        {latest ? (
          <Press onPress={() => router.push(`/project/${project.id}/export?more=1`)} hitSlop={8} style={styles.round} accessibilityLabel="More from this shoot: other clips, sizes and edits">
            <Ellipsis size={22} color={color.chalk} />
          </Press>
        ) : null}
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.m }]} pointerEvents="box-none">
        <View style={styles.tools}>
          <Press onPress={() => edit()} disabled={project.partRead === 'reading' && !lines.length} hitSlop={6} style={styles.tool} accessibilityLabel={wordsLabel}>
            <Pencil size={14} color={color.chalk} />
            <T v="callout">{wordsLabel}</T>
          </Press>
          {canChange ? (
            <Press
              onPress={() => {
                haptic.select();
                void change((p) => hookBehind(p, after.id === 'room' ? undefined : after.id));
              }}
              hitSlop={6}
              style={styles.tool}
              accessibilityLabel={`Behind you: ${behind.title}. ${behind.detail}`}
              accessibilityHint={`Changes it to ${after.title.toLowerCase()}`}>
              <Sparkles size={14} color={color.chalk} />
              <T v="callout">{cutting && behind.id !== 'room' ? 'Setting it up' : behind.title}</T>
            </Press>
          ) : behind.id === 'white' ? (
            <View style={styles.tool}>
              <T v="callout" c="smoke">
                You blend into that wall
              </T>
            </View>
          ) : null}
        </View>
        {loose ? <SaveBanner inset /> : null}
        <Press onPress={press} disabled={!main.do} style={[styles.save, !main.do && styles.saveWaiting]} accessibilityLabel={main.label} accessibilityHint={main.note}>
          <View style={[StyleSheet.absoluteFill, styles.saveFill, { width: `${main.do ? 100 : Math.round((main.progress ?? 0) * 100)}%` }]} />
          <T v="label" c="ink" style={styles.tabular}>
            {main.label}
          </T>
        </Press>
        <T v="caption" c="smoke" style={styles.note} accessibilityLiveRegion="polite">
          {main.note ?? ' '}
        </T>
      </View>

      {editing ? (
        <FixWords
          title={named(project.title)}
          lines={lines}
          at={editing.at}
          onDone={fix}
          onClose={() => {
            setEditing(undefined);
            play(true);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage, overflow: 'hidden' },
  stage: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  play: { width: 68, height: 68, borderRadius: 34, paddingLeft: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: color.chalk },
  words: { position: 'absolute', left: 0, right: 0 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: space.m, flexDirection: 'row', justifyContent: 'space-between' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', maxWidth, alignSelf: 'center', marginHorizontal: 'auto', paddingHorizontal: space.l, gap: space.s },
  tools: { flexDirection: 'row', justifyContent: 'center', gap: space.s },
  tool: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 36, paddingHorizontal: space.m, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  save: { minHeight: 60, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  saveWaiting: { borderWidth: 1, borderColor: color.hairlineStrong },
  saveFill: { backgroundColor: color.accent },
  tabular: { fontVariant: ['tabular-nums'] },
  note: { textAlign: 'center', minHeight: 18 },
});

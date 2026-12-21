import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { ArrowUp, ChevronDown, ChevronRight, Download, Film, Images, Music, Scissors, Video, WandSparkles } from '@/components/icons';
import { canFill } from '@/engine/fill';
import { formatName, isSubscribed } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { sceneName, scenesOf } from '@/engine/production';
import { useApp } from '@/engine/store';
import { makeFullSong, newBackground, reshootScene, reshootScenes, touchUpBroll, touchUpEdit, touchUpOptions } from '@/engine/touchup';
import type { Format, Project, Version } from '@/engine/types';
import { partTitle, versionTitle } from '@/engine/versions';
import { exportFileName } from '@/lib/exportRun';
import { haptic } from '@/lib/haptics';
import { makeLocations, sendToDirector } from '@/live/session';
import { mediaBlob, saveToDevice } from '@/media/library';
import { color, radius, space, type } from '@/theme/tokens';

import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { Button } from '../Button';
import { T } from '../T';
import { showToast } from '../Toast';
import { FillPanel } from './FillPanel';
import { stageStyles } from './StageChrome';

const FORMAT_TITLE: Record<Format, string> = { '16:9': 'YouTube', '9:16': 'Reels and TikTok', '1:1': 'Square', '4:5': 'Instagram feed' };

type Pick = 'background' | 'reshoot' | 'fill' | null;

/**
 * Come back any time and change one thing. Each option opens only what it needs; everything
 * else stays as it is, so only what changed renders again. The next export is the next version.
 */
export function TouchUpCard({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const plan = useApp((s) => s.plan);
  const subscribed = isSubscribed(plan);
  const [picking, setPicking] = useState<Pick>(null);
  const [text, setText] = useState('');
  // Reshoot: tap every scene to redo, then one button lines them up.
  const [retakes, setRetakes] = useState<number[]>([]);
  const toggleRetake = (i: number) => {
    haptic.select();
    setRetakes((r) => (r.includes(i) ? r.filter((x) => x !== i) : [...r, i]));
  };
  const options = touchUpOptions(project);
  const scenes = scenesOf(project);
  const song = project.song;
  const go = (stage: string) => router.push(`/project/${project.id}/${stage}`);

  const run = (fn: (p: Project) => Project, stage: string) => {
    haptic.select();
    apply(project.id, fn);
    go(stage);
  };

  const full = () => {
    haptic.select();
    apply(project.id, (p) => makeFullSong(p));
    // New scenes need their backgrounds made (real images when the studio server is connected).
    makeLocations(project.id);
    go('looks');
  };

  const tell = () => {
    const said = text.trim();
    if (!said) return;
    haptic.select();
    sendToDirector(project.id, said);
    setText('');
    router.push(`/project/${project.id}`);
  };

  const rows: { key: string; icon: typeof Scissors; title: string; detail: string; on: boolean; onPress: () => void; open?: boolean }[] = [
    { key: 'edit', icon: Scissors, title: 'Change the edit', detail: 'Effects, how hard they hit, the camera look. Nothing gets switched again.', on: options.edit, onPress: () => run(touchUpEdit, 'edit') },
    { key: 'broll', icon: Film, title: 'Swap or add b-roll', detail: 'Keep the clips you like, drop the rest, describe new ones. Only new ones get made.', on: options.broll, onPress: () => run(touchUpBroll, 'broll') },
    {
      key: 'background',
      icon: Images,
      title: 'New background for a scene',
      detail: 'Pick another or type a change. Only that scene goes through the switch again.',
      on: options.background,
      onPress: () => setPicking((x) => (x === 'background' ? null : 'background')),
      open: picking === 'background',
    },
    {
      key: 'reshoot',
      icon: Video,
      title: 'Retake scenes',
      detail: 'Pick every part to redo. I line them up by spot so you shoot them back to back, and the editor keeps the best take.',
      on: options.reshoot,
      onPress: () => setPicking((x) => (x === 'reshoot' ? null : 'reshoot')),
      open: picking === 'reshoot',
    },
    {
      key: 'fill',
      icon: WandSparkles,
      title: 'Change any part',
      detail: 'Mark part of any moment and say what goes there. Everything outside it stays as shot.',
      on: canFill(project),
      onPress: () => setPicking((x) => (x === 'fill' ? null : 'fill')),
      open: picking === 'fill',
    },
    {
      key: 'full',
      icon: Music,
      title: 'Make it the full song',
      detail: song ? `${formatTime(song.durationSec)} in all. Your ${scenes.length} ${scenes.length === 1 ? 'scene stays' : 'scenes stay'} as shot; the rest of the song gets new scenes.` : '',
      on: options.full,
      onPress: full,
    },
  ];

  return (
    <View style={stageStyles.block}>
      <SectionTitle
        detail={`Change one thing any time. What you don't touch stays as it is, so only what changed renders again. ${
          subscribed ? `Touch-ups are free on your plan; your next export is v${options.nextVersion}.` : `Your next export is v${options.nextVersion}, 1 credit, or free on a plan.`
        }`}>
        Touch it up
      </SectionTitle>
      {subscribed ? null : (
        <Press onPress={() => router.push('/paywall')} hitSlop={8} style={styles.plans} accessibilityLabel="See plans. Touch-ups are free on a plan.">
          <T v="caption" c="chalk">
            See plans
          </T>
        </Press>
      )}
      {rows
        .filter((r) => r.on)
        .map((r) => {
          const Icon = r.icon;
          const expands = r.key === 'background' || r.key === 'reshoot' || r.key === 'fill';
          return (
            <View key={r.key} style={styles.option}>
              <Press onPress={r.onPress} scaleTo={0.99} style={styles.optionHead} accessibilityLabel={`${r.title}. ${r.detail}`} accessibilityState={expands ? { expanded: !!r.open } : undefined}>
                <Icon size={20} color={color.chalk} />
                <View style={stageStyles.flex}>
                  <T v="callout">{r.title}</T>
                  <T v="caption" c="smoke">
                    {r.detail}
                  </T>
                </View>
                {expands && r.open ? <ChevronDown size={18} color={color.smoke} /> : <ChevronRight size={18} color={color.smoke} />}
              </Press>
              {r.open && r.key === 'fill' ? <FillPanel project={project} /> : null}
              {r.open && r.key !== 'fill' ? (
                <View style={styles.scenes} accessibilityRole="radiogroup" accessibilityLabel="Which scene">
                  {scenes.map((scene) => (
                    <Press
                      key={scene.section.id}
                      onPress={() => (r.key === 'background' ? run((p) => newBackground(p, scene.index), 'looks') : toggleRetake(scene.index))}
                      style={[styles.scene, r.key === 'reshoot' && retakes.includes(scene.index) && styles.sceneOn]}
                      accessibilityRole={r.key === 'reshoot' ? 'checkbox' : 'button'}
                      accessibilityState={r.key === 'reshoot' ? { checked: retakes.includes(scene.index) } : undefined}
                      accessibilityLabel={`${r.key === 'background' ? 'New background for' : 'Retake'} ${sceneName(scene)}`}>
                      <T v="caption" c="chalk" numberOfLines={1}>
                        {sceneName(scene)}
                      </T>
                    </Press>
                  ))}
                  {r.key === 'reshoot' ? (
                    <Button
                      label={retakes.length ? `Retake ${retakes.length === 1 ? 'this scene' : `these ${retakes.length} scenes`}` : 'Tap the scenes to retake'}
                      disabled={retakes.length === 0}
                      style={styles.retakeBtn}
                      onPress={() => {
                        const picked = retakes;
                        setRetakes([]);
                        run((p) => (picked.length === 1 ? reshootScene(p, picked[0]) : reshootScenes(p, picked)), 'shoot');
                      }}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}

      <View style={styles.tellRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={tell}
          placeholder="Or tell the director: reshoot scene 2, make it rain"
          placeholderTextColor={color.ash}
          style={styles.input}
          returnKeyType="send"
          accessibilityLabel="Tell the director what to change"
        />
        <Press onPress={tell} disabled={!text.trim()} style={[styles.send, !text.trim() && styles.sendOff]} accessibilityLabel="Send to the director">
          <ArrowUp size={20} color={color.stage} />
        </Press>
      </View>
    </View>
  );
}

/** One version's files, each saved with the version in its name so nothing overwrites anything. */
export function VersionFiles({ project, version }: { project: Project; version: Version }) {
  const [saving, setSaving] = useState<Format | null>(null);
  const save = async (file: NonNullable<Version['files']>[number]) => {
    setSaving(file.format);
    try {
      const blob = await mediaBlob(file.mediaId);
      if (!blob) throw new Error('missing');
      const how = await saveToDevice(blob, exportFileName(project.title, file.format, file.extension, version));
      if (how === 'downloaded') showToast('Saved to your downloads');
    } catch {
      showToast('That file is no longer on this device. Export again to get it back.');
    }
    setSaving(null);
  };
  if (!version.files?.length) {
    return (
      <T v="caption" c="smoke">
        {project.isSample ? 'This sample was exported ahead of time, so there is no file to save.' : `${version.formats.map(formatName).join(', ')}. The files download from the web app.`}
      </T>
    );
  }
  const [first, ...rest] = version.files;
  return (
    <>
      {/* The main frame is the one big pink action; the other formats sit under it. */}
      <Button label={saving === first.format ? 'Saving…' : `Save video, ${FORMAT_TITLE[first.format]}`} icon={Download} disabled={saving !== null} onPress={() => void save(first)} />
      {rest.map((file) => (
        <Press key={file.format} onPress={() => void save(file)} disabled={saving !== null} scaleTo={0.99} style={styles.file} accessibilityLabel={`Save ${versionTitle(version)}, ${FORMAT_TITLE[file.format]}`}>
          <Download size={20} color={color.chalk} />
          <View style={stageStyles.flex}>
            <T v="callout">{FORMAT_TITLE[file.format]}</T>
            <T v="caption" c="smoke" numberOfLines={1}>
              {exportFileName(project.title, file.format, file.extension, version)}
            </T>
          </View>
          <T v="callout" c="smoke">
            {saving === file.format ? 'Saving' : 'Save'}
          </T>
        </Press>
      ))}
    </>
  );
}

function when(at: number): string {
  try {
    return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/** Every version, newest first. The latest is shown above it, so this is the earlier ones. */
export function VersionsList({ project, skipLatest }: { project: Project; skipLatest?: boolean }) {
  const all = (project.versions ?? []).slice().reverse();
  const list = skipLatest ? all.slice(1) : all;
  const [open, setOpen] = useState<string | null>(null);
  if (list.length === 0) return null;
  return (
    <View style={stageStyles.block}>
      <SectionTitle detail="Every export is kept, numbered in order. Nothing overwrites anything.">{skipLatest ? 'Earlier versions' : 'Versions'}</SectionTitle>
      {list.map((v) => (
        <View key={v.id} style={styles.version}>
          <Press onPress={() => setOpen((x) => (x === v.id ? null : v.id))} scaleTo={0.99} style={styles.versionHead} accessibilityLabel={`${versionTitle(v)}, ${when(v.at)}`} accessibilityState={{ expanded: open === v.id }}>
            <View style={stageStyles.flex}>
              <T v="callout">{versionTitle(v)}</T>
              <T v="caption" c="smoke" numberOfLines={open === v.id ? undefined : 1}>
                {[when(v.at), v.resolution, v.changes.length ? v.changes.join('. ') : v.n === 1 ? 'The first cut' : ''].filter(Boolean).join(' · ')}
              </T>
            </View>
            {open === v.id ? <ChevronDown size={18} color={color.smoke} /> : <ChevronRight size={18} color={color.smoke} />}
          </Press>
          {open === v.id ? <VersionFiles project={project} version={v} /> : null}
        </View>
      ))}
    </View>
  );
}

/** "v2 · Full song" for the export screen title. */
export function latestTitle(v: Version): string {
  return `Your video · v${v.n} · ${partTitle(v)}`;
}

const styles = StyleSheet.create({
  sceneOn: { borderColor: color.chalk, backgroundColor: color.flat },
  retakeBtn: { width: '100%' },
  option: {
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
    overflow: 'hidden',
  },
  optionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  scenes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
    paddingHorizontal: space.l,
    paddingBottom: space.l,
  },
  scene: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  tellRow: {
    flexDirection: 'row',
    gap: space.s,
  },
  input: {
    ...type.body,
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    color: color.chalk,
    minHeight: 48,
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  send: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.chalk,
  },
  sendOff: {
    opacity: 0.35,
  },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  version: {
    gap: space.s,
  },
  plans: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
    borderBottomWidth: 1,
    borderBottomColor: color.hairlineStrong,
  },
  versionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    paddingHorizontal: space.l,
    paddingVertical: space.s,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
});

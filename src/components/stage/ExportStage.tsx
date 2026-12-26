import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Check, Monitor, Smartphone } from '@/components/icons';
import { formatCredits, setExportFormats, setResolution, setUpscaler } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { renameVersion } from '@/engine/edits';
import { exportTotal, exportWords } from '@/engine/pricing';
import { stageStatus } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Format, Project, Resolution, UpscaleLook } from '@/engine/types';
import { latestVersion, versionTitle } from '@/engine/versions';
import { cancelExport, deliveredDimensions, deviceExportSize, runExport, upscaleFactor, upscalesOnServer } from '@/lib/exportRun';
import { useAnimeOn, useExportPrice, useOwner } from '@/live/account';
import { showPrice } from '@/live/prices';
import { useUpscaleLooks } from '@/live/session';
import { newAnime } from '@/lib/animeRun';
import { haptic } from '@/lib/haptics';
import { openPaywall } from '@/lib/paying';
import { canExport, prepareExportAudio } from '@/media/exporter';
import { color, radius, space } from '@/theme/tokens';

import { AnimeCard } from '../anime/AnimeCard';
import { Button } from '../Button';
import { Chips } from '../Chips';
import { PlayerView } from '../player/PlayerView';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { ShootEdits } from './ShootEdits';
import { JobBar, StageScreen, WrappedNote, stageStyles } from './StageChrome';
import { TouchUpCard, VersionFiles, VersionsList } from './TouchUp';

const FORMATS: { id: Format; title: string; detail: string }[] = [
  { id: '16:9', title: 'YouTube', detail: 'Wide, 16:9' },
  { id: '9:16', title: 'Reels and TikTok', detail: 'Tall, 9:16' },
  { id: '1:1', title: 'Square', detail: 'Feed posts, 1:1' },
  { id: '4:5', title: 'Instagram feed', detail: 'Portrait, 4:5' },
];

/** Stage 8: pick where it posts and how sharp, render, and save the files. */
export function ExportStage({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const credits = useApp((s) => s.credits);
  const { height } = useWindowDimensions();
  const status = stageStatus(project, 'export');
  const state = project.exportState;
  const working = project.job?.stage === 'export';
  const onDevice = canExport();
  const looks = useUpscaleLooks();
  const canUpscale = looks.length > 0;
  // 1440p and 4K come from Topaz on the studio server. Without one they can't be picked.
  const blocked = (resolution: Resolution) => onDevice && upscalesOnServer(resolution) && !canUpscale;
  const upscaling = onDevice && upscalesOnServer(state.resolution) && canUpscale;
  const phoneSize = deviceExportSize() < 1920;
  const owner = useOwner();
  const anime = useAnimeOn() && !project.isSample && !!project.song;
  const latest = latestVersion(project);
  // One price, all of it, for the button, the line above it and what the director says.
  const price = useExportPrice(project, upscaling ? { factor: upscaleFactor(state.resolution), look: state.upscaler ?? 'clean' } : undefined);
  const words = price.price && exportWords(price.price, { version: latest ? latest.n + 1 : 1, picked: `${state.resolution}${state.upscaler === 'detail' ? ' with max detail' : ''}` });
  const due = price.price ? exportTotal(price.price) : undefined;
  const note = words?.note;
  useEffect(() => showPrice(project.id, price.price, note));
  // What a bigger size, and max detail on top of it, add for this video on this plan.
  const { size: sizeExtra, detail: detailExtra } = price.sizes;
  const plusCredits = (n: number) => `+${formatCredits(n)}`;
  const sizeNote = (resolution: Resolution) => (blocked(resolution) ? 'Needs the studio server' : sizeExtra > 0 ? plusCredits(sizeExtra) : 'Included');
  const editable = !state.done && !project.job && project.final.locked;

  const shotFor = project.formats[0];
  const toggle = (format: Format) => {
    haptic.select();
    const next = state.formats.includes(format) ? state.formats.filter((f) => f !== format) : [...state.formats, format];
    // The one it was shot for comes first: it's the one shown, named and rendered first.
    const order = [...FORMATS.map((f) => f.id)].sort((a, b) => Number(b === shotFor) - Number(a === shotFor));
    apply(project.id, (p) => setExportFormats(p, order.filter((f) => next.includes(f))));
  };

  const start = async () => {
    // Short for the size they picked: say so now, not after minutes of rendering.
    if (due && due > credits) return openPaywall({ back: `/project/${project.id}/export`, doing: 'export' });
    // Before anything waits: wake the song's player while this is still the tap.
    const audio = onDevice ? prepareExportAudio(project.song) : undefined;
    const outcome = await runExport(project.id, audio);
    if (outcome === 'needCredits') openPaywall({ back: `/project/${project.id}/export`, doing: 'export' });
    if (outcome === 'needServer') router.push('/account');
    if (outcome === 'done') haptic.success();
  };

  const exportLabel = owner ? (latest ? `Export v${latest.n + 1}` : 'Export') : (words?.button ?? (price.state === 'failed' ? 'Check the price again' : 'Checking the price'));
  // Crop, exact size, length and price together, right above the button.
  const main = state.formats[0];
  const dims = main ? deliveredDimensions(main, state.resolution) : undefined;
  const range = project.range ?? { start: 0, end: project.song?.durationSec ?? 0 };
  const summaryLine = main && dims ? `${FORMATS.find((f) => f.id === main)?.title ?? main} · ${dims.width} × ${dims.height}${upscaling ? ' (upscaled)' : ''} · ${formatTime(range.end - range.start)}${owner || !words ? '' : ` · ${words.due}`}${state.formats.length > 1 ? ` · +${state.formats.length - 1} more ${state.formats.length === 2 ? 'format' : 'formats'}` : ''}` : '';
  // The balance only matters when something's due.
  const priceNote = owner
    ? 'Your studio: nothing is charged.'
    : price.state === 'failed'
      ? "The studio didn't answer, so the price isn't in yet. Nothing was charged."
      : [note, due ? `You have ${formatCredits(credits)}.` : ''].filter(Boolean).join(' ');

  return (
    <StageScreen
      project={project}
      stage="export"
      footer={
        working ? (
          <>
            <JobBar project={project} />
            {project.job?.external ? <Button label="Cancel" variant="quiet" onPress={() => cancelExport(project.id)} /> : null}
          </>
        ) : state.done ? (
          <WrappedNote text={`${latest ? `v${latest.n} is exported.` : 'Exported.'} Touch it up below, or tap Export on the slate to render it again in other sizes.`} />
        ) : status === 'locked' ? null : (
          <>
            <T v="caption" c="chalk" style={styles.center}>
              {summaryLine}
            </T>
            <Button
              label={exportLabel}
              busy={price.state === 'checking'}
              disabled={state.formats.length === 0 || blocked(state.resolution)}
              onPress={price.state === 'failed' ? price.again : () => void start()}
            />
            <T v="caption" c="ash" style={styles.center}>
              {blocked(state.resolution)
                ? `${state.resolution} is upscaled on the studio server. Connect it under Account, or pick 1080p.`
                : [priceNote, onDevice ? 'It renders on this device, so keep this tab open.' : '', upscaling ? 'Then it gets upscaled, a few minutes per format.' : ''].filter(Boolean).join(' ')}
            </T>
          </>
        )
      }>
      <PlayerView project={project} effects maxHeight={state.done ? undefined : Math.round(height * 0.44)} label={state.done && latest ? `v${latest.n}, exported` : latest ? `v${latest.n + 1}, not exported yet` : 'Final edit'} />

      {state.done ? (
        <>
          {latest ? (
            <View style={stageStyles.block}>
              <SectionTitle detail={latest.changes.length ? latest.changes.join('. ') : 'Tap one to save it or send it straight to an app.'}>Your video</SectionTitle>
              <TitleField value={versionTitle(latest)} onChange={(title) => apply(project.id, (p) => renameVersion(p, latest.id, title))} label="Title of this video" />
              <VersionFiles project={project} version={latest} />
            </View>
          ) : null}
          <ShootEdits project={project} />
          {anime ? <AnimeCard title="Same song, in anime" line="A quick one to post next to it. No camera." price={owner ? undefined : '½ credit'} onPress={() => router.push(newAnime(project.song!, { from: project.range?.start }) as never)} /> : null}
          {project.isSample ? null : <TouchUpCard project={project} />}
          <VersionsList project={project} skipLatest={!!latest} />
        </>
      ) : (
        <>
          <View style={stageStyles.block}>
            <SectionTitle detail={`You shot it ${shotFor === '16:9' ? 'wide' : 'vertical'}. Add any other size and I crop it in around you, from the same edit.`}>Where it posts</SectionTitle>
            {FORMATS.map((f) => {
              const on = state.formats.includes(f.id);
              const Icon = f.id === '9:16' ? Smartphone : Monitor;
              return (
                <Press
                  key={f.id}
                  onPress={() => toggle(f.id)}
                  disabled={!editable}
                  scaleTo={0.99}
                  style={[styles.format, on && styles.formatOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${f.title}, ${f.detail}`}>
                  <Icon size={20} color={on ? color.chalk : color.smoke} />
                  <View style={stageStyles.flex}>
                    <T v="callout">{f.title}</T>
                    <T v="caption" c="smoke">
                      {`${f.detail}, ${deliveredDimensions(f.id, state.resolution).width} x ${deliveredDimensions(f.id, state.resolution).height}`}
                    </T>
                  </View>
                  <View style={[styles.check, on && styles.checkOn]}>{on ? <Check size={14} color={color.stage} /> : null}</View>
                </Press>
              );
            })}
          </View>

          <View style={stageStyles.block}>
            <SectionTitle
              detail={`${phoneSize ? 'This phone renders up to 720p.' : '720p and 1080p render here.'} ${canUpscale ? `1440p and 4K get upscaled after the render${owner ? '' : ': 1 credit covers 10 finished minutes, every shape and touch-up'}.` : '1440p and 4K are upscaled on the studio server, once you connect it under Account.'} Always 24 fps.`}>
              How sharp
            </SectionTitle>
            <Chips<Resolution>
              label="Resolution"
              value={state.resolution}
              disabled={!editable}
              onChange={(resolution) => apply(project.id, (p) => setResolution(p, resolution))}
              options={[
                { value: '720p', label: '720p', detail: 'Smallest file' },
                { value: '1080p', label: '1080p HD', detail: phoneSize && onDevice ? '720p on this phone' : 'Included' },
                { value: '1440p', label: '1440p 2K', detail: sizeNote('1440p'), disabled: blocked('1440p') },
                { value: '4K', label: '4K', detail: sizeNote('4K'), disabled: blocked('4K') },
              ]}
            />
          </View>

          {upscaling ? (
            <View style={stageStyles.block}>
              <SectionTitle detail={`The upscale runs after the render here. Both keep your timing and sound.${owner ? '' : ' Max detail takes its own credit, good for 3 finished minutes.'}`}>Upscaler</SectionTitle>
              <Chips<UpscaleLook>
                label="Upscaler"
                value={state.upscaler ?? 'clean'}
                disabled={!editable}
                onChange={(look) => apply(project.id, (p) => setUpscaler(p, look))}
                options={[
                  { value: 'clean', label: 'Clean', detail: 'True to your footage', disabled: !looks.includes('clean') },
                  { value: 'detail', label: 'Max detail', detail: `Rebuilds fine detail${detailExtra > 0 ? `, ${plusCredits(detailExtra)}` : ''}`, disabled: !looks.includes('detail') },
                ]}
              />
            </View>
          ) : null}
          <VersionsList project={project} />
        </>
      )}
    </StageScreen>
  );
}

const styles = StyleSheet.create({
  center: {
    textAlign: 'center',
  },
  format: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    paddingHorizontal: space.l,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  formatOn: {
    borderColor: color.hairlineStrong,
    backgroundColor: color.flat,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  checkOn: {
    backgroundColor: color.chalk,
    borderColor: color.chalk,
  },
});

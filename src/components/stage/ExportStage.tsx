import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Check, ChevronRight, Monitor, Smartphone } from '@/components/icons';
import { revisit, setCredit, setExportFormats, setRawFirst, setResolution, setUpscaler, videoRange } from '@/engine/actions';
import { oneClip } from '@/engine/byHand';
import { formatTime } from '@/engine/director';
import { renameVersion } from '@/engine/edits';
import { behindOnWords, nextPart } from '@/engine/hook';
import { PRICE, usd } from '@/engine/pricing';
import { stageStatus } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Format, Project, Resolution, UpscaleLook } from '@/engine/types';
import { latestVersion, versionTitle } from '@/engine/versions';
import { newAnime } from '@/lib/animeRun';
import { directorCredit, finishing } from '@/lib/credit';
import { cancelExport, deliveredDimensions, deviceExportSize, runs, upscalesOnServer } from '@/lib/exportRun';
import { haptic } from '@/lib/haptics';
import { goShoot, nextHook } from '@/lib/hookRun';
import { firstName } from '@/lib/names';
import { useExportRun } from '@/lib/useExportRun';
import { useAnimeOn } from '@/live/account';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { SnippetDoors } from '../anime/SnippetDoors';
import { Button } from '../Button';
import { Chips } from '../Chips';
import { FinishedVideo } from '../player/FinishedVideo';
import { PlayerView } from '../player/PlayerView';
import { aspectOf } from '@/media/composition';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { Toggle } from '../Toggle';
import { useTalk } from '../director/useTalk';
import { HandDoor } from './HandKit';
import { canShowPost, HookPost } from './HookPost';
import { Posts } from './Posts';
import { ShootEdits } from './ShootEdits';
import { SwitchByHand } from './SwitchByHand';
import { JobBar, StageScreen, WrappedNote, stageStyles } from './StageChrome';
import { TouchUpCard, VersionFiles, VersionsList } from './TouchUp';

const FORMATS: { id: Format; title: string; detail: string }[] = [
  { id: '16:9', title: 'YouTube', detail: 'Wide, 16:9' },
  { id: '9:16', title: 'Reels and TikTok', detail: 'Tall, 9:16' },
  { id: '1:1', title: 'Square', detail: 'Feed posts, 1:1' },
  { id: '4:5', title: 'Instagram feed', detail: 'Portrait, 4:5' },
];

/** Stage 8: pick where it posts and how sharp, render, and save the files. A hook is a post already, so that's what it shows, with all of this behind it. */
export function ExportStage({ project }: { project: Project }) {
  const { more } = useLocalSearchParams<{ more?: string }>();
  // Which of the two it is gets settled once, when it opens. Opened up again on purpose (another size, the credit
  // off), it's the page where they pick, and it doesn't turn into the post when that starts rendering.
  const [post] = useState(() => {
    const picking = !project.exportState.done && !project.job && !!latestVersion(project) && !behindOnWords(project);
    return !!project.hook && !project.isSample && project.final.locked && canShowPost && more !== '1' && !picking;
  });
  return post ? <HookPost project={project} /> : <ExportPage project={project} />;
}

function ExportPage({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const { height } = useWindowDimensions();
  const status = stageStatus(project, 'export');
  const state = project.exportState;
  const working = project.job?.stage === 'export';
  const run = useExportRun(project);
  const { owner, needsAccount, onDevice, looks, upscaling, latest, price, words, due, balance, editable, hearing, byItself } = run;
  const canUpscale = looks.length > 0;
  const blocked = (resolution: Resolution) => onDevice && upscalesOnServer(resolution) && !canUpscale;
  const phoneSize = deviceExportSize(runs(project)) < 1920;
  const anime = useAnimeOn() && !project.isSample && !!project.song;
  // What a bigger size, and max detail on top of it, add for this video.
  const { size: sizeExtra, detail: detailExtra } = price.sizes;
  const sizeNote = (resolution: Resolution) => (blocked(resolution) ? 'Sign in first' : sizeExtra > 0 ? `+${usd(sizeExtra)}` : 'Included');
  const director = useDirector();
  const name = director ? firstName(director.name) : 'your director';
  // Signed at the end, always on the free one. `director` is what makes it change when they pick somebody else.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const signed = useMemo(() => directorCredit(), [director]);
  const keepsCredit = !!price.price?.free;
  const credit = state.noCredit && !keepsCredit ? undefined : signed;
  const start = () => void run.start();

  const shotFor = project.formats[0];
  const toggle = (format: Format) => {
    haptic.select();
    const next = state.formats.includes(format) ? state.formats.filter((f) => f !== format) : [...state.formats, format];
    // The one it was shot for comes first: it's the one shown, named and rendered first.
    const order = [...FORMATS.map((f) => f.id)].sort((a, b) => Number(b === shotFor) - Number(a === shotFor));
    apply(project.id, (p) => setExportFormats(p, order.filter((f) => next.includes(f))));
  };

  const exportLabel = owner ? (latest ? `Export v${latest.n + 1}` : 'Export') : (words?.button ?? (price.state === 'failed' ? 'Check the price again' : 'Checking the price'));
  // Crop, exact size, length and price together, right above the button.
  const main = state.formats[0];
  const dims = main ? deliveredDimensions(main, state.resolution, runs(project)) : undefined;
  const range = project.range ?? { start: 0, end: project.song?.durationSec ?? 0 };
  const summaryLine = main && dims ? `${FORMATS.find((f) => f.id === main)?.title ?? main} · ${dims.width} × ${dims.height}${upscaling ? ' (upscaled)' : ''} · ${formatTime(range.end - range.start)}${owner || !words ? '' : ` · ${words.due}`}${state.formats.length > 1 ? ` · +${state.formats.length - 1} more ${state.formats.length === 2 ? 'format' : 'formats'}` : ''}` : '';
  // The balance only matters when something's due.
  const priceNote = owner
    ? 'Your studio: nothing is charged.'
    : price.state === 'failed'
      ? "The studio didn't answer, so the price isn't in yet. Nothing was charged."
      : [words?.note, due && balance ? `You have ${usd(balance)}.` : ''].filter(Boolean).join(' ');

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
        ) : status === 'locked' ? null : needsAccount ? (
          <>
            <Button label="Sign in and save it" onPress={() => router.push(`/signin?next=${encodeURIComponent(`/project/${project.id}/export`)}`)} />
            <T v="caption" c="ash" style={styles.center}>
              {project.hook ? "Your first one's free. It stays right here while you do." : 'It stays right here while you do.'}
            </T>
          </>
        ) : byItself ? (
          <Button label={hearing ? 'Putting your words on it' : 'Finishing your video'} busy onPress={() => undefined} />
        ) : (
          <>
            <T v="caption" c="chalk" style={styles.center}>
              {summaryLine}
            </T>
            <Button
              label={exportLabel}
              busy={price.state === 'checking'}
              disabled={state.formats.length === 0 || blocked(state.resolution)}
              onPress={price.state === 'failed' ? price.again : start}
            />
            <T v="caption" c="ash" style={styles.center}>
              {blocked(state.resolution)
                ? `${state.resolution} can't be made right now. Pick 1080p.`
                : [priceNote, onDevice ? 'It renders on this device, so keep this tab open.' : '', upscaling ? 'Then it gets upscaled, a few minutes per format.' : ''].filter(Boolean).join(' ')}
            </T>
          </>
        )
      }>
      {(() => {
        const player = <PlayerView project={project} effects credit={state.done ? undefined : credit} opens={finishing(project).opens} maxHeight={state.done ? undefined : Math.round(height * 0.44)} label={state.done && latest ? `v${latest.n}, exported` : latest ? `v${latest.n + 1}, not exported yet` : 'Final edit'} />;
        const made = state.done ? latest?.files?.[0] : undefined;
        return made ? <FinishedVideo mediaId={made.mediaId} aspect={aspectOf(made.format)} maxHeight={Math.round(height * 0.6)} otherwise={player} /> : player;
      })()}

      {state.done ? (
        <>
          {latest ? (
            <View style={stageStyles.block}>
              <SectionTitle detail={latest.changes.length ? latest.changes.join('. ') : 'Tap one to save it or send it straight to an app.'}>Your video</SectionTitle>
              <TitleField value={versionTitle(latest)} onChange={(title) => apply(project.id, (p) => renameVersion(p, latest.id, title))} label="Title of this video" />
              <VersionFiles project={project} version={latest} />
              {project.hook ? (
                <Button
                  label="Change the size, the opening or the credit"
                  variant="secondary"
                  onPress={() => {
                    haptic.select();
                    apply(project.id, (p) => revisit(p, 'export', { quiet: true }));
                  }}
                />
              ) : project.isSample ? null : (
                <Button
                  label="Get it in another size"
                  variant="secondary"
                  onPress={() => {
                    haptic.select();
                    apply(project.id, (p) => revisit(p, 'export', { quiet: true }));
                  }}
                />
              )}
            </View>
          ) : null}
          <Posts project={project} />
          <NextPart project={project} price={owner ? undefined : usd(PRICE.hook)} />
          <ShootEdits project={project} />
          {owner ? oneClip(project) ? <HandDoor project={project} /> : <SwitchByHand project={project} /> : null}
          {project.isSample ? null : <TouchUpCard project={project} />}
          {/* One thing comes next, and that's the next part of the song. This is for when they're done shooting. */}
          {anime ? (
            <View style={stageStyles.block}>
              <SectionTitle>Same song, no camera</SectionTitle>
              <SnippetDoors price={owner ? undefined : `From ${usd(PRICE.anime)}`} onPick={(make) => router.push(newAnime(project.song!, { from: project.range?.start, style: make === 'game' ? 'game' : undefined }) as never)} />
            </View>
          ) : null}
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
                      {`${f.detail}, ${deliveredDimensions(f.id, state.resolution, runs(project)).width} x ${deliveredDimensions(f.id, state.resolution, runs(project)).height}`}
                    </T>
                  </View>
                  <View style={[styles.check, on && styles.checkOn]}>{on ? <Check size={14} color={color.stage} /> : null}</View>
                </Press>
              );
            })}
          </View>

          <View style={stageStyles.block}>
            <SectionTitle
              detail={`${phoneSize ? 'This phone renders one this long at 720p.' : '720p and 1080p render here.'} ${canUpscale ? `1440p and 4K get upscaled after the render${owner ? '' : `, ${usd(PRICE.size)} for each half minute of finished video`}.` : needsAccount ? '1440p and 4K open once you sign in.' : ''} Always 24 fps.`}>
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
                // What can't run right now isn't offered.
                ...(blocked('4K') && !needsAccount
                  ? []
                  : [
                      { value: '1440p' as const, label: '1440p 2K', detail: sizeNote('1440p'), disabled: blocked('1440p') },
                      { value: '4K' as const, label: '4K', detail: sizeNote('4K'), disabled: blocked('4K') },
                    ]),
              ]}
            />
          </View>

          <View style={styles.credit}>
            <View style={stageStyles.flex}>
              <T v="callout">{`Directed by ${signed.by}`}</T>
              <T v="caption" c="smoke">
                {keepsCredit ? `${name === 'your director' ? 'Your director' : name} signs the end of the free one.` : `On the last second and a half, with ${signed.link}.`}
              </T>
            </View>
            <Toggle value={!!credit} onChange={(on) => apply(project.id, (p) => setCredit(p, on))} label={`Directed by ${signed.by} at the end`} disabled={!editable || keepsCredit} />
          </View>

          {project.hook ? (
            <View style={styles.credit}>
              <View style={stageStyles.flex}>
                <T v="callout">Open on the raw take</T>
                <T v="caption" c="smoke">
                  A few frames of it, then the flash. Off, it opens on the finished picture.
                </T>
              </View>
              <Toggle value={!!state.rawFirst} onChange={(on) => apply(project.id, (p) => setRawFirst(p, on))} label="Open on the raw take" disabled={!editable} />
            </View>
          ) : null}

          {upscaling ? (
            <View style={stageStyles.block}>
              <SectionTitle detail={`The upscale runs after the render here. Both keep your timing and sound.${owner ? '' : ` Max detail is ${usd(PRICE.detail)} more for each half minute.`}`}>Upscaler</SectionTitle>
              <Chips<UpscaleLook>
                label="Upscaler"
                value={state.upscaler ?? 'clean'}
                disabled={!editable}
                onChange={(look) => apply(project.id, (p) => setUpscaler(p, look))}
                options={[
                  { value: 'clean', label: 'Clean', detail: 'True to your footage', disabled: !looks.includes('clean') },
                  { value: 'detail', label: 'Max detail', detail: `Rebuilds fine detail${detailExtra > 0 ? `, +${usd(detailExtra)}` : ''}`, disabled: !looks.includes('detail') },
                ]}
              />
            </View>
          ) : null}
          <ShootEdits project={project} />
          {owner ? oneClip(project) ? <HandDoor project={project} /> : <SwitchByHand project={project} /> : null}
          <VersionsList project={project} />
        </>
      )}
    </StageScreen>
  );
}

/** The same song has more in it: the next part that hits, shot to look like this one. */
function NextPart({ project, price }: { project: Project; price?: string }) {
  const { can, signIn, talk } = useTalk();
  const projects = useApp((s) => s.projects);
  const song = project.song;
  const range = videoRange(project);
  const seconds = Math.min(30, Math.round(range.end - range.start));
  const next = useMemo(() => {
    if (!song || project.isSample || project.anime || !project.hook) return undefined;
    const shot = Object.values(projects).filter((p) => p.song?.audioId === song.audioId && p.takes.length && p.range).map((p) => p.range!);
    return nextPart(song, shot, seconds);
  }, [project, projects, seconds, song]);
  if (!next) return null;
  return (
    <Press
      onPress={() => {
        haptic.confirm();
        const id = nextHook(project, next.start);
        if (id) goShoot(id, can && !signIn ? talk : undefined);
      }}
      scaleTo={0.99}
      style={styles.next}
      accessibilityLabel={`Shoot the next part, ${formatTime(next.start)} to ${formatTime(next.end)}`}>
      <View style={stageStyles.flex}>
        <T v="label">Shoot the next part</T>
        <T v="caption" c="smoke">
          {`${formatTime(next.start)} to ${formatTime(next.end)}, same look, same shoot.${price ? ` ${price} when you keep it.` : ''}`}
        </T>
      </View>
      <ChevronRight size={20} color={color.chalk} />
    </Press>
  );
}

const styles = StyleSheet.create({
  credit: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  next: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 72, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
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

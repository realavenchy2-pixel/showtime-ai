import { router } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Check, ChevronRight, Monitor, Smartphone } from '@/components/icons';
import { setCredit, setExportFormats, setResolution, setUpscaler, videoRange } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { renameVersion } from '@/engine/edits';
import { nextPart } from '@/engine/hook';
import { exportTotal, exportWords, PRICE, usd } from '@/engine/pricing';
import { stageStatus } from '@/engine/stages';
import { useApp } from '@/engine/store';
import type { Format, Project, Resolution, UpscaleLook } from '@/engine/types';
import { latestVersion, versionTitle } from '@/engine/versions';
import { cancelExport, deliveredDimensions, deviceExportSize, runExport, runs, upscaleFactor, upscalesOnServer } from '@/lib/exportRun';
import { useAccount, useAnimeOn, useExportPrice, useNeedsAccount, useOwner } from '@/live/account';
import { useDirector } from '@/live/cast';
import { showPrice } from '@/live/prices';
import { paidOnServer, useServer, useUpscaleLooks } from '@/live/session';
import { newAnime } from '@/lib/animeRun';
import { directorCredit } from '@/lib/credit';
import { hearSong } from '@/lib/hear';
import { goShoot, nextHook } from '@/lib/hookRun';
import { firstName } from '@/lib/names';
import { haptic } from '@/lib/haptics';
import { openPaywall } from '@/lib/paying';
import { canExport, prepareExportAudio } from '@/media/exporter';
import { canMakeClips } from '@/media/reveal';
import { color, radius, space } from '@/theme/tokens';

import { AnimeCard } from '../anime/AnimeCard';
import { Button } from '../Button';
import { Chips } from '../Chips';
import { PlayerView } from '../player/PlayerView';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { Toggle } from '../Toggle';
import { useTalk } from '../director/useTalk';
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

/** Stage 8: pick where it posts and how sharp, render, and save the files. */
export function ExportStage({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const balance = useApp((s) => s.balance);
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
  const phoneSize = deviceExportSize(runs(project)) < 1920;
  const owner = useOwner();
  const anime = useAnimeOn() && !project.isSample && !!project.song;
  const latest = latestVersion(project);
  // One price, all of it, for the button, the line above it and what the director says.
  const price = useExportPrice(project, upscaling ? { factor: upscaleFactor(state.resolution, runs(project)), look: state.upscaler ?? 'clean' } : undefined);
  const words = price.price && exportWords(price.price, { version: latest ? latest.n + 1 : 1, picked: `${state.resolution}${state.upscaler === 'detail' ? ' with max detail' : ''}` });
  const due = price.price ? exportTotal(price.price) : undefined;
  const note = words?.note;
  useEffect(() => showPrice(project.id, price.price, note));
  // What a bigger size, and max detail on top of it, add for this video.
  const { size: sizeExtra, detail: detailExtra } = price.sizes;
  const sizeNote = (resolution: Resolution) => (blocked(resolution) ? (needsAccount ? 'Sign in first' : 'Needs the studio server') : sizeExtra > 0 ? `+${usd(sizeExtra)}` : 'Included');
  const editable = !state.done && !project.job && project.final.locked;
  const needsAccount = useNeedsAccount() && !project.isSample;
  const director = useDirector();
  const name = director ? firstName(director.name) : 'your director';
  // Signed at the end, always on the free one. `director` is what makes it change when they pick somebody else.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const signed = useMemo(() => directorCredit(), [director]);
  const keepsCredit = !!price.price?.free;
  const credit = state.noCredit && !keepsCredit ? undefined : signed;

  const shotFor = project.formats[0];
  const toggle = (format: Format) => {
    haptic.select();
    const next = state.formats.includes(format) ? state.formats.filter((f) => f !== format) : [...state.formats, format];
    // The one it was shot for comes first: it's the one shown, named and rendered first.
    const order = [...FORMATS.map((f) => f.id)].sort((a, b) => Number(b === shotFor) - Number(a === shotFor));
    apply(project.id, (p) => setExportFormats(p, order.filter((f) => next.includes(f))));
  };

  const start = async () => {
    // Short of what it costs: say so now, not after minutes of rendering.
    const payFor = () => openPaywall({ back: `/project/${project.id}/export`, doing: 'export', due });
    if (due && due > balance) return payFor();
    // Before anything waits: wake the song's player while this is still the tap.
    const audio = onDevice ? prepareExportAudio(project.song) : undefined;
    const outcome = await runExport(project.id, audio);
    if (outcome === 'unpaid') payFor();
    if (outcome === 'needServer') router.push('/account');
    if (outcome === 'done') haptic.success();
  };

  // A free hook finishes by itself: they kept the take, so there's nothing left to ask. It waits a moment for
  // the words to be heard, and only where the file can be written without a tap.
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    let on = true;
    void canMakeClips().then((yes) => on && setQuiet(yes));
    return () => {
      on = false;
    };
  }, []);
  const [late, setLate] = useState(false);
  const hearing = !!project.hook && project.songReadState === 'reading' && !late;
  useEffect(() => {
    if (!hearing) return;
    const timer = setTimeout(() => setLate(true), WORDS_MS);
    return () => clearTimeout(timer);
  }, [hearing]);
  // Shot before they signed in: nobody has heard the song yet. The words belong on it, so that's first.
  const open = useServer((x) => x.status === 'on');
  const noAccounts = useAccount((a) => a.status === 'none');
  const joined = noAccounts || (open && (owner || paidOnServer(project)));
  useEffect(() => {
    if (project.hook && !latest && joined) hearSong(project.id);
  }, [project.hook, project.id, latest, joined]);
  const byItself = !!project.hook && joined && editable && !latest && quiet && !needsAccount && due === 0;
  const went = useRef(false);
  const go = useEffectEvent(() => void start());
  useEffect(() => {
    if (!byItself || hearing || went.current) return;
    went.current = true;
    go();
  }, [byItself, hearing]);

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
      : [note, due && balance ? `You have ${usd(balance)}.` : ''].filter(Boolean).join(' ');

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
              Your first one&apos;s free. It stays right here while you do.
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
      <PlayerView project={project} effects credit={state.done ? undefined : credit} maxHeight={state.done ? undefined : Math.round(height * 0.44)} label={state.done && latest ? `v${latest.n}, exported` : latest ? `v${latest.n + 1}, not exported yet` : 'Final edit'} />

      {state.done ? (
        <>
          {latest ? (
            <View style={stageStyles.block}>
              <SectionTitle detail={latest.changes.length ? latest.changes.join('. ') : 'Tap one to save it or send it straight to an app.'}>Your video</SectionTitle>
              <TitleField value={versionTitle(latest)} onChange={(title) => apply(project.id, (p) => renameVersion(p, latest.id, title))} label="Title of this video" />
              <VersionFiles project={project} version={latest} />
            </View>
          ) : null}
          <Posts project={project} />
          <NextPart project={project} price={owner ? undefined : usd(PRICE.hook)} />
          <ShootEdits project={project} />
          {owner ? <SwitchByHand project={project} /> : null}
          {anime ? <AnimeCard title="Same song, in anime" line="A quick one to post next to it. No camera." price={owner ? undefined : usd(PRICE.anime)} onPress={() => router.push(newAnime(project.song!, { from: project.range?.start }) as never)} /> : null}
          {anime ? <AnimeCard title="Same song, as a video game" line="You in an open world, missions from your lyrics." picture="game" price={owner ? undefined : usd(PRICE.anime)} onPress={() => router.push(newAnime(project.song!, { from: project.range?.start, style: 'game' }) as never)} /> : null}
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
              detail={`${phoneSize ? 'This phone renders one this long at 720p.' : '720p and 1080p render here.'} ${canUpscale ? `1440p and 4K get upscaled after the render${owner ? '' : `, ${usd(PRICE.size)} for each half minute of finished video`}.` : needsAccount ? '1440p and 4K open once you sign in.' : '1440p and 4K are upscaled on the studio server, once you connect it under Account.'} Always 24 fps.`}>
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

          <View style={styles.credit}>
            <View style={stageStyles.flex}>
              <T v="callout">{`Directed by ${signed.by}`}</T>
              <T v="caption" c="smoke">
                {keepsCredit ? `${name === 'your director' ? 'Your director' : name} signs the end of the free one.` : `On the last second and a half, with ${signed.link}.`}
              </T>
            </View>
            <Toggle value={!!credit} onChange={(on) => apply(project.id, (p) => setCredit(p, on))} label={`Directed by ${signed.by} at the end`} disabled={!editable || keepsCredit} />
          </View>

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
          {owner ? <SwitchByHand project={project} /> : null}
          <VersionsList project={project} />
        </>
      )}
    </StageScreen>
  );
}

/** How long a free hook waits for its words before it goes without them. */
const WORDS_MS = 14_000;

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

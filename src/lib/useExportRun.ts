import { router } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';

import { exportTotal, exportWords } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { latestVersion } from '@/engine/versions';
import { useAccount, useExportPrice, useNeedsAccount, useOwner } from '@/live/account';
import { showPrice } from '@/live/prices';
import { paidOnServer, useServer, useUpscaleLooks } from '@/live/session';
import { canExport, prepareExportAudio } from '@/media/exporter';
import { canMakeClips } from '@/media/reveal';

import { type ExportOutcome, makeAhead, runExport, runs, upscaleFactor, upscalesOnServer } from './exportRun';
import { haptic } from './haptics';
import { aimAll, useAiming } from './aim';
import { hearPart, hearSong } from './hear';
import { openPaywall } from './paying';

/** How long a hook waits for its words before it's made without them. They're heard while it's being shot, so it hardly ever does. */
const WORDS_MS = 9000;

/**
 * Getting a video made: what it costs, whether anything's in the way, and starting it. The export page and a hook's
 * post both go by this, so there's one price and one way to pay it. `post`: this is the post itself, so whenever what's
 * on it changes it gets made again. On the export page only the first one goes by itself: after that they're picking.
 */
export function useExportRun(project: Project, { post }: { post?: boolean } = {}) {
  const balance = useApp((s) => s.balance);
  const owner = useOwner();
  const needsAccount = useNeedsAccount() && !project.isSample;
  const looks = useUpscaleLooks();
  const state = project.exportState;
  const onDevice = canExport();
  // 1440p and 4K come from the studio server. Without one they can't be picked.
  const upscaling = onDevice && upscalesOnServer(state.resolution) && looks.length > 0;
  const latest = latestVersion(project);
  // One price, all of it, for the button, the line above it and what the director says.
  const price = useExportPrice(project, upscaling ? { factor: upscaleFactor(state.resolution, runs(project)), look: state.upscaler ?? 'clean' } : undefined);
  const words = price.price && exportWords(price.price, { version: latest ? latest.n + 1 : 1, picked: `${state.resolution}${state.upscaler === 'detail' ? ' with max detail' : ''}` });
  const due = price.price ? exportTotal(price.price) : undefined;
  const note = words?.note;
  useEffect(() => showPrice(project.id, price.price, note));
  const editable = !state.done && !project.job && project.final.locked;
  /** It didn't come out, or the studio couldn't be asked: from here it's their tap. */
  const [stuck, setStuck] = useState(() => project.lastJob?.stage === 'export' && project.lastJob.how !== 'done');

  /** Short of what it costs: say so now, not after minutes of rendering. */
  const payFor = () => openPaywall({ back: `/project/${project.id}/export`, doing: 'export', due });
  /** `behind`: it runs under something that's playing. Call it from a tap where the browser records instead of writing the file. */
  const make = async (opts: { behind?: boolean; pay?: () => void } = {}): Promise<ExportOutcome> => {
    const pay = opts.pay ?? payFor;
    if (due && due > balance) {
      pay();
      return 'unpaid';
    }
    // Before anything waits: wake the song's player while this is still the tap.
    const audio = onDevice && !opts.behind ? prepareExportAudio(project.song) : undefined;
    const outcome = await runExport(project.id, audio, { behind: opts.behind });
    if (outcome === 'unpaid') pay();
    if (outcome === 'needServer') router.push('/account');
    if (outcome === 'done') haptic.success();
    return outcome;
  };
  const start = (opts?: Parameters<typeof make>[0]): Promise<void> => make(opts).then((outcome) => setStuck(outcome === 'failed'));

  // Whether this browser can write the file by itself, with nobody tapping anything. Unknown until it has said.
  const [writes, setWrites] = useState<boolean>();
  useEffect(() => {
    let on = true;
    void canMakeClips().then((yes) => on && setWrites(yes));
    return () => {
      on = false;
    };
  }, []);

  // The words go on it, so it waits a moment for them. They're heard before anybody signs in; the whole song is
  // for the director, once they have.
  const open = useServer((x) => x.status === 'on');
  const noAccounts = useAccount((a) => a.status === 'none');
  const joined = noAccounts || (open && (owner || paidOnServer(project)));
  const [late, setLate] = useState(false);
  // The close-ups wait for where their face is too: that's a second or two, on this device.
  const aiming = useAiming(project.takes.map((t) => t.id));
  const hearing = !!project.hook && (project.partRead === 'reading' || aiming) && !late;
  useEffect(() => {
    if (!hearing) return;
    const timer = setTimeout(() => setLate(true), WORDS_MS);
    return () => clearTimeout(timer);
  }, [hearing]);
  useEffect(() => {
    if (!project.hook || latest) return;
    hearPart(project.id);
    // One that came back after a crash, or from before this, hasn't been looked through.
    void aimAll(project.id);
    if (joined) hearSong(project.id);
  }, [project.hook, project.id, latest, joined]);

  // Nothing left to ask: they kept the take, and it's free or it's paid for. So it goes by itself.
  const byItself = !!project.hook && joined && editable && !!writes && !needsAccount && due === 0 && !stuck && (post || !latest);
  const go = useEffectEvent(() => make({ behind: true }));
  useEffect(() => {
    if (byItself && !hearing) void go().then((outcome) => setStuck(outcome === 'failed'));
  }, [byItself, hearing]);

  // Nobody's signed in yet: it gets made anyway, so it's there the moment they are. Whatever changes on it, again.
  const early = !!project.hook && !!post && needsAccount && editable && !!writes && !hearing;
  const { song, fx, title } = project;
  useEffect(() => {
    if (early) void makeAhead(project.id);
  }, [early, project.id, song, fx, title]);

  return { owner, needsAccount, onDevice, looks, upscaling, latest, price, words, due, balance, editable, joined, writes, hearing, byItself, stuck, start, clear: () => setStuck(false) };
}

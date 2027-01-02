import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { BoardStrip } from '@/components/board/Storyboard';
import { Check, ChevronDown, ChevronUp, Film, UsersRound, type LucideIcon } from '@/components/icons';
import { PartPick } from '@/components/PartPick';
import { Press } from '@/components/Press';
import { SetGuide3D } from '@/components/SetGuide3D';
import { T } from '@/components/T';
import { partOpen } from '@/engine/actions';
import { currentStage } from '@/engine/stages';
import { guideNow } from '@/engine/bits';
import { filming, friendFilms, friendName, setFilming, withoutFriend, type Filming } from '@/engine/crew';
import { nextActions } from '@/engine/director';
import { approvePhone, approveSpot, onSet, type OnSet } from '@/engine/onSet';
import { fillPlan, planReady, planSoFar, type PlanItem } from '@/engine/planTalk';
import { useApp } from '@/engine/store';
import { storyboard } from '@/engine/storyboard';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { lockPlanNow } from '@/lib/planLock';
import { nextStep, rollTake } from '@/lib/runSet';
import { runAction } from '@/lib/useRunAction';
import { firstName } from '@/lib/names';
import { faceMe, filmThem, flipCamera, setShowing, setTogether, setView, stopFilming, useCall } from '@/live/call';
import { useServer } from '@/live/session';
import { useWatches } from '@/live/showing';
import { color, radius, space } from '@/theme/tokens';

import { FADE } from './fade';
import type { TakeChoice } from './KeepOrAgain';
import { ShownPicks } from './ShownPicks';

// What you two are working on, on the call itself: the plan filling in while you talk, the storyboard
// when it's written, then one step at a time on set. Everything the director can call out loud is a
// button here too, so nobody has to say it.

export interface Step {
  label: string;
  run: () => void;
  busy?: boolean;
  icon?: LucideIcon;
  /** Something they can do, when talking is the thing to do. */
  soft?: boolean;
}

/**
 * The one thing to do now, and the other way to go. `main` is pink unless it's `soft`; everything else is quiet.
 * A take that's in is a choice of two (`take`).
 */
export function useCallStep(project: Project | undefined): { main?: Step; other?: Step; take?: TakeChoice } {
  const filming = useCall((s) => s.filming);
  const { clips: canShow } = useWatches();
  const facing = useCall((s) => s.facing);
  const camera = useCall((s) => s.camera);
  const writing = useServer((s) => !!project && !!s.thinking[project.id]);
  const watching = useServer((s) => !!project && s.watching === project.id);
  const go = (path: string) => () => {
    setView('mini');
    router.push(path as never);
  };
  if (!project) return { main: { label: 'Bring your song', run: go('/new') } };
  if (filming) return { main: { label: "That's enough of it", icon: Check, run: () => stopFilming() }, other: { label: 'Never mind', run: () => stopFilming(false) } };
  const id = project.id;
  const { apply } = useApp.getState();

  if (currentStage(project)?.id === 'looks' && !project.planApproved) {
    if (writing) return { main: { label: 'Laying out your storyboard', busy: true, run: () => {} } };
    if (planReady(project)) return { main: { label: 'Lock the plan', run: () => void lockPlanNow(id, { spoken: true }) }, other: { label: 'Look it over first', run: go(`/project/${id}`) } };
    // Still talking: that's the thing to do, so nothing's pink. Once there's a video up, the plan has the way to another one.
    // The song's been heard, so they can hand it over at any point: what they haven't said, the director picks.
    const handOver = () => {
      haptic.select();
      apply(id, fillPlan);
      lockPlanNow(id, { spoken: true });
    };
    return { main: project.song?.analyzed ? { label: 'You plan the rest', soft: true, run: handOver } : canShow && !project.shown ? { label: 'Show a video', icon: Film, soft: true, run: () => setShowing(true) } : undefined, other: { label: 'Type the plan instead', run: go(`/project/${id}`) } };
  }

  const now = onSet(project);
  const friend = friendFilms(project);
  switch (now?.step) {
    case 'board':
      return { main: { label: "Let's shoot", run: () => nextStep(id) }, other: { label: 'See the whole board', run: go(`/project/${id}/board`) } };
    case 'background':
      return { main: { label: `Pick scene ${now.scene + 1}'s background`, run: go(`/project/${id}/looks`) } };
    case 'spot':
      return {
        main:
          camera && facing === 'user'
            ? { label: 'Show them the spot', run: () => void flipCamera() }
            : {
                label: "That's the spot",
                icon: Check,
                run: () => {
                  haptic.success();
                  apply(id, approveSpot);
                  // A friend keeps the phone on them. Alone, it gets set down facing them.
                  if (!friend) void faceMe();
                },
              },
        other: { label: `Just roll scene ${now.scene + 1}`, run: () => rollTake(id) },
      };
    case 'phone':
      return {
        main: {
          label: friend ? "We're set" : "Phone's set",
          icon: Check,
          run: () => {
            haptic.success();
            apply(id, approvePhone);
          },
        },
        other: { label: `Just roll scene ${now.scene + 1}`, run: () => rollTake(id) },
      };
    case 'roll':
      return { main: { label: 'Roll it', run: () => rollTake(id) } };
    case 'check': {
      const last = now.scene + 1 === now.of;
      return {
        take: {
          verdict: now.verdict ?? (watching ? undefined : 'keep'),
          onKeep: () => nextStep(id),
          onAgain: () => rollTake(id),
          hint: last ? 'That was the last scene' : `On to scene ${now.scene + 2}`,
        },
      };
    }
    case 'wrap':
      return { main: { label: "That's a wrap, cut it", run: () => nextStep(id) } };
  }

  const next = nextActions(project).primary;
  return next
    ? {
        main: {
          label: next.label,
          run: () => {
            setView('mini');
            runAction(id, next);
          },
        },
      }
    : {};
}

/** The scene's setup in 3D, open or not. It closes by itself when the shoot moves on to another scene. */
export function useSetup(project: Project | undefined): { open: boolean; toggle: () => void } {
  const [openFor, setOpenFor] = useState<number>();
  const now = project && onSet(project);
  const here = now && now.step !== 'board' && now.step !== 'wrap' && project.guides?.[now.scene] ? now.scene : undefined;
  const open = here !== undefined && openFor === here;
  return { open, toggle: () => setOpenFor(open ? undefined : here) };
}

/** The card above the captions: the plan so far, the board, or the scene that's up. */
export function CallWork({ project, setup }: { project: Project; setup: ReturnType<typeof useSetup> }) {
  const writing = useServer((s) => !!s.thinking[project.id]);
  const together = useCall((s) => s.together);
  if (currentStage(project)?.id === 'looks' && !project.planApproved)
    return (
      <View style={styles.plan}>
        {/* Up while the video is, and until they've said what they want from it. */}
        {together || !project.wants?.length ? <ShownPicks project={project} onCall onAnother={() => setShowing(true)} /> : null}
        <PlanTalk project={project} writing={writing} together={together} />
      </View>
    );
  const now = onSet(project);
  if (!now) return project.job ? <Working label={project.job.label} progress={project.job.progress} /> : null;
  if (now.step === 'board') return <BoardStrip board={storyboard(project)} format={project.formats[0] ?? '9:16'} height={152} />;
  if (now.step === 'wrap') return null;
  return <SetCard project={project} now={now} setup={setup} />;
}

/** How long the part stays up after the director writes it down, to see it and slide it. */
const PART_UP_MS = 9000;

/**
 * The plan, and the part of the song when that's what they're on: they can say it or slide it. It opens by itself when
 * it's the next thing to know, and once more when the director's written it down, so they see it landed right.
 */
function PlanTalk({ project, writing, together }: { project: Project; writing: boolean; together: boolean }) {
  const items = planSoFar(project);
  const part = items.find((x) => x.id === 'part')?.value;
  const next = items.find((x) => x.needed && !x.value)?.id === 'part';
  /** They opened it or closed it themselves, for the part it is now. */
  const [said, setSaid] = useState<{ open: boolean; part?: string }>();
  const [was, setWas] = useState(part);
  const [fresh, setFresh] = useState(false);
  if (was !== part) {
    setWas(part);
    setFresh(!!part);
  }
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(false), PART_UP_MS);
    return () => clearTimeout(timer);
  }, [fresh, part]);
  const can = partOpen(project) && !!project.song?.analyzed && !writing && !together;
  const open = can && (said && (said.open || said.part === part) ? said.open : next || fresh);
  return (
    <>
      <PlanChips project={project} writing={writing} onPart={can ? () => setSaid({ open: !open, part }) : undefined} partUp={open} />
      {open ? (
        <View style={styles.card}>
          <View style={styles.partTop}>
            <T v="callout" style={styles.flex}>
              Which part?
            </T>
            <Press onPress={() => setSaid({ open: false, part })} hitSlop={8} style={styles.partDone} accessibilityLabel="That's the part">
              <T v="callout">{part ? "That's it" : 'Not yet'}</T>
            </Press>
          </View>
          <PartPick project={project} onCall />
        </View>
      ) : null}
    </>
  );
}

/** The plan filling in while they talk. What's still missing shows as an open outline, not as a to-do list. */
function PlanChips({ project, writing, onPart, partUp }: { project: Project; writing: boolean; onPart?: () => void; partUp: boolean }) {
  const { clips: canShow } = useWatches();
  const together = useCall((s) => s.together);
  // Until there's one up or the plan's ready, the button under this says it. While one's up, it's with the picks.
  const more = canShow && !writing && !together && !project.shown?.watching ;
  const items = planSoFar(project).filter((x) => x.value || x.needed);
  const landed = useLanded(items);
  const strip = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const starts = useRef<Partial<Record<PlanItem['id'], number>>>({});
  // What they just said is the thing to see, wherever it is in the row.
  useEffect(() => {
    const x = landed && starts.current[landed];
    if (x !== undefined) strip.current?.scrollTo({ x: Math.max(0, x - space.l), animated: true });
  }, [landed]);
  return (
    <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={[styles.bleed, FADE]} contentContainerStyle={styles.chips} accessibilityLabel={`The plan so far: ${items.filter((x) => x.value).map((x) => `${x.label} ${x.value}`).join(', ') || 'nothing yet'}`}>
      {items.map((x) => (
        <Press
          key={x.id}
          onLayout={(e) => {
            starts.current[x.id] = e.nativeEvent.layout.x;
          }}
          // The part opens to slide. The video they showed is a tap away for as long as it's up.
          onPress={() => (x.id === 'part' ? onPart?.() : setTogether(true))}
          disabled={x.id === 'part' ? !onPart : x.id !== 'feel' || !project.shown?.saw || project.shown.from === 'camera'}
          scaleTo={x.id === 'feel' || x.id === 'part' ? 0.97 : 1}
          accessibilityState={x.id === 'part' ? { expanded: partUp } : undefined}
          style={[styles.chip, x.value ? styles.chipIn : styles.chipOpen, (landed === x.id || (x.id === 'part' && partUp)) && styles.chipNew, writing && styles.dim]}>
          <T v="micro" c={landed === x.id ? 'chalk' : x.value ? 'smoke' : 'ash'}>
            {x.label}
          </T>
          {x.value ? (
            // One line while a video's up, so the row stays put under it.
            <T v="callout" numberOfLines={together ? 1 : 2}>
              {x.value}
            </T>
          ) : null}
        </Press>
      ))}
      {more ? (
        <Press onPress={() => setShowing(true)} style={[styles.chip, styles.chipIn, styles.show]} accessibilityLabel={project.shown ? 'Show them another video' : 'Show them a video'}>
          <Film size={16} color={color.chalk} />
          <T v="callout">{project.shown ? 'Show another' : 'Show a video'}</T>
        </Press>
      ) : null}
    </ScrollView>
  );
}

/** How long a part of the plan stays lit after it goes in. */
const LIT_MS = 2200;

/** The part of the plan that was just written down, for a moment. */
function useLanded(items: PlanItem[]): PlanItem['id'] | undefined {
  const before = useRef<Partial<Record<PlanItem['id'], string>>>(undefined);
  const [landed, setLanded] = useState<PlanItem['id']>();
  const now = items.map((x) => `${x.id}=${x.value ?? ''}`).join('\n');
  useEffect(() => {
    const was = before.current;
    before.current = Object.fromEntries(items.map((x) => [x.id, x.value]));
    // What was there when the call started isn't news.
    const fresh = was && items.find((x) => x.value && x.value !== was[x.id])?.id;
    if (!fresh) return;
    setLanded(fresh);
    const timer = setTimeout(() => setLanded(undefined), LIT_MS);
    return () => clearTimeout(timer);
    // `now` is what the items say; the list itself is a new one every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  return landed;
}

const STEPS = [
  { id: 'spot', label: 'Spot' },
  { id: 'phone', label: 'Phone' },
  { id: 'roll', label: 'Roll' },
] as const;

/** Alone, on a stand that turns with them, or with a friend holding the phone. Left out, it's the friend that comes or goes. */
function changeHands(project: Project, how?: Filming) {
  const was = filming(project);
  if (how === was) return;
  const friend = how ? how === 'friend' : was !== 'friend';
  haptic.select();
  useApp.getState().apply(project.id, (p) => (how ? setFilming(p, how) : friend ? setFilming(p, 'friend') : withoutFriend(p)));
  if (friend) void filmThem();
  else if (was === 'friend' && onSet(project)?.step === 'phone') void faceMe();
}

/** A line and who it's for, once there are two of them. */
function Says({ to, children }: { to?: string; children: string }) {
  return (
    <T v="body">
      {to ? (
        <T v="body" c="smoke">
          {`${to}: `}
        </T>
      ) : null}
      {children}
    </T>
  );
}

/** The scene that's up: which step it's on, and the one line that matters for it. The full setup in 3D is a tap away. */
function SetCard({ project, now, setup }: { project: Project; now: OnSet; setup: ReturnType<typeof useSetup> }) {
  const guide = guideNow(project, now.scene);
  const at = now.step === 'check' ? STEPS.length : Math.max(0, STEPS.findIndex((x) => x.id === now.step));
  const friend = friendFilms(project);
  const them = friendName(project);
  const watching = useServer((s) => s.watching === project.id);
  const director = useCall((s) => s.name);
  const line = now.step === 'spot' ? (now.bring ? `Have with you: ${now.bring}. ${now.stand ?? ''}` : now.stand) : now.step === 'phone' ? now.phone : now.step === 'check' ? (now.note ?? `Take ${now.takes} is saved.${watching ? ` ${director ? firstName(director) : 'Your director'}'s checking it.` : ''}`) : now.frame && `${now.frame}. Say "roll it" when you're ready.`;
  const Icon = setup.open ? ChevronUp : ChevronDown;
  return (
    <View style={styles.card}>
      <Press onPress={setup.toggle} disabled={!guide} style={styles.cardTop} accessibilityRole="button" accessibilityState={{ expanded: setup.open }} accessibilityLabel={`Scene ${now.scene + 1} of ${now.of}, ${now.title}. ${setup.open ? 'Hide' : 'See'} the setup`}>
        <View style={styles.flex}>
          <T v="micro" c="smoke">{`Scene ${now.scene + 1} of ${now.of}${now.shot ? ` · ${now.shot}` : ''}`}</T>
          <T v="callout" numberOfLines={1}>
            {now.title}
          </T>
        </View>
        {guide ? <Icon size={18} color={color.smoke} /> : null}
      </Press>
      {setup.open && guide ? <SetGuide3D key={now.scene} guide={guide} height={friend ? 180 : 210} how={filming(project)} onHow={(how) => changeHands(project, how)} /> : null}
      <View style={styles.steps}>
        {STEPS.map((x, i) => (
          <View key={x.id} style={[styles.step, i === at && styles.stepOn]} accessibilityLabel={`${x.label}${i < at ? ', done' : i === at ? ', now' : ''}`}>
            {i < at ? <Check size={12} color={color.success} strokeWidth={3} /> : null}
            <T v="micro" c={i === at ? 'chalk' : i < at ? 'smoke' : 'ash'}>
              {x.label}
            </T>
          </View>
        ))}
      </View>
      {line ? <Says to={!friend || now.step === 'check' ? undefined : now.step === 'phone' ? them : 'You'}>{line}</Says> : null}
      {now.move && !setup.open && (now.step === 'roll' || (friend && now.step === 'phone')) ? <Says to={friend && now.step === 'roll' ? them : undefined}>{now.move}</Says> : null}
      {now.step === 'phone' && now.light && !(friend && setup.open) ? (
        <T v="caption" c="smoke">
          {`${now.light.charAt(0).toUpperCase()}${now.light.slice(1)}.`}
        </T>
      ) : null}
      {setup.open ? null : (
        <Press onPress={() => changeHands(project)} hitSlop={6} style={[styles.hands, friend && styles.handsOn]} accessibilityRole="switch" accessibilityState={{ checked: friend }} accessibilityLabel="A friend is filming">
          <UsersRound size={14} color={friend ? color.stage : color.chalk} />
          <T v="micro" c={friend ? 'stage' : 'chalk'}>
            {friend ? (project.crew?.name ? `${them} films` : 'A friend films') : 'Got a friend to film?'}
          </T>
        </Press>
      )}
    </View>
  );
}

/** Something's rendering: what it is and how far along, so "go chill" has something behind it. */
function Working({ label, progress }: { label: string; progress: number }) {
  const pct = Math.round(progress * 100);
  return (
    <View style={styles.card} accessibilityLabel={`${label}, ${pct} percent`}>
      <View style={styles.workTop}>
        <T v="callout" style={styles.flex} numberOfLines={1}>
          {label}
        </T>
        <T v="callout" c="smoke" style={styles.tabular}>{`${pct}%`}</T>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  tabular: { fontVariant: ['tabular-nums'] },
  plan: { gap: space.m },
  show: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  bleed: { flexGrow: 0, marginHorizontal: -space.l },
  chips: { gap: space.s, paddingHorizontal: space.l, alignItems: 'stretch' },
  chip: { minHeight: 52, maxWidth: 210, justifyContent: 'center', gap: 2, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.m, borderWidth: 1 },
  chipIn: { backgroundColor: color.scrim, borderColor: color.hairlineStrong },
  chipNew: { borderColor: color.chalk, backgroundColor: color.rig },
  chipOpen: { borderStyle: 'dashed', borderColor: color.hairlineStrong, backgroundColor: 'rgba(0,0,0,0.35)' },
  dim: { opacity: 0.6 },
  partTop: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  partDone: { minHeight: 32, justifyContent: 'center' },
  card: { gap: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: 'rgba(7,7,10,0.78)', borderWidth: 1, borderColor: color.hairlineStrong },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  steps: { flexDirection: 'row', gap: 6 },
  step: { flex: 1, minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: radius.s },
  stepOn: { backgroundColor: color.rig },
  hands: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  handsOn: { backgroundColor: color.chalk, borderColor: color.chalk },
  workTop: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  track: { height: 4, borderRadius: 2, backgroundColor: color.rig, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.accent },
});

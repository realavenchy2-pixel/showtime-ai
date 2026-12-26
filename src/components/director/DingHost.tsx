import { router, usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { X } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { animeBusy, animeSays } from '@/engine/anime';
import { dingLine } from '@/engine/director';
import { useApp } from '@/engine/store';
import type { Project, StageId } from '@/engine/types';
import { chime, notifyOutside } from '@/lib/chime';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { useCall } from '@/live/call';
import { director } from '@/live/cast';
import { useServer } from '@/live/session';
import { color, maxWidth, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';

/** Shorter than this they never left, so there's nothing to call them back for. */
const WORTH_A_DING_MS = 5000;
/** One job often starts the next: it's only done when nothing follows. */
const SETTLE_MS = 1200;
const SHOWN_MS = 12_000;

interface Ding {
  key: number;
  projectId: string;
  text: string;
  go: string;
}

/**
 * "Go chill, I'll ding you." Watches what's being made, and when it's the artist's move again: a chime,
 * the director's face with one line, and a notification if they're somewhere else. On a call the
 * director says it out loud, so the chime is enough.
 */
export function DingHost() {
  const insets = useSafeAreaInsets();
  const [ding, setDing] = useState<Ding>();
  const path = usePathname();
  /** Looking at that video already: the page shows it, so the chime is enough. */
  const isOn = useEffectEvent((projectId: string) => path.startsWith(`/project/${projectId}`));

  useEffect(() => {
    /** What's running, by project, and since when. */
    const running = new Map<string, { stage: StageId | 'plan' | 'anime'; at: number }>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let key = 0;
    const back = (projectId: string, was: { stage: StageId | 'plan' | 'anime'; at: number }) => {
      if (Date.now() - was.at < WORTH_A_DING_MS) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        const p = useApp.getState().projects[projectId];
        const text = !p || p.job ? undefined : was.stage === 'anime' ? (p.anime && !animeBusy(p.anime) ? animeSays(p) : undefined) : was.stage === 'plan' ? (p.planApproved ? 'Your storyboard is ready.' : undefined) : dingLine(p);
        if (!text) return;
        chime();
        haptic.success();
        const go = p?.anime ? `/project/${projectId}/anime` : was.stage === 'plan' ? `/project/${projectId}/board` : was.stage === 'export' ? `/project/${projectId}/export` : `/project/${projectId}`;
        const call = useCall.getState();
        // On the line about this video, they tell you themselves.
        if (call.projectId === projectId && (call.status === 'live' || call.status === 'connecting')) return;
        notifyOutside(`${firstName(director()?.name ?? 'Your director')}: ${text}`, () => router.push(go as never));
        if (!isOn(projectId)) setDing({ key: ++key, projectId, text, go });
      }, SETTLE_MS);
      timers.add(timer);
    };
    const look = (projects: Record<string, Project>, thinking: Record<string, boolean>) => {
      for (const p of Object.values(projects)) {
        if (p.isSample) continue;
        const now = p.job ? p.job.stage : p.anime ? (animeBusy(p.anime) ? 'anime' : undefined) : thinking[p.id] && !p.planApproved ? 'plan' : undefined;
        const was = running.get(p.id);
        if (now && !was) running.set(p.id, { stage: now, at: Date.now() });
        // The next job in the same run: it's all one wait.
        else if (now && was) was.stage = now;
        else if (was) {
          running.delete(p.id);
          back(p.id, was);
        }
      }
    };
    const check = () => look(useApp.getState().projects, useServer.getState().thinking);
    check();
    const stops = [useApp.subscribe(check), useServer.subscribe(check)];
    return () => {
      stops.forEach((stop) => stop());
      timers.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    if (!ding) return;
    const timer = setTimeout(() => setDing(undefined), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [ding]);

  if (!ding) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + space.s }]}>
      <Animated.View key={ding.key} entering={FadeInUp.duration(220)} exiting={FadeOutUp.duration(150)} style={styles.banner} accessibilityLiveRegion="assertive">
        <Press
          onPress={() => {
            setDing(undefined);
            router.push(ding.go as never);
          }}
          scaleTo={0.99}
          style={styles.main}
          accessibilityLabel={`${ding.text} Open it`}>
          <DirectorAvatar size={40} />
          <View style={styles.words}>
            <T v="micro" c="ash">
              {firstName(director()?.name ?? 'Your director')}
            </T>
            <T v="callout" numberOfLines={2}>
              {ding.text}
            </T>
          </View>
        </Press>
        <Press onPress={() => setDing(undefined)} hitSlop={8} style={styles.close} accessibilityLabel="Close">
          <X size={18} color={color.smoke} />
        </Press>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Over a call too, and under nothing.
  wrap: { position: 'absolute', left: 0, right: 0, zIndex: 85, alignItems: 'center', paddingHorizontal: space.m },
  banner: { width: '100%', maxWidth, flexDirection: 'row', alignItems: 'center', borderRadius: radius.l, backgroundColor: color.rig, borderWidth: 1, borderColor: color.hairlineStrong },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m },
  words: { flex: 1, minWidth: 0, gap: 2 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: space.xs },
});

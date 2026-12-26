import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { behindPlan } from '@/engine/behind';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { canShowBehind, makeBehind } from '@/media/behind';
import { saveToDevice } from '@/media/library';

import { Button } from '../Button';
import { ClipPlayer } from '../director/ClipPlayer';
import { Clapperboard, Share2 } from '../icons';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { showToast } from '../Toast';
import { stageStyles } from './StageChrome';

/**
 * The director calling the take, then that moment in the finished video: a post about how it got made,
 * out of what was already filmed. Only there when a scene rolled off a call.
 */
export function HowWeShotIt({ project }: { project: Project }) {
  const plan = useMemo(() => behindPlan(project), [project]);
  const [clip, setClip] = useState<{ url: string; blob: Blob }>();
  const [progress, setProgress] = useState<number>();
  const making = useRef<AbortController>(undefined);
  useEffect(() => () => making.current?.abort(), []);
  useEffect(() => () => void (clip && URL.revokeObjectURL(clip.url)), [clip]);
  if (!plan || !canShowBehind()) return null;

  const make = async () => {
    haptic.select();
    const stop = (making.current = new AbortController());
    setProgress(0);
    try {
      const { blob } = await makeBehind(project, plan, { signal: stop.signal, onProgress: (f) => !stop.signal.aborted && setProgress(f) });
      if (stop.signal.aborted) return;
      setClip({ blob, url: URL.createObjectURL(blob) });
      haptic.success();
    } catch (err) {
      if (!stop.signal.aborted) showToast((err as Error)?.message || "That one didn't come out. Try it again.");
    }
    if (!stop.signal.aborted) setProgress(undefined);
  };
  const save = async () => {
    if (!clip) return;
    const name = project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'showtime';
    const how = await saveToDevice(clip.blob, `${name}-how-we-shot-it.mp4`);
    if (how !== 'cancelled') showToast(how === 'shared' ? 'Sent' : 'Saved to your downloads');
  };

  const seconds = Math.round(plan.call.seconds + plan.end - plan.start);
  return (
    <View style={stageStyles.block}>
      <SectionTitle detail={`${firstName(plan.call.name)} calling the take, then the shot. ${seconds} seconds, upright, ready to post.`}>How we shot it</SectionTitle>
      {clip ? (
        <>
          <ClipPlayer url={clip.url} />
          <Button label="Save or post it" variant="secondary" icon={Share2} onPress={() => void save()} />
          <T v="caption" c="ash" style={{ textAlign: 'center' }}>
            It says AI director on it.
          </T>
        </>
      ) : (
        <Button label={progress === undefined ? 'Make the clip' : `Making it, ${Math.round(progress * 100)}%`} variant="secondary" icon={progress === undefined ? Clapperboard : undefined} disabled={progress !== undefined} onPress={() => void make()} />
      )}
    </View>
  );
}

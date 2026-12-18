import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Mic, MicOff, PhoneOff, ScanEye } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { endCall, setMuted, useCall } from '@/live/call';
import { directorCanSee, useServer } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

import { DirectorFace } from './DirectorFace';

/** What the director is doing right now, in a few words. */
function statusLine(s: ReturnType<typeof useCall.getState>, thinking: boolean): string {
  switch (s.status) {
    case 'connecting':
      return 'Getting your director on';
    case 'paused':
      return "Back after your take";
    case 'error':
      return s.error ?? 'The call dropped';
    case 'live':
      if (s.talking) return 'Talking';
      if (s.hearing) return 'Listening';
      if (thinking) return 'Thinking';
      return s.muted ? 'Your mic is off' : "Go ahead, I'm listening";
    default:
      return '';
  }
}

/**
 * The director, face to face, at the top of the conversation: their live face, what they're doing,
 * and the controls. Shown while a call is on, getting on, paused for a take, or dropped.
 */
export function DirectorCall({ project, onChange, onRetry }: { project: Project; onChange: () => void; onRetry: () => void }) {
  const call = useCall();
  const thinking = useServer((s) => !!s.thinking[project.id]);
  if (call.status === 'off' || call.projectId !== project.id) return null;
  const live = call.status === 'live';
  const canSee = directorCanSee(project) && !project.shootLocked;

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <DirectorFace style={[styles.face, call.talking && styles.faceTalking]} />
      <View style={styles.body}>
        <Press onPress={onChange} hitSlop={6} accessibilityLabel="Pick a different director" style={styles.nameRow}>
          <T v="label" numberOfLines={1}>
            {call.name ?? 'Your director'}
          </T>
          <T v="micro" c="ash">
            Change
          </T>
        </Press>
        <T v="caption" c={call.status === 'error' ? 'accentText' : 'smoke'} numberOfLines={2}>
          {statusLine(call, thinking)}
        </T>
        <View style={styles.controls}>
          {call.status === 'error' ? (
            <Press onPress={onRetry} style={[styles.pill, styles.pillStrong]} accessibilityLabel="Call your director back">
              <T v="callout">Call back</T>
            </Press>
          ) : (
            <Press
              onPress={() => {
                haptic.select();
                setMuted(!call.muted);
              }}
              disabled={!live}
              style={[styles.round, call.muted && styles.roundOff]}
              accessibilityRole="switch"
              accessibilityState={{ checked: !call.muted }}
              accessibilityLabel="Your mic">
              {call.muted ? <MicOff size={18} color={color.ink} /> : <Mic size={18} color={color.chalk} />}
            </Press>
          )}
          {canSee && call.status !== 'error' ? (
            <Press onPress={() => router.push(`/project/${project.id}/scout`)} style={styles.pill} accessibilityLabel="Show me your spots">
              <ScanEye size={16} color={color.chalk} />
              <T v="callout">Show me your spot</T>
            </Press>
          ) : null}
          <Press
            onPress={() => {
              haptic.select();
              endCall();
            }}
            style={styles.round}
            accessibilityLabel="Hang up">
            <PhoneOff size={18} color={color.chalk} />
          </Press>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: space.m, padding: space.m, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  face: { width: 96, height: 128, borderRadius: radius.m, borderWidth: 2, borderColor: 'transparent' },
  faceTalking: { borderColor: color.hairlineStrong },
  body: { flex: 1, gap: space.xs, justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.s },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.xs, flexWrap: 'wrap' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  roundOff: { backgroundColor: color.rig },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  pillStrong: { backgroundColor: color.flat },
});

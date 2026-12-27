import { Check } from '@/components/icons';
import { StyleSheet, View } from 'react-native';

import { videoRange } from '@/engine/actions';
import { estimateBudget } from '@/engine/agent';
import { formatTime, lookSummary } from '@/engine/director';
import { fxPack } from '@/engine/fx';
import { kindOf } from '@/engine/pricing';
import { shootTimeline } from '@/engine/production';
import { FRAMING_NAME } from '@/engine/shots';
import type { AttachmentKind, Message, Project } from '@/engine/types';
import { coverFor } from '@/lib/preview';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from '../director/DirectorAvatar';
import { Frame } from '../Frame';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { T } from '../T';

export function DirectorLine({ message, project, showAvatar, onFace }: { message: Message; project: Project; showAvatar: boolean; onFace?: () => void }) {
  const director = useDirector();
  return (
    <View style={styles.director}>
      <View style={styles.avatarSlot}>
        {showAvatar ? (
          <Press onPress={onFace} disabled={!onFace} hitSlop={6} accessibilityLabel={director ? `${director.name}. Change your director` : 'Your director'}>
            <DirectorAvatar size={32} />
          </Press>
        ) : null}
      </View>
      <View style={styles.directorBody}>
        {showAvatar ? (
          <T v="micro" c="ash">
            {`${director ? firstName(director.name) : 'Your director'}${message.call ? ', on the call' : director ? ', your director' : ''}`}
          </T>
        ) : null}
        <T v="body">{message.text}</T>
        {message.frameMediaId ? <MediaImage mediaId={message.frameMediaId} style={styles.frame} label="The frame this note is about" /> : null}
        {message.attachment ? <Attachment kind={message.attachment} project={project} /> : null}
      </View>
    </View>
  );
}

export function UserBubble({ message }: { message: Message }) {
  return (
    <View style={styles.userRow}>
      <View style={styles.bubble}>
        <T v="body">{message.text}</T>
      </View>
    </View>
  );
}

export function SystemLine({ message }: { message: Message }) {
  return (
    <View style={styles.system}>
      <T v="caption" c="ash" style={styles.center}>
        {message.text}
      </T>
    </View>
  );
}

function Attachment({ kind, project }: { kind: AttachmentKind; project: Project }) {
  switch (kind) {
    case 'takePlan':
      return <TakePlan project={project} />;
    case 'cutSummary':
      return <CutSummary project={project} />;
    case 'plan':
      // Until it's locked there's no plan to show, only a first guess at one.
      return project.planApproved ? <PlanCard project={project} /> : null;
    case 'shotsSummary':
      return <ShotsSummary project={project} />;
    case 'wrap': {
      const cover = coverFor(project);
      return <Frame kind={cover.kind} thumb={cover.thumb} label="Final, exported" relit style={styles.wrapFrame} />;
    }
    default:
      return null;
  }
}

/** Shots that cut well together. Checked off as takes come in. Shot scene by scene, it's the scenes. */
function TakePlan({ project }: { project: Project }) {
  const scenes = project.guides?.length ? shootTimeline(project) : [];
  if (scenes.length) {
    return (
      <View style={styles.card}>
        <T v="micro" c="ash">
          Your scenes
        </T>
        {scenes.map((s) => (
          <View key={s.index} style={styles.planRow}>
            <T v="label" c={s.shot ? 'ash' : 'chalk'} style={styles.planNum}>
              {s.index + 1}
            </T>
            <View style={styles.flex}>
              <T v="callout" c={s.shot ? 'smoke' : 'chalk'}>
                {s.title}
              </T>
              <T v="caption" c="ash">
                {[`${formatTime(s.start)}–${formatTime(s.end)}`, s.framing ? FRAMING_NAME[s.framing] : '', s.switched ? 'switched' : '', s.takes ? `${s.takes} ${s.takes === 1 ? 'take' : 'takes'}` : ''].filter(Boolean).join(' · ')}
              </T>
            </View>
            {s.shot ? <Check size={18} color={color.chalk} /> : null}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <T v="micro" c="ash">
        Shots that cut well together
      </T>
      {project.takePlan.map((t, i) => {
        const done = project.takes.length > i;
        return (
          <View key={`${t.angle}-${i}`} style={styles.planRow}>
            <T v="label" c={done ? 'ash' : 'chalk'} style={styles.planNum}>
              {i + 1}
            </T>
            <View style={styles.flex}>
              <T v="callout" c={done ? 'smoke' : 'chalk'}>
                {t.angle}
              </T>
              <T v="caption" c="ash">
                {scopeLine(project, t.scope)}
              </T>
            </View>
            {done ? <Check size={18} color={color.chalk} /> : null}
          </View>
        );
      })}
    </View>
  );
}

function scopeLine(p: Project, scope: string): string {
  const snippet = p.length === 'snippet' || (!!p.range && !!p.song && p.range.end < p.song.durationSec - 0.05);
  if (scope === 'Full song') return snippet ? 'Whole snippet' : p.length ? 'Whole video' : 'Full song';
  // Scenes have no hook: an extra angle goes wherever the artist wants one.
  return p.song?.sections.some((s) => s.scene) ? 'Any stretch you want' : scope;
}

function CutSummary({ project }: { project: Project }) {
  const song = project.song;
  if (!song) return null;
  const range = videoRange(project);
  const sections = song.sections.filter((s) => s.end > range.start + 0.01 && s.start < range.end - 0.01);
  const hooks = sections.some((s) => s.kind === 'hook');
  const shots = project.cut.segments.filter((g) => g.takeId).length;
  return (
    <View style={styles.card}>
      <View style={styles.strip}>
        {sections.map((s) => {
          const n = project.cut.segments.filter((g) => g.sectionId === s.id).length;
          return (
            <View key={s.id} style={[styles.stripPart, { flex: s.end - s.start }]}>
              <View style={[styles.stripBar, s.kind === 'hook' && styles.stripHook]}>
                {Array.from({ length: Math.max(0, n - 1) }, (_, i) => (
                  <View key={i} style={[styles.cutMark, { left: `${((i + 1) / n) * 100}%` }]} />
                ))}
              </View>
              {(s.end - s.start) / Math.max(1, range.end - range.start) > 0.08 ? (
                <T v="micro" c="ash" numberOfLines={1}>
                  {s.label}
                </T>
              ) : null}
            </View>
          );
        })}
      </View>
      <T v="caption" c="smoke">
        {`${shots} shots across ${formatTime(range.end - range.start)}.${hooks ? ' Hooks are the brighter bars.' : ''}`}
      </T>
    </View>
  );
}

function lengthLine(p: Project): string {
  const range = videoRange(p);
  // Until the first take, the video has a length but no start point yet.
  if (p.length && p.takes.length === 0) {
    return p.length === 'snippet' ? `Snippet, ${formatTime(range.end - range.start)} from wherever you start` : 'Full video, from wherever you start to the end';
  }
  if (p.range && p.song && range.end < p.song.durationSec - 0.05) return `${formatTime(range.end - range.start)} snippet, ${formatTime(range.start)} to ${formatTime(range.end)}`;
  return range.start > 0.05 ? `Full video, ${formatTime(range.start)} to the end` : `Full song, ${formatTime(range.end)}`;
}

/** The director's pitch: where it happens, the cutaways, the effects, and what it takes to render. */
function PlanCard({ project }: { project: Project }) {
  const budget = estimateBudget(project);
  const cutaways = project.broll.ideas.filter((i) => i.keep);
  const pack = fxPack(project.fx.pack, project.fx);
  const shots = project.cut.segments.filter((s) => s.takeId).length;
  const rows: { label: string; value: string }[] = [
    { label: 'Length', value: lengthLine(project) },
    { label: 'Looks', value: lookSummary(project) || 'Pick a look for every scene' },
    {
      label: 'B-roll',
      value: cutaways.length ? `${cutaways.length} ${cutaways.length === 1 ? 'cutaway' : 'cutaways'}: ${cutaways.map((i) => i.shot.split(',')[0].toLowerCase()).join('; ')}` : 'None',
    },
    { label: 'Effects', value: pack ? `${pack.title} pack at ${project.fx.intensity}` : 'Picked in the edit' },
    ...(shots
      ? [kindOf(project) === 'switched' ? { label: 'Switch', value: `${shots} shots, ${budget.switchFrames.toLocaleString('en-US')} frames at ${project.switchSettings.resolution}p` } : { label: 'Cut', value: `${shots} ${shots === 1 ? 'shot' : 'shots'}, right where you shot them` }]
      : [{ label: 'Shoot', value: 'Next. Record with the song playing, or upload clips' }]),
  ];
  return (
    <View style={styles.card}>
      {rows.map((row) => (
        <View key={row.label} style={styles.planLine}>
          <T v="micro" c="ash" style={styles.planLabel}>
            {row.label}
          </T>
          <T v="callout" c="chalk" style={styles.flex}>
            {row.value}
          </T>
        </View>
      ))}
    </View>
  );
}

function ShotsSummary({ project }: { project: Project }) {
  const flagged = project.shots.filter((s) => s.flag || s.status === 'failed');
  return (
    <View style={styles.card}>
      <View style={styles.grid}>
        {project.shots.map((s) => (
          <View
            key={s.id}
            accessibilityLabel={`Shot ${s.n}${s.flag ? ', needs a look' : ''}`}
            style={[styles.cell, s.flag || s.status === 'failed' ? styles.cellFlag : s.status === 'approved' ? styles.cellApproved : styles.cellReady]}
          />
        ))}
      </View>
      {flagged.map((s) => (
        <T key={s.id} v="caption" c="smoke">
          {`Shot ${s.n}: ${s.flag ?? s.error ?? "didn't render"}`}
        </T>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: 200, aspectRatio: 16 / 9, borderRadius: radius.m, marginTop: space.s, backgroundColor: color.flat },
  director: {
    flexDirection: 'row',
    gap: space.m,
    paddingVertical: space.xs,
  },
  avatarSlot: {
    width: 32,
  },
  directorBody: {
    flex: 1,
    gap: space.s,
  },
  userRow: {
    alignItems: 'flex-end',
    paddingVertical: space.xs,
  },
  bubble: {
    maxWidth: '82%',
    backgroundColor: color.flat,
    borderRadius: radius.l,
    borderBottomRightRadius: space.s,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  system: {
    paddingVertical: space.s,
    alignItems: 'center',
  },
  center: {
    textAlign: 'center',
  },
  card: {
    backgroundColor: color.curtain,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.hairline,
    padding: space.l,
    gap: space.m,
  },
  wrapFrame: {
    marginTop: space.xs,
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  planNum: {
    width: 22,
  },
  planLine: {
    flexDirection: 'row',
    gap: space.m,
    alignItems: 'baseline',
  },
  planLabel: {
    width: 56,
  },
  flex: {
    flex: 1,
  },
  strip: {
    flexDirection: 'row',
    gap: 3,
  },
  stripPart: {
    gap: space.xs,
  },
  stripBar: {
    height: 18,
    borderRadius: 4,
    backgroundColor: color.rig,
    overflow: 'hidden',
  },
  stripHook: {
    backgroundColor: color.smoke,
  },
  cutMark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: color.stage,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  cell: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  cellReady: {
    backgroundColor: color.smoke,
  },
  cellApproved: {
    backgroundColor: color.chalk,
  },
  cellFlag: {
    borderWidth: 2,
    borderColor: color.accent,
  },
});

import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionBlock } from '@/components/chat/ActionBlock';
import { Composer } from '@/components/chat/Composer';
import { DirectorLine, SystemLine, UserBubble } from '@/components/chat/Messages';
import { Dialog } from '@/components/Dialog';
import { CallButton } from '@/components/director/CallButton';
import { DirectorCard } from '@/components/director/DirectorCard';
import { DirectorPicker } from '@/components/director/DirectorPicker';
import { useRing } from '@/components/director/useRing';
import { useTalk } from '@/components/director/useTalk';
import { Images } from '@/components/icons';
import { PlayerView } from '@/components/player/PlayerView';
import { Press } from '@/components/Press';
import { SaveBanner } from '@/components/SaveBanner';
import { Header } from '@/components/Screen';
import { Slate } from '@/components/Slate';
import { T } from '@/components/T';
import { revisit, setAutonomy } from '@/engine/actions';
import { pathTitle } from '@/engine/production';
import { currentStage, STAGE_BY_ID, stagesToRedo } from '@/engine/stages';
import { useApp, useProject } from '@/engine/store';
import type { Message, Project, StageId } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { sendToDirector, useServer } from '@/live/session';
import { versionLabel } from '@/lib/preview';
import { useQuickLock } from '@/lib/quickLock';
import { useUnsaved } from '@/media/unsaved';
import { useRunAction } from '@/lib/useRunAction';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

/** Wide screens get the video on the left and the director on the right. */
const WIDE = 980;

export default function StudioScreen() {
  const { id, ring, go } = useLocalSearchParams<{ id: string; ring?: string; go?: string }>();
  const project = useProject(id);
  const apply = useApp((s) => s.apply);
  const thinking = useServer((s) => (id ? !!s.thinking[id] : false));
  const runAction = useRunAction(id);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [goingBack, setGoingBack] = useState<StageId | null>(null);
  const [picking, setPicking] = useState(false);
  const director = useDirector();
  const { can, onCall, talk } = useTalk();
  useRing(ring, id);
  useQuickLock(go, project);
  // Something isn't safe yet: on a phone, saying so and the next step come before the player.
  const loose = useUnsaved((s) => s.items.length > 0);

  if (!project) {
    return (
      <View style={[styles.page, { paddingTop: insets.top }]}>
        <Header title="Video not found" fallback="/" />
      </View>
    );
  }

  // Nothing to shoot, cut or switch: it has a page of its own.
  if (project.anime) return <Redirect href={`/project/${project.id}/anime`} />;

  // A sample shows how it works: the director only talks about the artist's own videos.
  const canTalk = can && !project.isSample && project.pipeline === 'live';
  const call = () => talk(project.id);
  const wide = width >= WIDE;
  const messages = [...project.messages].reverse();
  const redo = goingBack ? stagesToRedo(project, goingBack) : [];
  const stage = currentStage(project);
  const auto = project.autonomy === 'auto';
  const planning = stage?.id === 'looks' && !project.planApproved && !thinking;
  // Nothing to watch yet: on a phone the room goes to what to do next instead of an empty player.
  const noFootage = !project.isSample && project.takes.length === 0 && project.clips.length === 0;

  const autopilot = (
    <Press
      onPress={() => {
        haptic.select();
        apply(project.id, (p) => setAutonomy(p, auto ? 'ask' : 'auto'));
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: auto }}
      accessibilityLabel="Autopilot"
      accessibilityHint="On: the director keeps going and stops only where it needs you"
      style={[styles.auto, auto && styles.autoOn]}>
      <View style={[styles.dot, auto && styles.dotOn]} />
      <T v="micro" c={auto ? 'chalk' : 'smoke'}>
        Autopilot
      </T>
    </Press>
  );

  const mode = project.pipeline === 'live' ? 'live renders' : 'demo renders';
  const right = (
    <View style={styles.headerRight}>
      {/* The director is always one tap away, at every stage. */}
      <CallButton project={project} />
      <Press onPress={() => router.push(`/project/${project.id}/library`)} hitSlop={8} accessibilityLabel="Library: every image this video made" style={styles.libraryBtn}>
        <Images size={20} color={color.chalk} />
      </Press>
      {autopilot}
    </View>
  );
  const header = (
    <Header
      title={project.title}
      kicker={project.isSample ? 'Sample video' : project.path ? pathTitle(project) : `${mode[0].toUpperCase()}${mode.slice(1)}`}
      fallback="/"
      right={right}
    />
  );
  const player = <PlayerView project={project} label={versionLabel(project)} maxHeight={wide ? height - 220 : Math.round(height * 0.34)} />;
  const slate = <Slate project={project} expanded={expanded} onToggle={() => setExpanded((e) => !e)} onRevisit={setGoingBack} />;
  const chat = (
    <>
      <FlatList
        inverted
        data={messages}
        keyExtractor={(m) => m.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            {thinking ? (
              <T v="caption" c="smoke" style={styles.thinking} accessibilityLiveRegion="polite">
                {`${director ? firstName(director.name) : 'Your director'} is thinking`}
              </T>
            ) : null}
            {planning && canTalk && !onCall ? (
              <View style={styles.talkCard}>
                <DirectorCard projectId={project.id} line="Rather talk it out? Get me on camera, show me where you're at, and we'll plan it together." />
              </View>
            ) : null}
            <ActionBlock project={project} onAction={runAction} onHow={() => router.push(`/tutorial/${stage?.id ?? 'song'}?project=${project.id}`)} />
          </>
        }
        renderItem={({ item, index }) => <Line message={item} prev={messages[index + 1]} project={project} onFace={director ? () => setPicking(true) : undefined} />}
      />
      {/* While the plan box is up it is the place to talk; one box to type in at a time. */}
      {planning ? <View style={{ height: insets.bottom + space.s }} /> : <Composer onSend={(text) => sendToDirector(project.id, text)} bottomInset={insets.bottom} onTalk={canTalk && !onCall ? call : undefined} />}
    </>
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      {wide ? (
        <View style={styles.wide}>
          <View style={styles.left}>
            {header}
            <SaveBanner />
            <View style={styles.pad}>{player}</View>
          </View>
          <KeyboardAvoidingView style={styles.right} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[styles.pad, styles.rightTop]}>{slate}</View>
            {chat}
          </KeyboardAvoidingView>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.column} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {header}
          <SaveBanner />
          {/* The open checklist, or the plan box, takes the video's place on a phone so it all fits. */}
          {expanded || planning || noFootage || loose ? null : <View style={styles.pad}>{player}</View>}
          <View style={[styles.pad, styles.slateWrap]}>{slate}</View>
          {chat}
        </KeyboardAvoidingView>
      )}

      <DirectorPicker visible={picking} onClose={() => setPicking(false)} projectId={project.id} />

      <Dialog
        visible={!!goingBack}
        title={goingBack ? `Go back to ${STAGE_BY_ID[goingBack].title}?` : ''}
        body={
          redo.length
            ? `${STAGE_BY_ID[goingBack!].title} and ${redo.map((s) => s.title).join(', ')} will redo. Your takes and ideas stay.`
            : 'This stage will redo. Your takes and ideas stay.'
        }
        confirmLabel="Go back"
        onCancel={() => setGoingBack(null)}
        onConfirm={() => {
          if (goingBack) apply(project.id, (p) => revisit(p, goingBack));
          setGoingBack(null);
          setExpanded(false);
        }}
      />
    </View>
  );
}

function Line({ message, prev, project, onFace }: { message: Message; prev?: Message; project: Project; onFace?: () => void }) {
  if (message.from === 'system') return <SystemLine message={message} />;
  if (message.from === 'user') return <UserBubble message={message} />;
  return <DirectorLine message={message} project={project} showAvatar={!prev || prev.from !== 'director'} onFace={onFace} />;
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  libraryBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  talkCard: { paddingTop: space.m },
  page: {
    flex: 1,
    backgroundColor: color.stage,
    alignItems: 'center',
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth,
  },
  wide: {
    flex: 1,
    width: '100%',
    maxWidth: 1320,
    flexDirection: 'row',
  },
  left: {
    flex: 1,
    minWidth: 0,
  },
  right: {
    width: 440,
    borderLeftWidth: 1,
    borderLeftColor: color.hairline,
  },
  rightTop: {
    paddingTop: space.l,
    paddingBottom: space.s,
    zIndex: 2,
  },
  pad: {
    paddingHorizontal: gutter,
  },
  slateWrap: {
    paddingTop: space.m,
    paddingBottom: space.xs,
    zIndex: 2,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: gutter,
    paddingVertical: space.l,
    gap: space.s,
  },
  thinking: {
    paddingLeft: 44,
    paddingBottom: space.s,
  },
  auto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: space.m,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  autoOn: {
    backgroundColor: color.flat,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: color.ash,
  },
  dotOn: {
    backgroundColor: color.chalk,
  },
});

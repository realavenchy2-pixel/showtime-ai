import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionBlock } from '@/components/chat/ActionBlock';
import { Composer } from '@/components/chat/Composer';
import { DirectorLine, SystemLine, UserBubble } from '@/components/chat/Messages';
import { Dialog } from '@/components/Dialog';
import { DirectorCall } from '@/components/director/DirectorCall';
import { DirectorPicker } from '@/components/director/DirectorPicker';
import { Images, Video } from '@/components/icons';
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
import { callSupported, startCall, useCall } from '@/live/call';
import { savedDirector } from '@/live/callState';
import { sendToDirector, useDirectorFace, useServer } from '@/live/session';
import { versionLabel } from '@/lib/preview';
import { useRunAction } from '@/lib/useRunAction';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

/** Wide screens get the video on the left and the director on the right. */
const WIDE = 980;

export default function StudioScreen() {
  const { id, pick } = useLocalSearchParams<{ id: string; pick?: string }>();
  const project = useProject(id);
  const apply = useApp((s) => s.apply);
  const thinking = useServer((s) => (id ? !!s.thinking[id] : false));
  const runAction = useRunAction(id);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const [goingBack, setGoingBack] = useState<StageId | null>(null);
  // Arriving from "Talk it through with your director" with no director picked yet: the lineup opens first.
  const [picking, setPicking] = useState(pick === '1');
  // Face to face: the studio has a director face, the browser can stream it, and this is a real video.
  const hasFace = useDirectorFace();
  const callStatus = useCall((s) => (s.projectId === id ? s.status : 'off'));
  const onCall = callStatus !== 'off';

  if (!project) {
    return (
      <View style={[styles.page, { paddingTop: insets.top }]}>
        <Header title="Video not found" fallback="/" />
      </View>
    );
  }

  const canTalk = hasFace && callSupported() && !project.isSample && project.pipeline === 'live';
  /** Calls the director picked last, or asks which one first. */
  const talk = () => {
    haptic.select();
    const pick = savedDirector();
    if (pick) void startCall(project.id, pick.castId);
    else setPicking(true);
  };
  const callCard = <DirectorCall project={project} onChange={() => setPicking(true)} onRetry={talk} />;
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
      {canTalk && !onCall ? (
        <Press onPress={talk} hitSlop={8} accessibilityLabel="Call your director" style={styles.callBtn}>
          <Video size={18} color={color.chalk} />
          <T v="micro">Call</T>
        </Press>
      ) : null}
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
                Director is thinking
              </T>
            ) : null}
            <ActionBlock project={project} onAction={runAction} onWatchHow={() => router.push(`/tutorial/${stage?.id ?? 'song'}`)} />
            {planning && canTalk && !onCall ? (
              <Press onPress={talk} style={styles.talkRow} accessibilityLabel="Talk to your director face to face">
                <T v="callout">Talk it through with your director</T>
              </Press>
            ) : null}
          </>
        }
        renderItem={({ item, index }) => <Line message={item} prev={messages[index + 1]} project={project} />}
      />
      {/* While the plan box is up it is the place to talk; one box to type in at a time. */}
      {planning ? <View style={{ height: insets.bottom + space.s }} /> : <Composer onSend={(text) => sendToDirector(project.id, text)} bottomInset={insets.bottom} onTalk={canTalk && !onCall ? talk : undefined} />}
    </>
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      {wide ? (
        <View style={styles.wide}>
          <View style={styles.left}>
            {header}
            <View style={styles.pad}>{player}</View>
          </View>
          <KeyboardAvoidingView style={styles.right} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[styles.pad, styles.rightTop]}>
              {onCall ? <View style={styles.callWrap}>{callCard}</View> : null}
              {slate}
            </View>
            {chat}
          </KeyboardAvoidingView>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.column} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {header}
          <SaveBanner />
          {/* The open checklist, or the plan box, takes the video's place on a phone so it all fits. On a call, the director does. */}
          {onCall ? <View style={[styles.pad, styles.callWrap]}>{callCard}</View> : expanded || planning || noFootage ? null : <View style={styles.pad}>{player}</View>}
          <View style={[styles.pad, styles.slateWrap]}>{slate}</View>
          {chat}
        </KeyboardAvoidingView>
      )}

      <DirectorPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(member) => {
          setPicking(false);
          void startCall(project.id, member.id);
        }}
      />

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

function Line({ message, prev, project }: { message: Message; prev?: Message; project: Project }) {
  if (message.from === 'system') return <SystemLine message={message} />;
  if (message.from === 'user') return <UserBubble message={message} />;
  return <DirectorLine message={message} project={project} showAvatar={!prev || prev.from !== 'director'} />;
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  libraryBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  callBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: space.m, borderRadius: radius.pill, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  talkRow: { alignSelf: 'flex-start', marginLeft: 44, marginTop: space.s, paddingHorizontal: space.m, height: 40, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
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
  callWrap: {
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

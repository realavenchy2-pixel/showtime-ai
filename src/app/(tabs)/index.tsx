import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Plus, Video } from '@/components/icons';
import { FlatList, Image, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DirectorSays } from '@/components/anime/DirectorSays';
import { SnippetDoors } from '@/components/anime/SnippetDoors';
import { Button } from '@/components/Button';
import { DirectorCard } from '@/components/director/DirectorCard';
import { DirectorLineup } from '@/components/director/DirectorLineup';
import { useRing } from '@/components/director/useRing';
import { useTalk } from '@/components/director/useTalk';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { VideoTile } from '@/components/VideoTile';
import { animeSays } from '@/engine/anime';
import { callOpener } from '@/engine/director';
import { usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import { hasSaved } from '@/engine/versions';
import { firstName } from '@/lib/names';
import { useAccount, useAnimeOn, useFreeHook, useNeedsAccount, useOwner } from '@/live/account';
import { useDirector } from '@/live/cast';
import { useTheirName } from '@/live/memory';
import { color, gutter, maxWidth, radius, space } from '@/theme/tokens';

const RECENT = 4;

export default function VideosScreen() {
  const insets = useSafeAreaInsets();
  const order = useApp((s) => s.order);
  const projects = useApp((s) => s.projects);
  const balance = useApp((s) => s.balance);
  // Your own videos, the newest on top. The samples are drawings, for looking around without a studio: next to real
  // videos they'd only make somebody wonder what's real.
  const all = order.map((id) => projects[id]).filter(Boolean);
  const studio = useAccount((a) => !!a.options?.accounts);
  const items = [...all.filter((p) => !p.isSample), ...(studio ? [] : all.filter((p) => p.isSample))];
  // The newest few. All of them are in History.
  const shown = items.slice(0, RECENT);
  const last = items.find((p) => !p.isSample);
  const seenWelcome = useApp((s) => s.seenWelcome);
  const { ring } = useLocalSearchParams<{ ring?: string }>();
  const director = useDirector();
  const { can, onCall, talk } = useTalk();
  const owner = useOwner();
  const needsAccount = useNeedsAccount();
  const freeHook = useFreeHook();
  // Somebody who's been here gets called by their name.
  const name = useTheirName();
  const hello = (line: string) => (name ? `${firstName(name)}. ${line}` : line);
  // The two that take no camera come after their first video. Until then there's one thing here: shoot the hook.
  // They're always under More ways on New video.
  const doors = useAnimeOn() && (owner || !freeHook || hasSaved(all));
  useRing(ring);
  // First open: show it working before anything else. Someone who came in another way and already has a
  // video lands on it instead.
  if (!seenWelcome && !last) return <Redirect href="/welcome" />;

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        numColumns={2}
        style={styles.list}
        contentContainerStyle={styles.content}
        columnWrapperStyle={styles.columns}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topRow}>
              <Image source={require('../../../assets/images/logo-lockup.png')} style={styles.logo} resizeMode="contain" accessibilityRole="header" accessibilityLabel="Showtime AI" />
              {owner ? (
                <Press onPress={() => router.push('/account')} style={styles.balance} accessibilityLabel="Your studio. Open your account">
                  <T v="callout">Owner</T>
                </Press>
              ) : needsAccount ? (
                <Press onPress={() => router.push('/signin')} style={styles.balance} accessibilityLabel="Sign in">
                  <T v="callout">Sign in</T>
                </Press>
              ) : freeHook && !balance ? (
                <Press onPress={() => router.push('/new')} style={styles.balance} accessibilityLabel="Your first hook is free. Start it">
                  <T v="callout">1 free hook</T>
                </Press>
              ) : (
                <Press onPress={() => router.push('/paywall')} style={styles.balance} accessibilityLabel={`You have ${usd(balance)} to spend. Add more`}>
                  <T v="callout">{usd(balance)}</T>
                </Press>
              )}
            </View>
            {/* A video on the go: that comes first, and the director says where it stands. Otherwise, meet them. */}
            {last ? (
              <>
                <Button label={`Continue ${last.song?.title ?? 'your video'}`} onPress={() => router.push(`/project/${last.id}`)} />
                {/* An anime snippet has nothing to call about: it's made on its page. */}
                {last.anime ? <DirectorSays line={hello(animeSays(last))} /> : <DirectorCard line={hello(callOpener(last, !can))} projectId={last.id} />}
              </>
            ) : director ? (
              <DirectorLineup>
                {can && !onCall ? <Button label={`Talk to ${firstName(director.name)}, your director`} icon={Video} onPress={() => talk()} /> : null}
              </DirectorLineup>
            ) : (
              <T v="body" c="smoke">
                Record your verse, pick the look, and your director takes it from raw takes to a finished video.
              </T>
            )}
            <Button label="New video" icon={Plus} variant={last || (director && can) ? 'secondary' : 'primary'} onPress={() => router.push('/new')} />
            {doors ? (
              <View style={styles.doors}>
                <T v="heading">No camera? Bring a song</T>
                <SnippetDoors onPick={(make) => router.push(`/new?make=${make}`)} />
              </View>
            ) : null}
            <Press onPress={() => router.push('/examples')} style={styles.examples} accessibilityLabel="See what Showtime can do">
              <T v="callout" c="accentText">
                See what it can do
              </T>
            </Press>
            {last || !studio ? (
              <View style={styles.sectionRow}>
                <T v="heading">{last ? 'Your videos' : 'Try a demo'}</T>
                {last ? (
                  <Press onPress={() => router.push('/history')} hitSlop={10} accessibilityLabel="See every video you've made">
                    <T v="callout" c="accentText">
                      See all
                    </T>
                  </Press>
                ) : null}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <T v="body" c="smoke">
              Your first video starts with a song. Tap New video to pick one.
            </T>
          </View>
        }
        renderItem={({ item }) => <VideoTile project={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  doors: { gap: space.m },
  examples: { minHeight: 32, justifyContent: 'center' },
  page: {
    flex: 1,
    backgroundColor: color.stage,
  },
  list: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth,
    alignSelf: 'center',
    paddingHorizontal: gutter,
    paddingBottom: space.xxl,
    gap: space.xl,
  },
  columns: {
    gap: space.m,
  },
  header: {
    paddingTop: space.l,
    gap: space.l,
  },
  logo: {
    width: 190,
    height: 57,
    marginLeft: -6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balance: {
    minHeight: 44,
    paddingHorizontal: space.l,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.s },
  empty: {
    paddingVertical: space.xxl,
    alignItems: 'center',
  },
});

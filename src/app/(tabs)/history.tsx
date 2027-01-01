import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { Dialog } from '@/components/Dialog';
import { VideoTile } from '@/components/VideoTile';
import { T } from '@/components/T';
import { history, HISTORY_FILTERS, inFilter, onlyIn, type HistoryFilter } from '@/engine/history';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { cancelExport } from '@/lib/exportRun';
import { removeMedia } from '@/media/library';
import { color, gutter, maxWidth, space } from '@/theme/tokens';

/** Every video they've made, kept until they delete it. */
export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const projects = useApp((s) => s.projects);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [going, setGoing] = useState<Project>();
  const all = history(Object.values(projects));
  // Only the filters with something in them.
  const filters = HISTORY_FILTERS.filter((f) => f.id === 'all' || f.id === filter || all.some((p) => inFilter(p, f.id)));
  const items = all.filter((p) => inFilter(p, filter));

  const remove = (p: Project) => {
    setGoing(undefined);
    cancelExport(p.id);
    const files = onlyIn(p, Object.values(projects));
    useApp.getState().removeProject(p.id);
    for (const id of files) void removeMedia(id);
  };

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        numColumns={2}
        style={styles.list}
        contentContainerStyle={styles.content}
        columnWrapperStyle={styles.columns}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.header}>
            <T v="display" accessibilityRole="header">
              History
            </T>
            <T v="caption" c="smoke">
              Every video you make stays here until you delete it. They live on this device, so save the ones you love to your phone too.
            </T>
            {all.length ? <Chips<HistoryFilter> label="Show" value={filter} onChange={setFilter} options={filters.map((f) => ({ value: f.id, label: f.name }))} /> : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <T v="body" c="smoke">
              {all.length ? 'None of those yet.' : 'Nothing here yet. Your first video lands here the moment you start it.'}
            </T>
            {all.length ? null : <Button label="New video" onPress={() => router.push('/new')} />}
          </View>
        }
        renderItem={({ item }) => <VideoTile project={item} dated onDelete={() => setGoing(item)} />}
      />
      <Dialog
        visible={!!going}
        title="Delete this video?"
        body={`${going?.title ?? ''} goes for good: its takes, its clips and every version in the app. What you saved to your phone stays there.`}
        confirmLabel="Delete it"
        onCancel={() => setGoing(undefined)}
        onConfirm={() => going && remove(going)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage },
  list: { flex: 1 },
  content: { width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: gutter, paddingBottom: space.xxl, gap: space.xl },
  columns: { gap: space.m },
  header: { paddingTop: space.l, gap: space.m },
  empty: { paddingVertical: space.xl, gap: space.l },
});

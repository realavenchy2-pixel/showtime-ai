import { usePathname } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import AppTabs from '@/components/AppTabs';
import { NextFifteen } from '@/components/NextFifteen';
import { useNextUp } from '@/lib/nextUp';

/** The three tabs. With a song on the go, opening the app is one thing: the next part of it, over all of them. */
export default function TabsLayout() {
  const up = useNextUp();
  const home = usePathname() === '/';
  return (
    <View style={styles.page}>
      <AppTabs />
      {up && home ? <NextFifteen up={up} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });

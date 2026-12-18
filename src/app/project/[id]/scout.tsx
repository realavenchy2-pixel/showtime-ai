import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { goBack } from '@/components/Screen';
import { T } from '@/components/T';
import { color, space } from '@/theme/tokens';

/** The walkaround runs in the web app for now; the phone app points the artist there. */
export default function ScoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: insets.top + space.xl }]}>
      <T v="title">Show me where you’re at</T>
      <T v="body" c="smoke">
        Walking your director through your spots works in the web app for now. Open showtimeai.app on this phone and your director can see them.
      </T>
      <Button label="Back" variant="quiet" onPress={() => goBack(id ? `/project/${id}` : '/')} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.stage, padding: space.xl, gap: space.m },
});

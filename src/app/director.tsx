import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { DirectorMaker } from '@/components/director/DirectorMaker';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { loadOptions, useCast } from '@/live/cast';
import { color, space } from '@/theme/tokens';

/** Make your own director, from the faces, voices and attitudes the studio has. Open to anyone; talking to them takes an account. */
export default function DirectorScreen() {
  const { project } = useLocalSearchParams<{ project?: string }>();
  const options = useCast((s) => s.options);
  const failed = useCast((s) => s.optionsState === 'failed');
  useEffect(() => void loadOptions(), []);

  if (options) return <DirectorMaker options={options} projectId={project} />;
  return (
    <Screen header={<Header title="Make your director" close fallback="/" />} scroll={false}>
      <View style={styles.wait}>
        {failed ? (
          <>
            <T v="body" c="smoke" style={styles.center}>
              The faces and voices didn&apos;t load. Check your connection and try again.
            </T>
            <Button label="Try again" onPress={() => void loadOptions()} />
          </>
        ) : (
          <ActivityIndicator color={color.chalk} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wait: { flex: 1, justifyContent: 'center', gap: space.l },
  center: { textAlign: 'center' },
});

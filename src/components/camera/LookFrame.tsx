import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import type { CameraLook } from '@/engine/cameraLooks';
import { LOOK_PREVIEW } from '@/lib/lookPreviews';

/** What a camera's look does to a picture. The phone app shows the same raw frame through each one. */
export function LookFrame({ look }: { look: CameraLook; frame?: string }) {
  return <Image source={LOOK_PREVIEW[look.id]} style={StyleSheet.absoluteFill} contentFit="cover" />;
}

import type { StyleProp, ViewStyle } from 'react-native';

import type { ShownVideo } from '@/engine/types';

import { ShownStill } from './ShownStill';

/** The video they showed. The phone app has no player for a link yet, so it's the picture of it. */
export function ShownPlayer({ shown, style }: { shown: ShownVideo; clip?: string; style?: StyleProp<ViewStyle> }) {
  return <ShownStill shown={shown} style={style} />;
}

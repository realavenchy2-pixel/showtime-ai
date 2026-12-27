import type { StyleProp, ViewStyle } from 'react-native';

import { FIRST_FLASH } from '@/lib/examples';

import { LoopVideo } from './LoopVideo';

/** Which side of the flash is up: the take the way the phone saw it, or the video it became. */
export type FlashSide = 'raw' | 'finished';

export interface FlashProps {
  style?: StyleProp<ViewStyle>;
  /** Told each time it changes sides. Nothing's said while it isn't playing. */
  onSide?: (side: FlashSide) => void;
}

/** The phone app loops the clip. The web app keeps the words over it in step (Flash.web.tsx). */
export function Flash({ style }: FlashProps) {
  return <LoopVideo source={FIRST_FLASH.clip} style={style} />;
}

import { Platform, type ViewStyle } from 'react-native';

/** Fading out at the edge says there's more to swipe to; cut off mid-word just looks broken. */
export const FADE = (Platform.OS === 'web' ? { maskImage: 'linear-gradient(90deg, #000 calc(100% - 40px), transparent)' } : {}) as ViewStyle;

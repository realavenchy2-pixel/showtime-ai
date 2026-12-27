/* eslint-disable @typescript-eslint/no-require-imports -- fonts are assets. The rule knows .ttf, not .woff2. */
import { useFonts } from 'expo-font';

declare global {
  interface Window {
    /** Set by the hosted web preview, which embeds the fonts in the page itself. */
    __SHOWTIME_EMBEDDED_FONTS__?: boolean;
  }
}

const embedded = typeof window !== 'undefined' && window.__SHOWTIME_EMBEDDED_FONTS__ === true;

/**
 * On the web the app never waits for fonts: text swaps to the display face when it arrives. These are the same six
 * as on the phone, down to the letters this app shows (scripts/make-web-fonts.py), and they come with the page, so
 * they're nearly always here first.
 */
export function useAppFonts(): boolean {
  useFonts(
    embedded
      ? {}
      : {
          Sora_600SemiBold: require('../../assets/fonts/Sora_600SemiBold.woff2'),
          Sora_700Bold: require('../../assets/fonts/Sora_700Bold.woff2'),
          Sora_800ExtraBold: require('../../assets/fonts/Sora_800ExtraBold.woff2'),
          Inter_400Regular: require('../../assets/fonts/Inter_400Regular.woff2'),
          Inter_500Medium: require('../../assets/fonts/Inter_500Medium.woff2'),
          Inter_600SemiBold: require('../../assets/fonts/Inter_600SemiBold.woff2'),
        },
  );
  return true;
}

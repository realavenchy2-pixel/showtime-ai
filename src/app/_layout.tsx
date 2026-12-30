import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';

import { DingHost } from '@/components/director/DingHost';
import { DirectorStage } from '@/components/director/DirectorStage';
import { ToastHost } from '@/components/Toast';
import { useApp } from '@/engine/store';
import { bootOver } from '@/lib/boot';
import { rescueTake } from '@/lib/rescue';
import { refreshAccount } from '@/live/account';
import { loadCast } from '@/live/cast';
import '@/live/memory';
import { startSession } from '@/live/session';
import { readyOnTaps } from '@/media/offstage';
import { useAppFonts } from '@/theme/fonts';
import { color } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: color.stage,
    card: color.curtain,
    text: color.chalk,
    border: color.hairline,
    primary: color.accent,
    notification: color.accent,
  },
};

/** Drives the simulated jobs. Phase 2 replaces this with webhooks from the job queue. */
function useJobTicker() {
  useEffect(() => {
    const step = 200;
    const timer = setInterval(() => useApp.getState().tick(step), step);
    return () => clearInterval(timer);
  }, []);
}

export default function RootLayout() {
  const fontsReady = useAppFonts();
  useJobTicker();
  useEffect(() => startSession(), []);
  useEffect(() => readyOnTaps(), []);
  useEffect(() => {
    void refreshAccount();
    void rescueTake();
    // Their faces are on the first screen, before anyone signs in.
    void loadCast();
  }, []);

  useEffect(() => {
    if (!fontsReady) return;
    SplashScreen.hideAsync().catch(() => {});
    bootOver();
  }, [fontsReady]);

  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: color.stage }} />;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.stage } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="project/[id]/index" />
        <Stack.Screen name="project/[id]/[stage]" />
        <Stack.Screen name="project/[id]/record" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="project/[id]/scout" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
        <Stack.Screen name="signin" options={{ presentation: 'modal' }} />
        <Stack.Screen name="director" options={{ presentation: 'modal' }} />
        <Stack.Screen name="paid" options={{ animation: 'fade' }} />
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="examples" />
        <Stack.Screen name="terms" />
        <Stack.Screen name="privacy" />
        <Stack.Screen name="project/[id]/library" />
        <Stack.Screen name="project/[id]/board" />
        <Stack.Screen name="project/[id]/anime" />
        <Stack.Screen name="tutorial/[stage]" options={{ presentation: 'modal' }} />
      </Stack>
      <DirectorStage />
      <DingHost />
      <ToastHost />
    </ThemeProvider>
  );
}

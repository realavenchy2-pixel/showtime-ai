import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { DirectorLoop } from '@/components/director/DirectorFace';
import { GoogleButton } from '@/components/GoogleButton';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import { inApp } from '@/lib/paying';
import { finishEmailSignIn, finishGoogleSignIn, refreshAccount, sendSignInLink, useAccount } from '@/live/account';
import { useDirector } from '@/live/cast';
import { color, radius, space, type } from '@/theme/tokens';

// Sign in with an email link or Google. No passwords. The link opens this screen again with its
// token, in whatever tab the email app opens, and lands the artist where they were headed.

const NEXT = 'showtime:next';

function remember(next: string | undefined) {
  try {
    const to = inApp(next);
    if (to) localStorage.setItem(NEXT, to);
  } catch {
    // Lands on home instead.
  }
}

function destination(): string {
  try {
    const next = localStorage.getItem(NEXT);
    localStorage.removeItem(NEXT);
    return inApp(next) ?? '/';
  } catch {
    return '/';
  }
}

export default function SignInScreen() {
  const { token, next } = useLocalSearchParams<{ token?: string; next?: string }>();
  const options = useAccount((a) => a.options);
  const status = useAccount((a) => a.status);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [width, setWidth] = useState(320);
  const verifying = useRef(false);
  const director = useDirector();
  // Their face takes what's left over, so the button is on screen without scrolling.
  const faceHeight = Math.max(160, Math.min(width, useWindowDimensions().height - 400));

  useEffect(() => {
    remember(next);
    if (status === 'unknown') void refreshAccount();
  }, [next, status]);

  const done = () => router.replace(destination() as never);

  // The link from the email.
  useEffect(() => {
    if (!token || verifying.current) return;
    verifying.current = true;
    finishEmailSignIn(token)
      .then(done)
      .catch((err) => setError(err instanceof Error ? err.message : 'That link didn’t work. Ask for a new one.'));
  }, [token]);

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await sendSignInLink(email);
      setSent(email.trim().toLowerCase());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The email didn’t send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const google = async (credential: string) => {
    setError(undefined);
    try {
      await finishGoogleSignIn(credential);
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in didn’t go through. Try again.');
    }
  };

  if (token && !error)
    return (
      <Screen header={<Header title="Signing in" close />}>
        <View style={styles.center}>
          <ActivityIndicator color={color.chalk} />
          <T v="body" c="smoke">
            Signing you in…
          </T>
        </View>
      </Screen>
    );

  const unavailable = status === 'none';
  // The director's here too. If they were about to talk, or about to lock a plan, it picks up right there.
  const host = !sent && !unavailable ? director : undefined;
  const name = host ? firstName(host.name) : undefined;
  const calling = !!host && !!next?.includes('ring=1');
  const planning = !!host && !!next?.includes('go=1');
  const how = options?.signIn.email === false ? 'No password: just your Google account.' : 'No password to remember.';
  return (
    <Screen header={<Header title="Sign in" close fallback="/" />}>
      {host ? (
        <View style={[styles.face, { height: faceHeight }]}>
          <DirectorLoop member={host} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} locations={[0.6, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
          <View style={styles.tag}>
            <T v="micro">AI director</T>
          </View>
        </View>
      ) : null}
      <View style={styles.block} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <T v="title" accessibilityRole="header">
          {sent ? 'Check your email' : calling ? `${name}'s ready for you` : planning ? 'One step and we shoot' : 'Sign in to Showtime'}
        </T>
        <T v="body" c="smoke">
          {sent
            ? `We sent a sign-in link to ${sent}. Tap it on this device. It works once, for 20 minutes.`
            : unavailable
              ? 'Sign-in isn’t on here yet. You can still try the demo.'
              : calling
                ? `Sign in and they call you right away. Your first video is free. ${how}`
                : planning
                  ? `Sign in and ${name} locks your plan. Your first video is free. ${how}`
                : `Your first video is free, and your balance follows you to any device. ${how}`}
        </T>
      </View>

      {sent ? (
        <View style={styles.block}>
          <Button label="Send it again" variant="secondary" onPress={() => void send()} busy={busy} />
          <Button
            label="Use a different email"
            variant="quiet"
            onPress={() => {
              setSent(undefined);
              setEmail('');
            }}
          />
        </View>
      ) : unavailable ? null : (
        <View style={styles.block}>
          {options?.signIn.email !== false ? (
            <>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@email.com"
                placeholderTextColor={color.ash}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                keyboardType="email-address"
                keyboardAppearance="dark"
                returnKeyType="send"
                onSubmitEditing={() => email.includes('@') && void send()}
                accessibilityLabel="Email address"
              />
              <Button label="Email me a sign-in link" onPress={() => void send()} busy={busy} disabled={!email.includes('@')} />
            </>
          ) : null}
          {options?.signIn.google ? (
            <>
              {options.signIn.email ? (
                <T v="caption" c="ash" style={styles.or}>
                  or
                </T>
              ) : null}
              <GoogleButton clientId={options.signIn.google} onCredential={(c) => void google(c)} width={width} />
            </>
          ) : null}
        </View>
      )}

      {error ? (
        <T v="caption" c="accentText" accessibilityRole="alert">
          {error}
        </T>
      ) : null}

      {sent || unavailable ? null : (
        <T v="caption" c="ash">
          By signing in you agree to the{' '}
          <T v="caption" c="smoke" onPress={() => router.push('/terms')} accessibilityRole="link">
            terms
          </T>{' '}
          and the{' '}
          <T v="caption" c="smoke" onPress={() => router.push('/privacy')} accessibilityRole="link">
            privacy policy
          </T>
          .
        </T>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.m },
  face: { width: '100%', borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
  tag: { position: 'absolute', left: space.m, bottom: space.m, paddingHorizontal: space.m, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: color.scrim },
  center: { alignItems: 'center', gap: space.m, paddingTop: space.xl },
  or: { textAlign: 'center' },
  input: {
    ...type.callout,
    color: color.chalk,
    height: 48,
    paddingHorizontal: space.m,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
    backgroundColor: color.flat,
  },
});

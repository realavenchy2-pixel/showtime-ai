import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { GoogleButton } from '@/components/GoogleButton';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { finishEmailSignIn, finishGoogleSignIn, refreshAccount, sendSignInLink, useAccount } from '@/live/account';
import { color, radius, space, type } from '@/theme/tokens';

// Sign in with an email link or Google. No passwords. The link opens this screen again with its
// token, in whatever tab the email app opens, and lands the artist where they were headed.

const NEXT = 'showtime:next';

function remember(next: string | undefined) {
  try {
    if (next?.startsWith('/')) localStorage.setItem(NEXT, next);
  } catch {
    // Lands on home instead.
  }
}

function destination(): string {
  try {
    const next = localStorage.getItem(NEXT);
    localStorage.removeItem(NEXT);
    return next?.startsWith('/') ? next : '/';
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
  return (
    <Screen header={<Header title="Sign in" close fallback="/" />}>
      <View style={styles.block} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <T v="title" accessibilityRole="header">
          {sent ? 'Check your email' : 'Sign in to Showtime'}
        </T>
        <T v="body" c="smoke">
          {sent
            ? `We sent a sign-in link to ${sent}. Tap it on this device. It works once, for 20 minutes.`
            : unavailable
              ? 'Sign-in isn’t on here yet. You can still try the demo.'
              : `Your credits follow you to any device, and your first video is free. ${options?.signIn.email === false ? 'No password: just your Google account.' : 'No password to remember.'}`}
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

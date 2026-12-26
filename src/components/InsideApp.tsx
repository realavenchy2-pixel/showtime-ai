import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { chromeLink, copyLink, insideApp, onAndroid } from '@/lib/insideApp';
import { color, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { Link } from './icons';
import { T } from './T';

/** Which app they're stuck inside, if any. It doesn't change while the page is open. */
export function useInsideApp(): string | undefined {
  const [app] = useState(() => insideApp());
  return app;
}

/** The way out of TikTok's or Instagram's browser, before they've picked a song in it. */
export function InsideApp({ app, card }: { app: string; card?: boolean }) {
  const [copied, setCopied] = useState<boolean>();
  const android = onAndroid();
  const home = android ? 'Chrome' : 'Safari';
  const out = async () => {
    if (android) return window.location.assign(chromeLink(window.location.href));
    setCopied(await copyLink(window.location.href));
  };
  return (
    <View style={card ? styles.card : styles.plain} accessibilityLiveRegion="polite">
      <T v="callout" style={card ? undefined : styles.center}>
        {copied ? 'Copied. Now open Safari and paste it.' : `You're inside ${app}. Open this in ${home} to start.`}
      </T>
      <T v="caption" c="smoke" style={card ? undefined : styles.center}>
        {copied === false
          ? `That didn't copy. Tap the menu up top and pick "Open in browser".`
          : copied
            ? 'Your director, your song and your takes stay with you there.'
            : `Signing in doesn't work in here, and your song and takes wouldn't stay with you. You can also tap the menu up top and pick "Open in browser".`}
      </T>
      <Button label={android ? 'Open in Chrome' : copied ? 'Copy it again' : 'Copy the link'} icon={Link} variant={copied ? 'secondary' : 'primary'} onPress={() => void out()} />
    </View>
  );
}

const styles = StyleSheet.create({
  plain: { gap: space.m },
  card: { gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  center: { textAlign: 'center' },
});

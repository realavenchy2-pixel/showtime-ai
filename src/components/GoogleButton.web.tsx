import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';

import { T } from '@/components/T';
import { leaveForGoogle } from '@/lib/googleWay';
import { insideApp } from '@/lib/insideApp';

// Google's own sign-in button (Google Identity Services). It hands back an ID token, which the
// studio server checks with Google before it signs the artist in.

interface GoogleId {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback?: (r: { credential?: string }) => void; ux_mode?: 'popup' | 'redirect'; login_uri?: string }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
}

const SCRIPT = 'https://accounts.google.com/gsi/client';
let loading: Promise<GoogleId> | undefined;

function loadGoogle(): Promise<GoogleId> {
  const w = window as unknown as { google?: GoogleId };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (w.google ? resolve(w.google) : reject(new Error('Google sign-in did not load')));
    s.onerror = () => {
      loading = undefined;
      reject(new Error('Google sign-in did not load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** `backTo`: go to Google in this tab and have it bring them back there, instead of a window that hands the sign-in over. */
export function GoogleButton({ clientId, onCredential, width, backTo }: { clientId: string; onCredential: (credential: string) => void; width: number; backTo?: string }) {
  const host = useRef<ComponentRef<typeof View>>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(onCredential);
  useEffect(() => {
    latest.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let live = true;
    loadGoogle()
      .then((g) => {
        const el = host.current as unknown as HTMLElement | null;
        if (!live || !el) return;
        g.accounts.id.initialize(backTo ? { client_id: clientId, ux_mode: 'redirect', login_uri: backTo } : { client_id: clientId, callback: (r) => r.credential && latest.current(r.credential) });
        g.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(400, Math.round(width)), ...(backTo ? { click_listener: leaveForGoogle } : {}) });
        // Said here too: the page can be gone before a tap is heard.
        if (backTo) leaveForGoogle();
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [backTo, clientId, width]);

  if (failed)
    return (
      <T v="callout" c="smoke" accessibilityRole="alert">
        Google sign-in didn&apos;t load. Turn off your ad blocker for this site, or try another browser.
      </T>
    );
  const app = insideApp();
  return (
    <>
      {app ? (
        <T v="callout" c="smoke">
          {`Google doesn't let you sign in from inside ${app}. Open the menu up top and pick "Open in browser", then sign in there.`}
        </T>
      ) : null}
      {/* Google's button is a light page in a frame: on a dark one the browser paints white behind it unless told. */}
      <View ref={host} style={[{ minHeight: 44, alignItems: 'center' }, { colorScheme: 'light' } as object]} />
    </>
  );
}

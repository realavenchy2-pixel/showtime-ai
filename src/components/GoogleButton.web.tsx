import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';

// Google's own sign-in button (Google Identity Services). It hands back an ID token, which the
// studio server checks with Google before it signs the artist in.

interface GoogleId {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: string }) => void;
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

export function GoogleButton({ clientId, onCredential, width }: { clientId: string; onCredential: (credential: string) => void; width: number }) {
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
        g.accounts.id.initialize({ client_id: clientId, callback: (r) => r.credential && latest.current(r.credential) });
        g.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(400, Math.round(width)) });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [clientId, width]);

  if (failed) return null;
  return <View ref={host} style={{ minHeight: 44, alignItems: 'center' }} />;
}

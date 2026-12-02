import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { useApp } from '@/engine/store';

/**
 * showtimeai.app/preview: the link for reviewers and partners. It starts at the welcome like a new
 * artist would, then goes straight into the app with demo credits, no paywall. Nothing paid runs:
 * live work needs the studio server's access code, which a preview doesn't have.
 */
export default function PreviewScreen() {
  const startPreview = useApp((s) => s.startPreview);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    startPreview();
    setReady(true);
  }, [startPreview]);
  return ready ? <Redirect href="/welcome" /> : null;
}

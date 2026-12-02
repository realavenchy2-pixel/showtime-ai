import { router } from 'expo-router';
import { useEffect } from 'react';

import { useApp } from '@/engine/store';

/**
 * showtimeai.app/preview: the link for reviewers and partners. It starts at the welcome like a new
 * artist would, then goes straight into the app with demo credits, no paywall. Nothing paid runs:
 * live work needs a signed-in artist's credits or the access code, and a preview has neither.
 */
export default function PreviewScreen() {
  useEffect(() => {
    useApp.getState().startPreview();
    router.replace('/welcome');
  }, []);
  return null;
}

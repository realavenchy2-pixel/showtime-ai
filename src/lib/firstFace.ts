import { Asset } from 'expo-asset';

import type { CastMember } from '@/live/client';

/**
 * Nova, before the lineup's in. Her still comes with the app, so on a slow connection the first screen is
 * somebody looking at you and never an empty one. The lineup's own takes her place when it lands.
 */
export function firstFace(): CastMember {
  const still = Asset.fromModule(require('../../assets/directors/nova.jpg')).uri;
  return { id: 'nova', name: 'Nova', style: 'The hype one', line: 'Gasses you up, then tells you the one thing to fix.', image: still, poster: still };
}

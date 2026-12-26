import { StyleSheet } from 'react-native';

import type { AnimeShot } from '@/engine/types';

import { MediaImage } from '../MediaImage';

/** What a shot looks like right now. The clips play on the web app, where they're made. */
export function ShotMedia({ shot, label }: { shot: Pick<AnimeShot, 'art' | 'clip'>; label: string; play?: boolean }) {
  return shot.art ? <MediaImage mediaId={shot.art.mediaId} style={StyleSheet.absoluteFill} label={label} /> : null;
}

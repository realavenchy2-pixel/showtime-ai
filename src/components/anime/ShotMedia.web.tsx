import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import type { AnimeShot } from '@/engine/types';
import { mediaUrl } from '@/media/library';

import { MediaImage } from '../MediaImage';

/** What a shot looks like right now: its clip going round when `play` is on, its drawing otherwise. */
export function ShotMedia({ shot, label, play }: { shot: Pick<AnimeShot, 'art' | 'clip'>; label: string; play?: boolean }) {
  const clip = play ? shot.clip?.mediaId : undefined;
  const [url, setUrl] = useState<{ id: string; url?: string }>();
  useEffect(() => {
    let live = true;
    if (clip) void mediaUrl(clip).then((u) => live && setUrl({ id: clip, url: u }));
    return () => {
      live = false;
    };
  }, [clip]);
  return (
    <>
      {/* The drawing is the clip's first frame, so there's never a gap before it starts. */}
      {shot.art ? <MediaImage mediaId={shot.art.mediaId} style={StyleSheet.absoluteFill} label={label} /> : null}
      {clip && url?.id === clip && url.url ? (
        <video key={clip} src={url.url} muted loop autoPlay playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : null}
    </>
  );
}

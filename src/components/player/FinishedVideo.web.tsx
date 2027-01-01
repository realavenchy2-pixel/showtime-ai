import { type ReactNode, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { mediaUrl } from '@/media/library';
import { color, radius } from '@/theme/tokens';

/**
 * The finished video is a file, so the file is what plays: with the phone's own controls, the way it'll look when it's
 * posted. Drawing it live from every clip in it is for while it's being made, and a phone that just rendered has little
 * left for that. It starts by itself, with sound where the browser lets it. `otherwise`: the file isn't on this device.
 */
/** An iPhone shows black until it's played or moved: a hair in, there's a picture. */
const firstFrame = (e: { currentTarget: HTMLVideoElement }) => {
  if (e.currentTarget.paused && !e.currentTarget.currentTime) e.currentTarget.currentTime = 0.001;
};

export function FinishedVideo({ mediaId, aspect, maxHeight, otherwise }: { mediaId?: string; aspect: number; maxHeight: number; otherwise: ReactNode }) {
  const el = useRef<HTMLVideoElement | null>(null);
  const [file, setFile] = useState<{ id?: string; url?: string; bad?: boolean }>();
  const mine = file?.id === mediaId ? file : undefined;
  useEffect(() => {
    let here = true;
    void (mediaId ? mediaUrl(mediaId) : Promise.resolve(undefined)).then((url) => here && setFile({ id: mediaId, url, bad: !url }));
    return () => {
      here = false;
    };
  }, [mediaId]);
  const url = mine?.url;
  useEffect(() => {
    const v = el.current;
    if (!url || !v) return;
    v.muted = false;
    v.play().catch(() => {
      // No sound without a tap. Saving battery, not without sound either: then it's on its first frame, ready.
      v.muted = true;
      v.play().catch(() => (v.muted = false));
    });
  }, [url]);
  if (mine?.bad) return otherwise;
  return (
    <View style={[styles.frame, { aspectRatio: aspect, maxHeight }]}>
      {url ? <video ref={el} src={url} controls playsInline loop preload="auto" onLoadedMetadata={firstFrame} onError={() => setFile({ id: mediaId, bad: true })} aria-label="Your finished video" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', maxWidth: '100%', borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.curtain },
});

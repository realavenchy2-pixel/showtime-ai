import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { gradePixels, warmLut, type CameraLook } from '@/engine/cameraLooks';
import type { CameraLookId } from '@/engine/types';
import { LOOK_PREVIEW } from '@/lib/lookPreviews';

// Every camera on the artist's own frame, once they've shot something: the real look, the same table the
// video goes through. Until it's worked out, the viewfinder's quick version of it is up.

const done = new Map<string, string>();
let line: Promise<unknown> = Promise.resolve();

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function through(frame: string, id: CameraLookId): Promise<string | undefined> {
  const image = document.createElement('img');
  image.src = frame;
  await image.decode();
  const canvas = document.createElement('canvas');
  // Sharp enough for a card on any phone.
  const scale = Math.min(1, 320 / image.naturalWidth);
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return undefined;
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  // A slice at a time, so scrolling through the cameras stays smooth while they're made.
  const slices = warmLut(id);
  while (!slices.next().done) await breathe();
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  gradePixels(id, pixels.data);
  g.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** One after the other: all of them at once would freeze the page they're scrolling. */
function graded(frame: string, id: CameraLookId): Promise<string | undefined> {
  const key = `${id}:${frame.length}:${frame.slice(-64)}`;
  const has = done.get(key);
  if (has) return Promise.resolve(has);
  const next = line.then(async () => {
    const url = done.get(key) ?? (await through(frame, id).catch(() => undefined));
    if (url) done.set(key, url);
    return url;
  });
  line = next;
  return next;
}

export function LookFrame({ look, frame }: { look: CameraLook; frame?: string }) {
  const [exact, setExact] = useState<string>();
  useEffect(() => {
    if (!frame || !look.science) return;
    let on = true;
    void graded(frame, look.id).then((url) => on && setExact(url));
    return () => {
      on = false;
    };
  }, [frame, look]);
  if (!frame) return <Image source={LOOK_PREVIEW[look.id]} style={StyleSheet.absoluteFill} contentFit="cover" />;
  return <img src={exact ?? frame} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: exact ? undefined : look.css }} />;
}

import { saveMedia } from './library';

// Pictures made small enough to send, and kept on this device. What comes back from a painter can be a few
// megabytes; as a JPEG at the size the video needs it's a tenth of that and looks the same.

/** How big a drawing is kept: enough for a 1080p export. */
const KEPT = 1600;
const THUMB = 260;

async function drawn(source: Blob | string, longest: number): Promise<HTMLCanvasElement> {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(blob).catch(() => {
    throw new Error("That picture couldn't be read. Try a JPG or a PNG.");
  });
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d')!;
  // A see-through picture lands on white, not on black.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** A picture as a JPEG data URL, at most `longest` on its long side. */
export async function pictureData(source: Blob | string, longest: number, quality = 0.88): Promise<string> {
  return (await drawn(source, longest)).toDataURL('image/jpeg', quality);
}

/** Keeps a drawing on this device. `thumb`: a tiny copy that can live with the project itself. */
export async function keepPicture(dataUrl: string, opts: { thumb?: boolean } = {}): Promise<{ mediaId: string; thumb?: string }> {
  const canvas = await drawn(dataUrl, KEPT);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  const mediaId = await saveMedia(blob ?? dataUrl, 'ref');
  return { mediaId, ...(opts.thumb ? { thumb: await pictureData(blob ?? dataUrl, THUMB, 0.62) } : {}) };
}

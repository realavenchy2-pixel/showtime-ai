import type { Song } from '@/engine/types';

import { importSong } from './audio.web';
import { mediaUrl, saveMedia } from './library';
import { soundOf } from './soundOf.web';
import { importVideo } from './takes.web';
import type { ImportedSong, ImportedVideo } from './types';

// File pickers for the browser. Each one has to be called straight from a tap, or the browser blocks it.

function pickFiles(accept: string, multiple: boolean, camera?: 'user' | 'environment'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    // On a phone this opens the camera on their face. A computer has no such thing and shows its files.
    if (camera) input.capture = camera;
    input.style.display = 'none';
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * `onFile`: they picked one, and it's about to be read. That takes a few seconds, so the screen can say so. `inVideo`: they
 * only have it in a video, so it comes out of their camera roll.
 */
export async function pickSong(onFile?: (name: string) => void, { inVideo }: { inVideo?: boolean } = {}): Promise<ImportedSong | null> {
  const [file] = await pickFiles(inVideo ? 'video/*,.mp4,.mov,.webm,.m4v' : 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac', false);
  if (!file) return null;
  onFile?.(file.name);
  if (!inVideo && !file.type.startsWith('video/')) return importSong(file);
  const sound = await soundOf(file);
  if (!sound) throw new Error('That video has no sound.');
  return importSong(sound);
}

/** Picks one or more videos. Each comes back lined up with the song when its sound matches. */
export async function pickVideos(song: Song | undefined, onEach?: (done: number, total: number) => void): Promise<{ videos: ImportedVideo[]; failed: string[] }> {
  const files = await pickFiles('video/*,.mp4,.mov,.webm,.m4v', true);
  const videos: ImportedVideo[] = [];
  const failed: string[] = [];
  let done = 0;
  onEach?.(0, files.length);
  for (const file of files) {
    try {
      videos.push(await importVideo(file, song));
    } catch {
      failed.push(file.name);
    }
    done += 1;
    onEach?.(done, files.length);
  }
  return { videos, failed };
}

/** One video to look at, not to keep. */
export async function pickClip(): Promise<{ blob: Blob; uri: string } | null> {
  const [file] = await pickFiles('video/*,.mp4,.mov,.webm,.m4v', false);
  return file ? { blob: file, uri: URL.createObjectURL(file) } : null;
}

export const pickImage = () => image();
/** The phone's own camera, facing them. */
export const takeSelfie = () => image('user');
/** The same, facing what's in front of them. */
export const takePicture = () => image('environment');

async function image(camera?: 'user' | 'environment'): Promise<{ mediaId: string; uri: string; name: string } | null> {
  const [file] = await pickFiles('image/*', false, camera);
  if (!file) return null;
  const mediaId = await saveMedia(file, 'ref');
  const uri = (await mediaUrl(mediaId)) ?? '';
  return { mediaId, uri, name: file.name.replace(/\.[a-z0-9]+$/i, '') };
}

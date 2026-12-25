import type { CastMember, DirectorOptions, OwnDirector } from './client';

// The director an artist makes for themselves: picking the parts, and being one more person in the
// lineup. No screens and no storage in here, so it can be tested on its own.

/** The id the artist's own director goes by, here and on the server. */
export const OWN_ID = 'mine';

export const NAME_MAX = 24;
export const NOTE_MAX = 240;

const faceOf = (options: DirectorOptions | undefined, id: string) => options?.faces.find((f) => f.id === id) ?? options?.faces[0];

/**
 * Their director as someone in the lineup. The picture links come from the server and run out, so
 * until they're read it's a name without a face.
 */
export function asMember(own: OwnDirector, options?: DirectorOptions): CastMember {
  const face = faceOf(options, own.face);
  const voice = options?.voices.find((v) => v.id === own.voice) ?? options?.voices.find((v) => v.id === face?.voice);
  const style = options?.styles.find((x) => x.id === own.style) ?? options?.styles[0];
  return {
    id: OWN_ID,
    name: own.name.trim() || face?.name || 'Your director',
    style: style?.label,
    line: style?.line,
    image: face?.image,
    poster: face?.poster,
    video: face?.video,
    sample: voice?.sample,
    from: { face: own.face, voice: own.voice, style: own.style },
  };
}

/** Where making one starts: the one they already made, or whoever they're working with now. */
export function startingPoint(options: DirectorOptions, own?: OwnDirector, now?: CastMember): OwnDirector {
  if (own) {
    const face = faceOf(options, own.face)!;
    // A name they never typed stays the one that goes with the face, whichever face that is.
    return { ...own, face: face.id, voice: options.voices.some((v) => v.id === own.voice) ? own.voice : face.voice, name: own.name === face.name ? '' : own.name };
  }
  const face = faceOf(options, now?.from?.face ?? '')!;
  return {
    face: face.id,
    voice: options.voices.some((v) => v.id === now?.from?.voice) ? now!.from!.voice : face.voice,
    style: options.styles.some((x) => x.id === now?.from?.style) ? now!.from!.style : options.styles[0].id,
    name: '',
  };
}

/** A new face, with the voice that fits it, unless the artist already picked a voice by ear. */
export function withFace(draft: OwnDirector, options: DirectorOptions, face: string, keepVoice: boolean): OwnDirector {
  return { ...draft, face, voice: keepVoice ? draft.voice : faceOf(options, face)!.voice };
}

/** Somebody new: a face that isn't the one on screen, a voice in the range that fits it, any attitude. */
export function surprise(draft: OwnDirector, options: DirectorOptions, random: () => number = Math.random): OwnDirector {
  const pick = <T,>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const face = pick(options.faces.filter((f) => f.id !== draft.face)) ?? options.faces[0];
  const low = options.voices.find((v) => v.id === face.voice)?.low;
  const voices = options.voices.filter((v) => low === undefined || v.low === low);
  return { ...draft, face: face.id, voice: (pick(voices) ?? options.voices[0]).id, style: (pick(options.styles.filter((x) => x.id !== draft.style)) ?? options.styles[0]).id };
}

/** Ready to keep: named, trimmed, and with nothing empty in it. */
export function finished(draft: OwnDirector, options: DirectorOptions): OwnDirector {
  const trim = (x: string | undefined, max: number) => x?.replace(/\s+/g, ' ').trim().slice(0, max).trim() || undefined;
  const callMe = trim(draft.callMe, NAME_MAX);
  const note = trim(draft.note, NOTE_MAX);
  return {
    face: draft.face,
    voice: draft.voice,
    style: draft.style,
    name: trim(draft.name, NAME_MAX) ?? faceOf(options, draft.face)?.name ?? 'Your director',
    ...(draft.push ? { push: draft.push } : {}),
    ...(callMe ? { callMe } : {}),
    ...(note ? { note } : {}),
  };
}

/** What was kept on this device, if it still reads as a director. */
export function readOwn(x: unknown): OwnDirector | undefined {
  const o = x as Partial<OwnDirector> | undefined;
  if (!o || typeof o !== 'object') return undefined;
  if (typeof o.face !== 'string' || typeof o.voice !== 'string' || typeof o.style !== 'string' || typeof o.name !== 'string') return undefined;
  return {
    face: o.face,
    voice: o.voice,
    style: o.style,
    name: o.name,
    ...(o.push === 'easy' || o.push === 'hard' ? { push: o.push } : {}),
    ...(typeof o.callMe === 'string' ? { callMe: o.callMe } : {}),
    ...(typeof o.note === 'string' ? { note: o.note } : {}),
  };
}

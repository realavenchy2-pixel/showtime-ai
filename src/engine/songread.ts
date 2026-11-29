import type { Section, Song, SongRead, SongRef, Vibe } from './types';

// The director's read of a song before anything is planned: genre, mood, how the energy moves,
// how much the vocal carries it, and songs that sound like it with what their videos do. On a live
// project this comes from the studio server; in the demo it's read from the song itself, and the
// songs it sounds like are samples. The plan takes them as inspiration, never as something to copy.

const GENRES: Record<Vibe, string[]> = {
  Drill: ['Rap / hip-hop', 'Drill'],
  Trap: ['Rap / hip-hop', 'Trap'],
  Melodic: ['Rap / hip-hop', 'Melodic rap', 'R&B'],
  'Boom bap': ['Rap / hip-hop', 'Boom bap'],
  Dark: ['Rap / hip-hop', 'Dark trap'],
};

type Mood = SongRead['moods'][number]['name'];

const MOODS: Record<Vibe, Partial<Record<Mood, number>>> = {
  Drill: { aggressive: 0.7, dark: 0.6, energetic: 0.6, scary: 0.3 },
  Trap: { energetic: 0.6, aggressive: 0.5, uplifting: 0.4, sexy: 0.3 },
  Melodic: { romantic: 0.5, chill: 0.5, sad: 0.45, uplifting: 0.35 },
  'Boom bap': { uplifting: 0.5, chill: 0.45, energetic: 0.4 },
  Dark: { dark: 0.7, aggressive: 0.45, scary: 0.4, sad: 0.3 },
};

/** Sample references for the demo: what videos for songs like this tend to do. No real songs. */
const SAMPLE_REFS: Record<Vibe, { title: string; takeaways: string[] }[]> = {
  Drill: [
    { title: 'Night block, crew energy', takeaways: ['Handheld and close to the lens on the hardest bars', 'The whole crew in frame for the hook', 'Cold streetlight, no color'] },
    { title: 'Parking garage, one light', takeaways: ['One hard light from the side', 'Long takes, very few cuts in the verses', 'Low angles all the way through'] },
    { title: 'Rooftop at dusk', takeaways: ['Opens on one slow wide of the city', 'Cuts on every bar once the drums drop'] },
  ],
  Trap: [
    { title: 'Luxury night out', takeaways: ['Opens on one slow wide, then lives in close-ups', 'Cars and the fit in b-roll between verses', 'Warm practical lights, deep shadows'] },
    { title: 'Studio session', takeaways: ['Mostly medium shots at the mic', 'Quick punch-ins on the beat', 'The crew reacting between bars'] },
    { title: 'Desert road, one car', takeaways: ['Wide and low on the hook', 'Golden hour, long shadows'] },
  ],
  Melodic: [
    { title: 'Rain on the window', takeaways: ['Mostly close-ups, the camera barely moves', 'Soft window light, blue night', 'Slow push-ins on the emotional lines'] },
    { title: 'Empty city at night', takeaways: ['Long wides where the artist looks small', 'Neon reflections, wet streets'] },
    { title: 'Back home', takeaways: ['Real places from the story, shot simply', 'Family photos and old spots as b-roll'] },
  ],
  'Boom bap': [
    { title: 'Corner store, daylight', takeaways: ['Fisheye close to the lens', 'Real neighborhood, real people in the back', 'Film grain, warm color'] },
    { title: 'Record crates', takeaways: ['Medium shots, steady camera', 'Cuts on the snare'] },
    { title: 'Subway platform', takeaways: ['One long take for the first verse', 'The train as the big moment'] },
  ],
  Dark: [
    { title: 'Black room, one light', takeaways: ['Almost nothing in frame but the artist', 'Hard rim light, deep black', 'Slow, menacing push-ins'] },
    { title: 'Fog and red light', takeaways: ['Silhouettes in the intro', 'Close-ups that hold too long on purpose'] },
    { title: 'Abandoned building', takeaways: ['Wide and empty, the artist alone', 'Flicker and grain'] },
  ],
};

const fastBpm = (bpm: number) => bpm >= 135;

/** How loud the song is over time, in even slices from start to end, 0 to 1. */
export function energyCurve(song: Song, slices = 24): number[] {
  const peaks = song.peaks;
  if (peaks && peaks.length >= slices) {
    const per = peaks.length / slices;
    const out = Array.from({ length: slices }, (_, i) => {
      const part = peaks.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per)));
      return part.reduce((a, b) => a + b, 0) / part.length;
    });
    const top = Math.max(...out, 1e-4);
    return out.map((v) => Math.round((v / top) * 100) / 100);
  }
  // No waveform yet: the song's own parts say where it lifts.
  const level = (s: Section | undefined) => (!s ? 0.6 : s.kind === 'hook' ? 0.9 : s.kind === 'intro' || s.kind === 'outro' ? 0.4 : s.kind === 'bridge' ? 0.5 : 0.65);
  return Array.from({ length: slices }, (_, i) => {
    const t = ((i + 0.5) / slices) * song.durationSec;
    return level(song.sections.find((s) => t >= s.start && t < s.end));
  });
}

/** The demo's read: from the vibe, the tempo and the waveform. Sample references only in the demo. */
export function readSong(song: Song, vibe: Vibe, opts: { samples: boolean }): SongRead {
  const energy = energyCurve(song);
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  const spread = Math.max(...energy) - Math.min(...energy);
  const moods = { ...MOODS[vibe] };
  if (fastBpm(song.bpm)) moods.energetic = Math.min(0.9, (moods.energetic ?? 0.3) + 0.15);
  if (song.bpm < 80) moods.chill = Math.max(moods.chill ?? 0, 0.35);
  const refs: SongRef[] = opts.samples
    ? SAMPLE_REFS[vibe].map((r) => ({ title: r.title, artist: 'Sample reference', takeaways: r.takeaways, sample: true }))
    : [];
  return {
    source: 'demo',
    bpm: Math.round(song.bpm),
    genres: GENRES[vibe],
    moods: (Object.entries(moods) as [Mood, number][])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, score]) => ({ name, score })),
    energy,
    energyLevel: mean >= 0.62 ? 'high' : mean >= 0.42 ? 'medium' : 'low',
    energyMoves: spread >= 0.35,
    voice: song.lyrics.length ? 'high' : 'medium',
    similar: refs,
  };
}

/** "Aggressive, energetic and dark": the moods as the director says them. */
export function moodWords(read: SongRead): string {
  const names = read.moods.map((m) => m.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

/** What the songs it sounds like have in common, said as one idea for the plan. */
export function referenceIdea(read: SongRead): string | undefined {
  const lines = read.similar.flatMap((r) => r.takeaways.slice(0, 1));
  if (!lines.length) return undefined;
  return `Videos for songs like yours: ${lines.map((l) => l.charAt(0).toLowerCase() + l.slice(1)).join('; ')}. We take the feel, not the shots: everything else comes from your song and your words.`;
}

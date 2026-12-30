import type { LyricLine, Section, Song, SongRead, SongRef, Vibe } from './types';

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

/** What a song is about, from its words. The first ones the words hit, strongest first. */
const THEMES: { theme: string; words: RegExp }[] = [
  { theme: 'Coming up from nothing', words: /\b(grind\w*|hustl\w*|came up|come up|from the bottom|broke|made it|starv\w*|bands|racks|paper|rich)\b/g },
  { theme: 'Loyalty to the day ones', words: /\b(loyal\w*|day ones?|my (dogs|guys|gang|brothers?|bros?|twin)|real ones?|snakes?|fake|ride or die|crew|squad)\b/g },
  { theme: 'Love and heartbreak', words: /\b(love|lovin|heart\w*|miss(ing)? you|baby|my girl|my ex|left me|lonely)\b/g },
  { theme: 'Pain and what it cost', words: /\b(pain|cry\w*|tears?|lost|grave|rip|hurt\w*|demons?|scars?|funeral)\b/g },
  { theme: 'Flexing on the win', words: /\b(ice|icy|drip|chains?|flex\w*|whips?|foreign|designer|stunt\w*|rollie|cartier|bust down)\b/g },
  { theme: 'Street life and survival', words: /\b(block|streets?|opps?|trenches|hood|slid\w*|smoke|war|pole|survive\w*)\b/g },
  { theme: 'The night out', words: /\b(party|club|tonight|turn(t| up)|drinks?|bottles?|dance|vibes?)\b/g },
];

const VIBE_THEME: Record<Vibe, string> = {
  Drill: 'Street life and survival',
  Trap: 'Flexing on the win',
  Melodic: 'Love and heartbreak',
  'Boom bap': 'Coming up from nothing',
  Dark: 'Pain and what it cost',
};

/** The demo's read of what a song is about: its words and what the artist said, or its vibe. */
export function themesFor(song: Song, vibe: Vibe, said = ''): string[] {
  const text = `${song.lyrics.map((l) => l.words.map((w) => w.text).join(' ')).join(' ')} ${said}`.toLowerCase();
  const hits = THEMES.map((t) => ({ theme: t.theme, n: text.match(t.words)?.length ?? 0 }))
    .filter((t) => t.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((t) => t.theme);
  return (hits.length ? hits : [VIBE_THEME[vibe]]).slice(0, 2);
}

/** Demo stand-ins for songs that say the same thing, and how their videos tell it. No real songs. */
const SAMPLE_STORIES: Record<string, string[]> = {
  'Coming up from nothing': ['Opens where it started: the old room, the old block', 'Cuts between then and now', 'Ends on the first big win, shot wide'],
  'Loyalty to the day ones': ['The real crew, not extras, in every hook', 'Old photos and the spots they grew up in', 'One shot of everybody together at the end'],
  'Love and heartbreak': ['Empty places where the other person used to be', 'Close-ups that hold on the hard lines', 'Rain, night and one warm light'],
  'Pain and what it cost': ['Quiet, still shots before the loud ones', 'The places that hold the memory', 'Ends on one face, no cut'],
  'Flexing on the win': ['The win shown, never told: cars, fits, the view', 'Slow motion on the jewelry', 'Starts small, ends in the biggest room'],
  'Street life and survival': ['The real neighborhood, shot handheld', 'The crew watching the corners', 'Night, streetlight and long shadows'],
  'The night out': ['Starts getting ready, ends at last call', 'Flash photos and quick cuts', 'Everybody moving, the camera too'],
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
export function readSong(song: Song, vibe: Vibe, opts: { samples: boolean; said?: string }): SongRead {
  const energy = energyCurve(song);
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  const spread = Math.max(...energy) - Math.min(...energy);
  const moods = { ...MOODS[vibe] };
  if (fastBpm(song.bpm)) moods.energetic = Math.min(0.9, (moods.energetic ?? 0.3) + 0.15);
  if (song.bpm < 80) moods.chill = Math.max(moods.chill ?? 0, 0.35);
  const themes = themesFor(song, vibe, opts.said);
  const refs: SongRef[] = opts.samples
    ? [
        ...SAMPLE_REFS[vibe].map((r): SongRef => ({ title: r.title, artist: 'Sample reference', takeaways: r.takeaways, sample: true, match: 'sound' })),
        ...themes.map((theme): SongRef => ({ title: `A song about ${theme.charAt(0).toLowerCase()}${theme.slice(1)}`, artist: 'Sample reference', takeaways: SAMPLE_STORIES[theme] ?? [], sample: true, match: 'words', why: theme })),
      ]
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
    themes,
    similar: refs,
  };
}

/** "Aggressive, energetic and dark": the moods as the director says them. */
export function moodWords(read: SongRead): string {
  const names = read.moods.map((m) => m.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

/** "Coming up from nothing and loyalty to the day ones": what the song is about, said plainly. */
export function themeWords(read: SongRead): string {
  const t = (read.themes ?? []).map((x, i) => (i ? x.charAt(0).toLowerCase() + x.slice(1) : x));
  return t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t.at(-1)}` : (t[0] ?? '');
}

/** The songs that sound like it, and the songs whose words say the same thing. */
export const soundRefs = (read: SongRead) => read.similar.filter((r) => r.match !== 'words');
export const wordRefs = (read: SongRead) => read.similar.filter((r) => r.match === 'words');

const lower = (l: string) => l.charAt(0).toLowerCase() + l.slice(1);

/** What the songs it sounds like have in common, said as one idea for the plan. */
export function referenceIdea(read: SongRead): string | undefined {
  const lines = soundRefs(read).flatMap((r) => r.takeaways.slice(0, 1));
  if (!lines.length) return undefined;
  return `Videos for songs like yours: ${lines.map(lower).join('; ')}. We take the feel, not the shots: everything else comes from your song and your words.`;
}

/** How videos for songs about the same thing tell it, as one idea for the plan: the story, in your places. */
export function storyIdea(read: SongRead): string | undefined {
  const refs = wordRefs(read);
  const lines = refs.flatMap((r) => r.takeaways.slice(0, 1));
  if (!lines.length) return undefined;
  const about = themeWords(read) || refs[0].why;
  return `${about ? `Your song is about ${lower(about)}. ` : ''}Videos for songs that say the same thing: ${lines.map(lower).join('; ')}. We tell your story, in your places, with your people.`;
}

/**
 * One line as it was heard, and the second of the song it starts. `end`: when its last word starts, if that was heard
 * too. `at`: when every one of them does. `or`: what else it could be saying.
 */
export interface HeardLine {
  start: number;
  end?: number;
  text: string;
  at?: number[];
  or?: string[];
}

/**
 * The words as heard, made into the song's lyric lines, in the part of the song where each one starts. A word lands
 * when it's said, where that's known, or evenly across its line at a rapper's pace at most.
 */
export function linesFromHeard(song: Song, heard: HeardLine[]): LyricLine[] {
  const sorted = heard.filter((h) => h.text.trim() && h.start >= 0 && h.start < song.durationSec).sort((a, b) => a.start - b.start);
  return sorted.flatMap((h, i) => {
    const words = h.text.trim().split(/\s+/);
    const known = h.at?.length === words.length && h.at.every((t, j) => t >= (h.at![j - 1] ?? 0)) ? h.at : undefined;
    const next = sorted[i + 1]?.start ?? song.durationSec;
    const room = Math.max(0.2, next - h.start);
    // To the last word where that was heard: it lands there, and the ones before it are spread up to it.
    const last = h.end !== undefined && h.end > h.start && words.length > 1 ? Math.min(h.end - h.start, room - 0.05, words.length * 0.9) : 0;
    const span = last > 0.15 * (words.length - 1) ? (last * words.length) / (words.length - 1) : Math.min(room, words.length * 0.45);
    const section = [...song.sections].reverse().find((s) => s.start <= h.start) ?? song.sections[0];
    if (!section) return [];
    return [
      {
        sectionId: section.id,
        words: words.map((text, j) => ({ text, t: Math.round((known?.[j] ?? h.start + (span * j) / words.length) * 100) / 100 })),
        ...(h.or?.length ? { or: h.or } : {}),
      },
    ];
  });
}

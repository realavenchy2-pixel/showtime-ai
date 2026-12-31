import type { BandPlayer, FormatPick, Project, SongRead } from './types';

// The live band behind the artist. The song says who's in it: what's loud in the beat is somebody on the
// instrument, so what you see is what you hear. The artist can change it.

export const BAND: {
  id: BandPlayer;
  name: string;
  /** The person, for the background. */
  who: string;
  /** Where they are in the frame, from the camera. */
  where: string;
  /** Where they are in the picture: how far out from the middle, 1 being the edge of the frame, and how many meters behind the artist. */
  at: [number, number];
  /** What the camera cuts to: hands and the instrument, never a face, so it's always the same player. */
  hands: string;
}[] = [
  { id: 'drums', name: 'Drummer', who: 'a drummer on a full kit with a worn rug under it', where: 'behind the artist, a little to the left', at: [-0.5, 1.45], hands: "Extreme close-up of a drummer's hands and sticks on a snare and hi-hat, one hard hit, the cymbal still shaking" },
  { id: 'bass', name: 'Bass', who: 'a bass player on an electric bass', where: 'at the left edge of the frame, half in it', at: [-0.98, 0.55], hands: 'Extreme close-up of fingers plucking the thick strings of an electric bass, the string still moving' },
  { id: 'keys', name: 'Keys', who: 'a keyboard player at a keyboard on a stand', where: 'at the right edge of the frame, half in it', at: [0.98, 0.55], hands: 'Extreme close-up of two hands playing chords on a keyboard, seen low along the keys' },
  { id: 'guitar', name: 'Guitar', who: 'a guitarist on an electric guitar', where: 'behind on the right', at: [0.52, 1.35], hands: 'Extreme close-up of a hand sliding up the neck of an electric guitar' },
  { id: 'strings', name: 'Strings', who: 'a violinist and a cellist', where: 'behind on the right, seated', at: [0.94, 1.6], hands: 'Extreme close-up of a bow digging into the strings of a cello' },
  { id: 'horns', name: 'Horns', who: 'a trumpet player and a sax player', where: 'behind on the left, standing', at: [-0.94, 1.85], hands: 'Extreme close-up of fingers pressing the valves of a trumpet, light sliding along the brass' },
  { id: 'percussion', name: 'Percussion', who: 'a percussionist on congas', where: 'behind on the far right', at: [0.7, 2.1], hands: 'Extreme close-up of open palms slapping a conga' },
  { id: 'dj', name: 'DJ', who: 'a DJ at two turntables with one headphone on', where: 'behind the artist, over their right shoulder', at: [0.3, 1.95], hands: 'Extreme close-up of a hand pulling a record back on a turntable' },
];

/** More than this and nobody can be told apart behind one artist. */
export const MOST_PLAYERS = 5;
/** What nearly every rap record comes down to, until the song's been heard. */
const USUAL: BandPlayer[] = ['drums', 'bass', 'keys'];

export const player = (id: BandPlayer) => BAND.find((x) => x.id === id)!;

export function cleanBand(ids: unknown): BandPlayer[] | undefined {
  if (!Array.isArray(ids)) return undefined;
  const known = BAND.map((x) => x.id).filter((id) => ids.includes(id));
  return known.length ? known.slice(0, MOST_PLAYERS) : undefined;
}

/** Who the song calls for, and whether that's from hearing it or a guess. */
export function heardBand(read: SongRead | undefined): { players: BandPlayer[]; heard: boolean } {
  const heard = cleanBand(read?.band?.map((x) => x.player));
  return heard ? { players: heard, heard: true } : { players: USUAL, heard: false };
}

/** The band in this video: the artist's own pick, or who the song calls for. */
export function bandOf(p: Pick<Project, 'format' | 'songRead'>): BandPlayer[] {
  return cleanBand(p.format?.band) ?? heardBand(p.songRead).players;
}

/** Somebody in or out. There's always at least one. */
export function toggleBand(p: Pick<Project, 'format' | 'songRead'>, id: BandPlayer): FormatPick['band'] {
  const now = bandOf(p);
  const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
  return next.length > MOST_PLAYERS || !next.length ? now : cleanBand(next);
}

/** The band in one sentence, placed the way the camera sees them. */
export function bandWords(players: BandPlayer[]): string {
  const all = players.map((id) => `${player(id).who}, ${player(id).where}`);
  return `A live band plays with the artist, everyone on their own instrument and watching each other, never the camera: ${all.join('; ')}.`;
}

/** "Drummer, bass and keys". */
export function bandNames(players: BandPlayer[]): string {
  const names = players.map((id, i) => (i ? player(id).name.replace('DJ', 'a DJ').toLowerCase().replace('a dj', 'a DJ') : player(id).name));
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Whether it cuts away to the band's hands: what the artist said, or yes when the band is built around them, or when the video they're following does. */
export function closeUpsOn(p: Pick<Project, 'format' | 'backgrounds' | 'follow'>): boolean {
  return p.format?.closeUps ?? (p.backgrounds !== 'real' || !!p.follow);
}

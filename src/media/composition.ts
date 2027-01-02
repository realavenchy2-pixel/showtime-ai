import { HOLD_SEC, videoRange } from '@/engine/actions';
import { anglesOver, cutsAngles, faceIn, faceOver, type Crop } from '@/engine/angles';
import { ANIME_FPS, animeCues } from '@/engine/anime';
import { overHand } from '@/engine/byHand';
import { cutsBits } from '@/engine/bits';
import { cutawayWindows, performancePieces, type CutawayWindow } from '@/engine/broll';
import { named } from '@/engine/edits';
import { readyFills } from '@/engine/fill';
import { cameraLook, lookGrade } from '@/engine/cameraLooks';
import { gameScreen, type GameScreen } from '@/engine/game';
import { openingFlash } from '@/engine/hook';
import { buildCues, fxPack, LOOK_GRADE, NEUTRAL_GRADE, type Grade } from '@/engine/fx';
import { spotlight, type Wash } from '@/engine/spotlight';
import { behindThem, throwsOver, type Money } from '@/engine/whiteRoom';
import type { Fill, CameraLookId, Format, FxCue, LyricLine, Project, Shot, Song, Take, TakeAngle } from '@/engine/types';

// Turns a project into what the player draws: which footage is on screen at every moment of the song,
// what color it wears, and which effects hit when. The same description drives the preview and the export.

export interface CompSegment {
  start: number;
  end: number;
  /** Footage to draw. Missing for stretches of the song no take covers. */
  source?: {
    /** Key into `Composition.sources`. */
    id: string;
    /** Seconds into the file at song time `start`. */
    mediaAt: number;
  };
  /** Stand-in color for the look, until a real switched shot replaces the footage. */
  grade?: Grade;
  /** Shown over generated stand-ins: which cutaway this is, and what it's called there. */
  caption?: string;
  tag?: string;
  /** How far the picture pushes in from start to end: a drawing that holds still. */
  push?: number;
  /** A closer angle on the same take. */
  crop?: Crop;
  /** The room goes dark behind them here, and this is the light that hits it. */
  wash?: Wash;
  /** There's no room behind them here: it's white, with money coming down. */
  bare?: boolean;
  /** Performance a finished SwitchX shot covers (the file itself, or its stand-in in demo mode). */
  switched?: boolean;
  kind: 'take' | 'broll' | 'gap';
}

export interface CompSource {
  id: string;
  /** The media file. Stand-ins (sample projects) have none and are drawn instead. */
  mediaId?: string;
  /** A remote file, e.g. a switched shot from the server. */
  url?: string;
  /** A picture, not a video. */
  still?: boolean;
  angle: TakeAngle;
}

export interface Composition {
  title: string;
  /** Song time where the video starts: 0 for the full song, later for a snippet. */
  startSec: number;
  /** Song time where the video ends. */
  durationSec: number;
  bpm: number;
  downbeatSec: number;
  /** Width over height of the frame. */
  aspect: number;
  segments: CompSegment[];
  sources: CompSource[];
  cues: FxCue[];
  /** The camera look its color comes from, whole. Its grain and dark corners are in `grade`. */
  look?: CameraLookId;
  grade: Grade;
  letterbox: boolean;
  lyrics: LyricLine[];
  kineticLyrics: boolean;
  /** The footage changes only this often, under a camera and effects that move on every frame: drawn on twos. */
  stepFps?: number;
  /** Premium sound effects under the song: where each starts, how long it plays, and its file on this device. */
  sfx: { at: number; dur: number; mediaId: string }[];
  /** Straight from the camera until here, then a flash and the finished picture. */
  rawUntil?: number;
  /** The first line is up from here, all of it, before anybody gets to it in the song: there are words to read right away. */
  leadIn?: number;
  /** The last moment belongs to whoever directed it. */
  credit?: Credit;
  /** The screen of a game snippet, over the picture: the map, the mission, the money. */
  game?: GameScreen;
  /** The song's name all over the wall behind them, when the light first hits. */
  sign?: Sign;
  /** The money in the white room. */
  money?: Money;
}

/** Words behind somebody. They're only drawn where there's a cutout of them to put it behind. */
export interface Sign {
  text: string;
  /** When it's up, in song time. */
  up: { start: number; end: number }[];
}

/** "Directed by", over the end of the video, the way a music video signs off. */
export interface Credit {
  /** Song time it comes up. */
  at: number;
  title: string;
  by: string;
  /** Who that is and where to find them. */
  where: string;
  /** Up for less than a second, so the title is as big as it goes and the rest is small. */
  quick?: boolean;
}

/** How long the credit is up, and how long on something that's over in fifteen seconds. */
export const CREDIT_SEC = 1.7;
export const QUICK_CREDIT_SEC = 0.9;

export function aspectOf(format: Format): number {
  return format === '16:9' ? 16 / 9 : format === '9:16' ? 9 / 16 : format === '4:5' ? 4 / 5 : 1;
}

/** The format the studio previews in: the one the video is shot for. */
export function previewFormat(p: Pick<Project, 'formats'>): Format {
  return p.formats[0] ?? '16:9';
}

export interface CompositionOptions {
  format?: Format;
  /** Draw effects and the pack's grade. Off for raw footage review. */
  effects?: boolean;
  /** Show only this take, start to finish. */
  soloTakeId?: string;
  /** Put the finished "change any part" clips in. Off when rendering the stretch to change. */
  fills?: boolean | string[];
  /** Who directed it, to sign the end of it. */
  credit?: Omit<Credit, 'at' | 'title' | 'quick'>;
  /**
   * Made to be scrolled past, and to stop somebody who is: the first line is up inside the first second, and the
   * credit is quick. `raw`: it opens on a blink of the take before the flash. `clean`: on the finished picture.
   */
  opens?: 'raw' | 'clean';
}

/**
 * Splits a stretch of one take over the switched shots that cover it. A stretch can span two shots
 * (the first pass and a fill-in for a dropped cutaway); parts no finished shot covers come back without one.
 */
function overShots(shots: Shot[], takeId: string, start: number, end: number): { start: number; end: number; shot?: Shot }[] {
  const mine = shots.filter((s) => s.takeId === takeId && (s.status === 'ready' || s.status === 'approved'));
  const out: { start: number; end: number; shot?: Shot }[] = [];
  let t = start;
  while (t < end - 0.01) {
    const here = mine.filter((s) => s.start <= t + 0.02 && s.end > t + 0.02).sort((a, b) => b.end - a.end)[0];
    if (here) {
      const to = Math.min(end, here.end);
      out.push({ start: t, end: to, shot: here });
      t = to;
    } else {
      const next = mine.filter((s) => s.start > t + 0.02).sort((a, b) => a.start - b.start)[0];
      const last = out[out.length - 1];
      // The take ran out a hair early: the switched shot holds its last frame, never a flash of the real room.
      if (!next && last?.shot && end - t <= HOLD_SEC + 0.01) {
        last.end = end;
        break;
      }
      const to = Math.min(end, next ? next.start : end);
      out.push({ start: t, end: to });
      t = to;
    }
  }
  return out;
}

const PICTURE_PARTS = ['song', 'takes', 'handSwitches', 'clips', 'cut', 'shots', 'looks', 'broll', 'fills', 'fx', 'cameraLook', 'final', 'formats', 'range', 'skipped', 'title', 'anime'] as const satisfies readonly (keyof Project)[];

/** The parts of a project the picture is made from, and nothing else gets read: a player only draws again when one changes. */
export type Picture = Pick<Project, (typeof PICTURE_PARTS)[number]>;

/** Whether two would draw the same. A shot's progress changes five times a second in the switch; only what's back shows. */
export function samePicture(a: Picture, b: Picture): boolean {
  const back = (p: Picture) => p.shots.map((s) => `${s.status[0]}${s.renderUrl ? 1 : 0}`).join('');
  // The same for anime: what's being made comes and goes, what's drawn is what shows.
  const drawn = (p: Picture) => p.anime && [p.anime.style, p.anime.title, p.anime.hud, p.anime.radio?.song, p.anime.radio?.artist, ...p.anime.shots.map((s) => [s.start, s.end, s.beat, s.art?.mediaId, s.clip?.mediaId, ...Object.values(s.play ?? {})].join())].join('|');
  return PICTURE_PARTS.every((part) => a[part] === b[part] || (part === 'shots' && back(a) === back(b)) || (part === 'anime' && drawn(a) === drawn(b)));
}

export function buildComposition(p: Picture, opts: CompositionOptions = {}): Composition | null {
  const song = p.song;
  if (!song) return null;
  const takes = new Map<string, Take>(p.takes.map((t) => [t.id, t]));
  const sources = new Map<string, CompSource>();
  const takeSource = (t: Take): CompSource => {
    const existing = sources.get(t.id);
    if (existing) return existing;
    const src: CompSource = { id: t.id, mediaId: t.mediaId, angle: t.angle };
    sources.set(t.id, src);
    return src;
  };

  if (p.anime) return animeComposition(p, song, opts);

  let segments: CompSegment[] = [];
  const solo = opts.soloTakeId ? takes.get(opts.soloTakeId) : undefined;
  if (solo) {
    segments = [{ start: solo.start, end: solo.end, kind: 'take', source: { id: takeSource(solo).id, mediaAt: solo.mediaOffsetSec } }];
  } else if (p.cut.segments.length) {
    // The cutaways go in first (a stand-in until the clip is back); the performance fills the rest,
    // from the switched shot where one is back.
    const windows = cutawayWindows(p, 'planned');
    for (const seg of p.cut.segments) {
      const take = takes.get(seg.takeId);
      if (!take) {
        segments.push({ start: seg.start, end: seg.end, kind: 'gap' });
        continue;
      }
      const look = p.looks[seg.sectionId];
      for (const piece of performancePieces({ cut: { ...p.cut, segments: [seg] } }, windows)) {
        for (const part of overShots(p.shots, take.id, piece.start, piece.end)) {
          const shot = part.shot;
          if (shot?.renderUrl) {
            // The real switched shot: its file starts at the shot's own start, handles included.
            const id = `shot:${shot.id}`;
            if (!sources.has(id)) sources.set(id, { id, mediaId: shot.renderMediaId, url: shot.renderUrl, angle: take.angle });
            segments.push({ start: part.start, end: part.end, kind: 'take', switched: true, source: { id, mediaAt: part.start - shot.start } });
          } else {
            for (const bit of overHand(p.handSwitches, take.id, part.start, part.end)) {
              if (bit.hand) {
                // Switched outside the app and brought back: its file starts where the piece does.
                const id = `hand:${bit.hand.id}`;
                if (!sources.has(id)) sources.set(id, { id, mediaId: bit.hand.mediaId, angle: take.angle });
                segments.push({ start: bit.start, end: bit.end, kind: 'take', switched: true, source: { id, mediaAt: bit.start - bit.hand.start + SAME_FRAME } });
                continue;
              }
              segments.push({
                start: bit.start,
                end: bit.end,
                kind: 'take',
                switched: !!shot || undefined,
                source: { id: takeSource(take).id, mediaAt: take.mediaOffsetSec + (bit.start - take.start) },
                grade: shot && look && look.location !== 'custom' ? LOOK_GRADE[look.location] : undefined,
              });
            }
          }
        }
      }
    }
    // What was changed before the b-roll goes under it, and anything changed since goes over all of it.
    const fills = opts.fills === false ? [] : readyFills(p).filter((f) => !Array.isArray(opts.fills) || opts.fills.includes(f.id));
    segments = withFills(fills.filter((f) => f.under), segments, sources);
    segments = withBroll(p, windows, segments, sources);
    segments = withFills(fills.filter((f) => !f.under), segments, sources);
  } else if (p.takes.length) {
    // Before the cut exists: the latest take that covers each moment.
    const last = p.takes[p.takes.length - 1];
    segments = [{ start: last.start, end: last.end, kind: 'take', source: { id: takeSource(last).id, mediaAt: last.mediaOffsetSec } }];
  }

  const effects = opts.effects ?? p.final.builds > 0;
  const pack = effects ? fxPack(p.fx.pack, p.fx) : undefined;
  const range = videoRange(p);
  if (effects && !solo && cutsAngles(p) && !cutsBits(p)) segments = withAngles(p, segments);
  if (!solo) segments = segments.map((seg) => onTheFace(p, seg));
  const behind = effects && !solo ? behindThem(p.fx) : undefined;
  const light = behind === 'light' ? spotlight(p.fx) : undefined;
  // Only their own room: somewhere new has its own light.
  const own = (seg: CompSegment) => seg.kind === 'take' && !!seg.source && !seg.switched && !seg.grade && !!takes.get(seg.source.id)?.mediaId;
  if (light) segments = segments.map((seg) => (own(seg) ? { ...seg, wash: (seg.crop?.zoom ?? 1) >= RIGHT_UP_CLOSE ? light.close : light.main } : seg));
  if (behind === 'white') segments = segments.map((seg) => (own(seg) ? { ...seg, bare: true } : seg));
  const opens = effects && !solo ? opts.opens : undefined;
  const sign = signed(p.title, range.end, opts.credit, !!opens);
  const open = opens ? opening(opens, song, range.start, segments) : {};
  return {
    ...sign,
    ...open,
    ...(opens ? nameOnTheWall(p, segments, open.rawUntil ?? range.start) : {}),
    ...(segments.some((seg) => seg.bare) ? { money: { start: range.start, throws: throwsIn(p, segments, range), faces: takes.get(segments.find((seg) => seg.bare)!.source!.id)?.faces } } : {}),
    title: p.title,
    startSec: range.start,
    durationSec: range.end,
    bpm: song.bpm,
    downbeatSec: song.downbeatSec,
    aspect: aspectOf(opts.format ?? previewFormat(p)),
    segments,
    sources: [...sources.values()],
    // In the white room the camera's on a stand and nobody touches it: it only comes in closer.
    cues: effects ? buildCues(song, p.fx).filter((c) => behind !== 'white' || c.fx === 'punchIn') : [],
    // The camera look the artist picked, or the effects pack's grade on projects from before camera looks.
    ...(effects && p.cameraLook ? { look: cameraLook(p.cameraLook).science ? p.cameraLook : undefined, grade: lookGrade(p.cameraLook, pack?.grade) } : { grade: pack?.grade ?? NEUTRAL_GRADE }),
    letterbox: !!pack?.letterbox && (opts.format ?? previewFormat(p)) === '16:9',
    // A line that's covered by the sign-off before anybody can read it doesn't come up at all.
    lyrics: lyricsIn(song.lyrics, range).filter((l) => !sign.credit || l.words[0].t < sign.credit.at - READ_SEC),
    kineticLyrics: effects && !!p.fx.effects.kineticLyrics && song.lyrics.length > 0,
    sfx: p.fx.sfx
      ? cutawayWindows(p, 'shown').flatMap((w) => {
          const idea = p.broll.ideas.find((i) => i.id === w.ideaId);
          return idea?.sfxMediaId ? [{ at: w.start, dur: w.end - w.start, mediaId: idea.sfxMediaId }] : [];
        })
      : [],
  };
}

/** This long before the cut to somebody counting money it goes up, so it's in the air when they're on the screen. */
const THROW_LEAD_SEC = 0.75;

/** When money goes up in the white room: for every piece where they're counting it, or every other bar when there's none. */
function throwsIn(p: Picture, segments: CompSegment[], range: { start: number; end: number }): number[] {
  const counting = segments.filter((seg) => seg.bare && p.takes.find((t) => t.id === seg.source?.id)?.bit === 'count').map((seg) => Math.max(range.start, seg.start - THROW_LEAD_SEC));
  return counting.length ? counting : throwsOver(p.song!, range.start, range.end);
}

const signed = (title: string, end: number, credit: CompositionOptions['credit'], quick = false): Pick<Composition, 'credit'> =>
  credit ? { credit: { ...credit, title: named(title), at: end - (quick ? QUICK_CREDIT_SEC : CREDIT_SEC), ...(quick ? { quick } : {}) } } : {};

/** The least time a line needs to be read. */
const READ_SEC = 0.5;

/** With no raw frames before it, the first line still comes up just after the picture does. */
const LEAD_SEC = 0.15;

/** How a hook opens: the take the way the phone saw it, a flash on the beat, and the first line is there to read. */
function opening(how: 'raw' | 'clean', song: Song, start: number, segments: CompSegment[]): Pick<Composition, 'rawUntil' | 'leadIn'> {
  const [first] = segments;
  const flash = openingFlash(song, start);
  // Only from the take itself: with a cutaway or a new place up first, there's no raw one of it to show.
  const raw = how === 'raw' && first?.kind === 'take' && !first.switched && !!first.source && first.start <= start + 0.05 && first.end > flash + 0.4;
  return raw ? { rawUntil: flash, leadIn: flash } : { leadIn: start + LEAD_SEC };
}

/** The least and the most a name's up behind them. A bar, when that's in between. */
const SIGN_SEC = [1.3, 2.2] as const;

/**
 * The song's name behind them as the light first hits: it's a music video, and it says so in the first second. It's back
 * once, when the camera backs off after the first time it was right in their face.
 */
function nameOnTheWall(p: Picture, segments: CompSegment[], from: number): Pick<Composition, 'sign'> {
  const seg = segmentAt(segments, from + 0.01);
  const name = named(p.title);
  if (!seg?.wash || !seg.source || !name) return {};
  const [least, most] = SIGN_SEC;
  const bar = Math.max(least, Math.min(most, 240 / p.song!.bpm));
  // Gone by the cut, so the next angle's a new picture.
  const during = (x: CompSegment, start: number) => ({ start, end: Math.min(x.end, start + bar) });
  const close = segments.findIndex((x) => x.start >= from && (x.crop?.zoom ?? 1) >= RIGHT_UP_CLOSE);
  const back = close < 0 ? undefined : segments.slice(close).find((x) => x.wash && (x.crop?.zoom ?? 1) < RIGHT_UP_CLOSE);
  const up = [during(seg, from), ...(back ? [during(back, back.start)] : [])].filter((x) => x.end - x.start >= least * 0.7);
  return up.length ? { sign: { text: name, up } } : {};
}

/** An angle this close is their face and not much else. */
const RIGHT_UP_CLOSE = 1.4;

/** A hair into the frame, so counting in seconds never lands on the one before it. */
const SAME_FRAME = 0.004;

/** The take this footage is, whatever's been done to it since: nothing moves anybody. */
function takeOf(p: Picture, sourceId: string): Take | undefined {
  const takeId = sourceId.startsWith('shot:')
    ? p.shots.find((s) => `shot:${s.id}` === sourceId)?.takeId
    : sourceId.startsWith('hand:')
      ? p.handSwitches?.find((h) => `hand:${h.id}` === sourceId)?.takeId
      : sourceId;
  return p.takes.find((t) => t.id === takeId);
}

/** A shape narrower than what was shot crops in around their face instead of the middle of the room. */
function onTheFace(p: Picture, seg: CompSegment): CompSegment {
  const face = seg.kind === 'take' && !seg.crop && seg.source ? faceOver(takeOf(p, seg.source.id)) : undefined;
  return face ? { ...seg, crop: { zoom: 1, ...face } } : seg;
}

/** Long stretches of one take become a few angles on it. What's on screen stays the same footage at the same moment. */
function withAngles(p: Picture, segments: CompSegment[]): CompSegment[] {
  const song = p.song!;
  const joined: CompSegment[] = [];
  for (const seg of segments) {
    const last = joined[joined.length - 1];
    const goesOn = last?.kind === 'take' && seg.kind === 'take' && !!seg.source && last.source?.id === seg.source.id && Math.abs(last.end - seg.start) < 0.02 && Math.abs(last.source.mediaAt + (seg.start - last.start) - seg.source.mediaAt) < 0.05;
    if (goesOn && last.grade === seg.grade) joined[joined.length - 1] = { ...last, end: seg.end };
    else joined.push(seg);
  }
  return joined.flatMap((seg) => {
    const { source } = seg;
    if (seg.kind !== 'take' || !source || source.id.startsWith('fill:')) return [seg];
    const take = takeOf(p, source.id);
    // Switched footage is cut to its shot, so its file starts somewhere else than the take's does.
    const into = (t: number) => (take ? take.mediaOffsetSec + (t - take.start) : 0);
    return anglesOver(song, seg.start, seg.end, (from, to) => faceIn(take, into(from), into(to))).map((a) => ({ ...seg, start: a.start, end: a.end, source: { ...source, mediaAt: source.mediaAt + (a.start - seg.start) }, ...(a.crop ? { crop: a.crop } : {}) }));
  });
}

/** How long it's raw before the flash, about, and how much of the finished picture comes after it. */
const REVEAL_RAW_SEC = 2.2;
const REVEAL_SEC = 13;

/**
 * A take the moment it lands: straight from the camera, a flash on the downbeat, and there's the video it
 * makes. The same picture the export would write, from this take alone.
 */
export function takeReveal(p: Project, takeId: string): Composition | null {
  const take = p.takes.find((t) => t.id === takeId);
  if (!take?.mediaId || !p.song) return null;
  const { bpm, downbeatSec } = p.song;
  const bar = 240 / bpm;
  const range = videoRange(p);
  const start = Math.max(take.start, Math.min(range.start, take.end - 1));
  const last = Math.min(take.end, Math.max(range.end, start + 1));
  let flash = downbeatSec + Math.ceil((start + REVEAL_RAW_SEC * 0.8 - downbeatSec) / bar - 0.02) * bar;
  if (flash > last - 1.5) flash = start + (last - start) * 0.3;
  const end = last - start > REVEAL_SEC + bar ? Math.min(last, flash + Math.round((REVEAL_SEC - REVEAL_RAW_SEC) / bar) * bar) : last;
  const only: Project = { ...p, shots: [], handSwitches: undefined, fills: undefined, cut: { ...p.cut, segments: [{ id: 'reveal', sectionId: '', start, end, takeId }] }, broll: { ...p.broll, ideas: [] }, range: { start, end } };
  const comp = buildComposition(only, { effects: true });
  return comp && { ...comp, rawUntil: flash };
}

/** The words sung in this part, so a line cut off by where it starts doesn't open with words nobody hears. */
function lyricsIn(lyrics: LyricLine[], range: { start: number; end: number }): LyricLine[] {
  return lyrics.flatMap((l) => {
    const words = l.words.filter((w) => w.t >= range.start - 0.08 && w.t < range.end);
    return words.length ? [words.length === l.words.length ? l : { ...l, words }] : [];
  });
}

/** How far a drawing pushes in while it holds. */
const HELD_PUSH = 0.09;

/**
 * An anime snippet: every shot is its clip, or its drawing with a slow push until there is one, so it plays
 * to the song from the first drawing on. Its color is the drawing's own.
 */
function animeComposition(p: Picture, song: NonNullable<Project['song']>, opts: CompositionOptions): Composition {
  const range = videoRange(p);
  const sources: CompSource[] = [];
  const segments = p.anime!.shots.map((s, i): CompSegment => {
    const from = s.clip ? { mediaId: s.clip.mediaId, url: s.clip.url } : s.art ? { mediaId: s.art.mediaId, still: true } : undefined;
    if (!from) return { start: s.start, end: s.end, kind: 'gap', tag: `SHOT ${i + 1}`, caption: s.beat || s.line };
    const id = `anime:${from.mediaId}`;
    sources.push({ id, angle: 'Wide', ...from });
    return { start: s.start, end: s.end, kind: 'take', source: { id, mediaAt: 0 }, ...(s.clip ? {} : { push: HELD_PUSH }) };
  });
  const effects = opts.effects ?? true;
  return {
    ...signed(p.anime?.title ?? p.title, range.end, opts.credit),
    title: p.title,
    startSec: range.start,
    durationSec: range.end,
    bpm: song.bpm,
    downbeatSec: song.downbeatSec,
    aspect: aspectOf(opts.format ?? previewFormat(p)),
    segments,
    sources,
    cues: effects ? animeCues(p) : [],
    grade: NEUTRAL_GRADE,
    letterbox: false,
    lyrics: lyricsIn(song.lyrics, range),
    kineticLyrics: effects && !!p.fx.effects.kineticLyrics && song.lyrics.length > 0,
    game: effects ? gameScreen(p) : undefined,
    // A game moves like a game; only drawings move on twos.
    ...(p.anime?.style === 'game' ? {} : { stepFps: ANIME_FPS }),
    sfx: [],
  };
}

/** Puts the cutaways into the gaps the performance left for them, and over stretches no take reaches. */
function withBroll(p: Picture, windows: CutawayWindow[], segments: CompSegment[], sources: Map<string, CompSource>): CompSegment[] {
  if (!windows.length) return segments;
  let out = segments;
  for (const w of windows) {
    const idea = p.broll.ideas.find((i) => i.id === w.ideaId);
    if (!idea) continue;
    const own = idea.clipId ? p.clips.find((c) => c.id === idea.clipId) : undefined;
    let source: CompSegment['source'];
    if (own?.mediaId || idea.mediaId || idea.url) {
      const id = `broll:${idea.id}`;
      sources.set(id, { id, mediaId: own?.mediaId ?? idea.mediaId, url: idea.url, angle: 'Wide' });
      // One that was played to the song starts wherever in its file it's on the beat.
      source = { id, mediaAt: idea.inAt === undefined ? 0 : idea.inAt + Math.max(0, w.start - (idea.at ?? w.start)) };
    }
    // Performance never sits under a cutaway now, but gaps can: trim whatever overlaps.
    const next: CompSegment[] = [];
    for (const seg of out) {
      if (seg.end <= w.start || seg.start >= w.end) {
        next.push(seg);
        continue;
      }
      if (seg.start < w.start) next.push({ ...seg, end: w.start });
      if (seg.end > w.end) next.push({ ...seg, start: w.end, source: seg.source ? { ...seg.source, mediaAt: seg.source.mediaAt + (w.end - seg.start) } : undefined });
    }
    next.push({ start: w.start, end: w.end, kind: 'broll', source, caption: idea.shot });
    out = next.sort((a, b) => a.start - b.start);
  }
  return out;
}

/** A changed stretch replaces whatever was on screen there: the clip was made from that exact stretch. */
function withFills(fills: Fill[], segments: CompSegment[], sources: Map<string, CompSource>): CompSegment[] {
  let out = segments;
  for (const f of fills) {
    const id = `fill:${f.id}`;
    sources.set(id, { id, mediaId: f.mediaId, url: f.url, angle: 'Wide' });
    const next: CompSegment[] = [];
    for (const seg of out) {
      if (seg.end <= f.start || seg.start >= f.end) {
        next.push(seg);
        continue;
      }
      if (seg.start < f.start) next.push({ ...seg, end: f.start });
      if (seg.end > f.end) next.push({ ...seg, start: f.end, source: seg.source ? { ...seg.source, mediaAt: seg.source.mediaAt + (f.end - seg.start) } : undefined });
    }
    next.push({ start: f.start, end: f.end, kind: 'take', source: { id, mediaAt: 0 } });
    out = next.sort((a, b) => a.start - b.start);
  }
  return out;
}

/** The parts of the takes there's a light on, and which seconds of them. */
export function litStretches(comp: Composition): { mediaId: string; from: number; to: number }[] {
  const out: { mediaId: string; from: number; to: number }[] = [];
  for (const seg of comp.segments) {
    const start = Math.max(seg.start, comp.startSec);
    const end = Math.min(seg.end, comp.durationSec);
    const mediaId = (seg.wash || seg.bare) && seg.source && comp.sources.find((s) => s.id === seg.source!.id)?.mediaId;
    if (!mediaId || end - start < 0.02) continue;
    const from = seg.source!.mediaAt + (start - seg.start);
    const to = from + (end - start);
    // Close together in the same file, it's one stretch: going through what's between costs less than starting over.
    const near = out.find((s) => s.mediaId === mediaId && from <= s.to + 1 && to >= s.from - 1);
    if (near) Object.assign(near, { from: Math.min(near.from, from), to: Math.max(near.to, to) });
    else out.push({ mediaId, from, to });
  }
  return out;
}

/** The segment on screen at song time `t`. */
export function segmentAt(segments: CompSegment[], t: number): CompSegment | undefined {
  // Segments are sorted and few; a scan is fine at 60 frames a second.
  for (const s of segments) if (t >= s.start && t < s.end) return s;
  return undefined;
}

/** The next segment after `t` that draws from a different file, for warming up its decoder. */
export function nextSource(segments: CompSegment[], t: number, currentId?: string): CompSegment | undefined {
  for (const s of segments) if (s.start > t && s.source && s.source.id !== currentId) return s;
  return undefined;
}

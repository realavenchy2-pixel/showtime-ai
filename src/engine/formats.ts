import { bandNames, bandOf, bandWords, cleanBand, closeUpsOn } from './band';
import type { Bit, CameraMove, FormatPick, Framing, Pose, Project, ShotAngle, ShotCall, VideoMode } from './types';
import { PHONE, type Behind } from './whiteRoom';

// The modes and their setups. A pro music video is scenes, worlds and b-roll. A live performance
// is one take of the whole part, at a setup people know from the freestyle sets. A live band is
// that with players around the artist, picked from what's in the song (band.ts). A
// snippet is one short take built to stop the scroll. Live and snippet setups come with the shot,
// the place and how to stand; the 3D set guide draws them, and the switch builds the place (or the
// artist shoots it for real).
//
// Setups are described in plain words, never by the shows or people that made them famous.

export interface FormatPreset {
  id: string;
  mode: Exclude<VideoMode, 'music'>;
  title: string;
  /** One line that sells it. */
  pitch: string;
  /** For snippets: how long it runs. */
  seconds?: number;
  /** The shot every take is framed as, and why, in the director's words. */
  shot: { framing: Framing; angle: ShotAngle; pose: Pose; move: CameraMove; why: string };
  /** Where the phone goes when it has to be exactly there: how high, and how far from their mark, in meters. */
  phone?: { height: number; away: number };
  /** Shot in a few bits instead of one take: the same part again, doing something else (bits.ts). */
  bits?: Bit[];
  /** How it's cut between them, once around for every 15 seconds: which bit, and how much of it that is. */
  cut?: [bit: string, share: number][][];
  /** What the phone puts behind them. It's made on the phone, so it's always shot where they are. */
  behind?: Behind;
  /** The place, written for the switch. Its words also give the props (a mic on a stand, a table). */
  place: string;
  /** What to look for when shooting it for real. */
  real: string;
  /** The room in a few words, for a cutaway in it. */
  room?: string;
  /** How to set it up, said before the take, ahead of the guide's own steps. */
  setup: string[];
  /** Shot on the artist's own street: asks for the address. */
  address?: boolean;
}

export const MODES: { id: VideoMode; title: string; detail: string }[] = [
  {
    id: 'music',
    title: 'Pro music video',
    detail: 'The full treatment: scenes about 20 seconds each, each with its own shot, plus b-roll and effects on the beat.',
  },
  {
    id: 'live',
    title: 'Live performance',
    detail: 'One take, the whole part, like the freestyle sets: a radio booth, the lunch table, your block, a stage.',
  },
  {
    id: 'band',
    title: 'Live band',
    detail: 'You on the mic with a band behind you, playing what your song is made of. One take, start to finish.',
  },
  {
    id: 'snippet',
    title: 'Snippet',
    detail: 'One short take built to stop the scroll: the walk-up, the dashboard, the floor shot, the spin.',
  },
];

export const PRESETS: FormatPreset[] = [
  // ---------- Live performance ----------
  {
    id: 'booth',
    mode: 'live',
    title: 'Radio booth freestyle',
    pitch: 'One mic, headphones on, a dim booth with color behind you. Just the bars.',
    shot: { framing: 'medium', angle: 'level', pose: 'stand', move: 'still', why: "It's all about the bars, so the camera holds still and lets you work." },
    place:
      'A dim radio studio booth: acoustic foam on the walls, a studio mic on a stand with a pop filter in front of the artist, headphones, soft red and blue practical lights glowing behind. Moody, intimate, a little smoke in the air.',
    real: 'A quiet room with a dark or plain wall behind you, one lamp on your face, a mic on a stand in front of you.',
    setup: [
      'Mic on a stand at mouth height, a hand-width from your face. No stand? A broom upright in a heavy bucket, with a sock on top.',
      'Headphones on, one ear off so you hear the room.',
      'Phone on a tripod at eye level, straight on, a little past arm’s length.',
    ],
  },
  {
    id: 'lunch',
    mode: 'live',
    title: 'Lunch table cypher',
    pitch: 'You and the crew at a cafeteria table, trading bars. Low and wide, everybody in it.',
    shot: { framing: 'wide', angle: 'low', pose: 'sit', move: 'arc', why: 'The table is the stage: low and wide so the whole crew is in it.' },
    place:
      'A school cafeteria at lunch: long tables with food trays and milk cartons, plastic chairs, lockers and a vending machine in the back, flat fluorescent light, a little film grain.',
    real: 'Any long table with chairs and the crew around it, light from above, trays or snacks on the table.',
    setup: [
      'Sit at the head of a long table, the crew down both sides, so everyone faces the phone.',
      'Phone low at the far end of the table, tilted up a touch, so the table leads to you.',
      'Someone filming slides slowly around the table while you rap.',
    ],
  },
  {
    id: 'block',
    mode: 'live',
    title: 'On the block',
    pitch: 'Your street, your people, the camera moving with you. The realest one there is.',
    shot: { framing: 'wide', angle: 'level', pose: 'stand', move: 'sway', why: 'It’s your block, so the camera moves with you and shows where you’re from.' },
    place: 'The artist’s own street, as it really is: the houses, the cars, the corner store, the light at that time of day. The crew stands behind the artist.',
    real: 'Your street at golden hour or under the streetlights, your crew behind you.',
    setup: ['Your crew behind you, a step back, a little off to each side.', 'Whoever films walks backward in front of you, phone at chest height, steady.', 'Start at the corner and walk toward the phone as the part builds.'],
    address: true,
  },
  {
    id: 'stage',
    mode: 'live',
    title: 'Live on stage',
    pitch: 'Mic in hand, lights in your face, a crowd losing it.',
    shot: { framing: 'wide', angle: 'low', pose: 'stand', move: 'arc', why: 'Low and wide makes it a show: you over the crowd, lights behind you.' },
    place:
      'A concert stage seen from the front: bright stage lights and haze behind the artist, a packed crowd at the barrier with hands up and phones out, speakers stacked at the sides.',
    real: 'Any raised spot with a bright light behind you, friends in front of you as the crowd.',
    setup: ['Mic in your hand, not on a stand. Move like you would on a real stage.', 'Phone low, below your waist, tilted up so you tower over it.', 'A light behind you, pointing at the phone, for the stage glow.'],
  },
  // ---------- Live band ----------
  {
    id: 'patio',
    mode: 'band',
    title: 'Back patio',
    pitch: 'Brick wall, wood deck, daylight. The band around you, one camera, nothing to hide behind.',
    shot: { framing: 'wide', angle: 'level', pose: 'stand', move: 'still', why: 'Everybody has to be in it: wide and dead still, so the band can be around you and you own the middle.' },
    place: 'A city back patio in soft daylight: a tall red brick wall straight behind, green vines hanging in from the left, a worn wood deck under everyone, plant pots, cables running over the boards.',
    room: 'on a back patio with a red brick wall behind, soft daylight',
    real: 'A patio, a yard or a rooftop with a wall behind you and soft daylight, no sun straight in your face. Your band around you if they came.',
    setup: [
      'A real mic in your hand if you have one, with the cable hanging. What you hold is what they see.',
      'Leave room for the band: two big steps between you and the wall, and nobody walking behind you.',
      'Phone on a tripod at chest height, far enough back to see your shoes. It never moves.',
    ],
  },
  {
    id: 'bar',
    mode: 'band',
    title: 'Old bar session',
    pitch: 'Bottles on the shelves, warm lamps, a rug on the floor. Late night, small room, loud band.',
    shot: { framing: 'wide', angle: 'level', pose: 'stand', move: 'still', why: 'A small room full of players: a still wide shot holds all of it, and the closer angles come out of the same take.' },
    place: 'A small old bar at night with a pressed tin ceiling: dark green wood shelves full of bottles straight behind, three metal pendant lamps, a red patterned rug on the floor, one tall soft light tube standing at the right edge, warm and dim.',
    room: 'in a small old bar at night, warm lamps and bottles out of focus behind',
    real: 'A room with a dark wall or shelves behind you and one warm lamp to the side. Your band around you if they came.',
    setup: [
      'A real mic in your hand if you have one. What you hold is what they see.',
      'One warm lamp in front of you and off to the side, the rest of the room dark.',
      'Two big steps between you and the wall, for the band. Phone on a tripod at chest height, and it never moves.',
    ],
  },
  {
    id: 'loft',
    mode: 'band',
    title: 'Studio loft',
    pitch: 'Big windows, bare floor, everybody in a half circle. Clean and grown.',
    shot: { framing: 'wide', angle: 'level', pose: 'stand', move: 'still', why: 'The half circle is the picture: wide and still, with you at the open end of it.' },
    place: 'A big loft studio with tall factory windows and soft white daylight, a bare concrete floor with one large faded rug, amps and cables, the players set up in a half circle.',
    room: 'in a big loft with tall windows, soft white daylight',
    real: 'Any big room with window light from the side and an empty floor. Your band around you if they came.',
    setup: ['A real mic in your hand if you have one.', 'Window light from the side, never behind you.', 'Phone on a tripod at chest height, back far enough to see your shoes. It never moves.'],
  },
  // ---------- Snippets ----------
  {
    id: 'white',
    mode: 'snippet',
    title: 'White room',
    seconds: 15,
    pitch: 'Nothing behind you but white, money coming down. Shot in your own room, in four quick shots.',
    shot: { framing: 'wide', angle: 'high', pose: 'stand', move: 'still', why: "The phone never moves. You do, right up into the lens, and that's the whole look." },
    phone: { height: PHONE.height, away: PHONE.away },
    place: 'A seamless white studio: a white wall that curves into a white floor with no corner, bright even light from everywhere, money scattered over the floor and more of it coming down.',
    real: "Any room. The room comes out and the white goes in, so all that matters is a wall behind you that isn't the color of your clothes.",
    setup: [
      'Phone at eye height, tipped down until your shoes are in. Then nobody touches it, and no face tracking.',
      'Two big steps back. That’s your mark.',
      'Wear color. Not white, and not the color of the wall behind you.',
      'Play money if you’ve got it. If not, it’s coming down anyway.',
      'Somebody with you? They stand a step behind you.',
    ],
    behind: 'white',
    bits: [
      { id: 'walk', title: 'Walk up', say: 'Start back on your mark, shoes in the picture. Rap it and walk right up until your face fills the screen.', doing: 'walkUp', from: [0, 0], to: [0, 1.12] },
      { id: 'count', title: 'Count it', say: 'Stay on your mark. Count your money, eyes up at the phone, and throw it all on the last line.', doing: 'count', from: [0, 0], to: [0, 0] },
      { id: 'lean', title: 'Lean back', say: "Turn sideways, lean way back and rock with it. Don't even look at the phone.", doing: 'leanBack', from: [0.1, 0], to: [0.1, 0] },
      { id: 'head', title: 'Head down', say: 'Get right up on the phone, head down, arms going. All they see is the top of your head.', doing: 'headDown', from: [0, 1], to: [0, 1] },
    ],
    // It lets the walk up run, then the money, and then it doesn't sit still anymore.
    cut: [
      [['walk', 28], ['count', 23], ['lean', 7], ['head', 4], ['lean', 7], ['count', 5], ['head', 6], ['count', 11], ['walk', 9]],
      [['count', 20], ['lean', 8], ['head', 6], ['count', 9], ['walk', 20], ['lean', 7], ['head', 5], ['lean', 7], ['count', 9], ['walk', 9]],
    ],
  },
  {
    id: 'walkup',
    mode: 'snippet',
    title: 'The walk-up',
    seconds: 15,
    pitch: 'Start far, walk into a close-up right as the hook drops.',
    shot: { framing: 'wide', angle: 'level', pose: 'stand', move: 'still', why: 'You start small and walk into the lens on the drop. Hit your mark on the beat.' },
    place: 'A long hallway or an empty street with depth behind the artist, strong light from one side, the vanishing point right behind them.',
    real: 'A long hallway, a driveway or a sidewalk: somewhere with 6 or more steps of room in front of the phone.',
    setup: ['Start 6 big steps from the phone, on the wide.', 'Walk in slow on the build, then land right at the lens on the drop: your face fills the frame.', 'Phone on a tripod at chest height. It never moves; you do.'],
  },
  {
    id: 'dash',
    mode: 'snippet',
    title: 'Dashboard freestyle',
    seconds: 30,
    pitch: 'Phone on the dash, you in the driver’s seat, the city sliding by.',
    shot: { framing: 'medium', angle: 'level', pose: 'sit', move: 'still', why: 'In the car the dash holds the phone: straight on, and you own the seat.' },
    place: 'Inside a car at night: dashboard glow on the artist’s face, city lights and streetlamps sliding past the windows.',
    real: 'Your car, parked somewhere safe, phone on the dash or a mount. Never while driving.',
    setup: ['Park first. Phone on the dash or a mount, straight on at eye level.', 'Seat back a notch so your shoulders fit the frame.', 'Night works best: the dash lights your face.'],
  },
  {
    id: 'floor',
    mode: 'snippet',
    title: 'Phone on the floor',
    seconds: 15,
    pitch: 'The phone looks up at you from the ground. You stand over it and own the frame.',
    shot: { framing: 'wide', angle: 'low', pose: 'stand', move: 'still', why: 'From the floor you look ten feet tall. Lean in to the lens on the hard bars.' },
    place: 'Looking straight up past the artist at a dramatic sky or a ceiling of lights, the artist towering over the lens.',
    real: 'Anywhere with a good sky or ceiling over you: the phone lies on the ground looking up.',
    setup: ['Phone flat on the ground, screen up, front camera looking at the sky.', 'Stand with one foot on each side of it. Lean over it on the hard lines.', 'A clean sky or a ceiling light behind your head reads best.'],
  },
  {
    id: 'spin',
    mode: 'snippet',
    title: 'The spin',
    seconds: 15,
    pitch: 'Someone circles you with the phone while you rap the hook.',
    shot: { framing: 'medium', angle: 'level', pose: 'stand', move: 'arc', why: 'The world turns behind you while you stay locked in.' },
    place: 'A busy, colorful place all around the artist so the background keeps changing as the camera circles: a lit-up street, a crowd, neon.',
    real: 'An open spot with something worth seeing on every side.',
    setup: ['Stand on one mark. Whoever films circles you at arm’s length, phone at chest height.', 'One slow loop for the whole hook. Keep your eyes on the lens the whole way round.'],
  },
];

export function presetsFor(mode: VideoMode): FormatPreset[] {
  return PRESETS.filter((x) => x.mode === mode);
}

export function presetOf(p: Pick<Project, 'format'>): FormatPreset | undefined {
  const id = p.format?.preset;
  return id && id !== 'custom' ? PRESETS.find((x) => x.id === id && x.mode === p.format?.mode) : undefined;
}

export function modeOf(p: Pick<Project, 'format'>): VideoMode {
  return p.format?.mode ?? 'music';
}

/** A live performance, a live band or a snippet is filmed in one take: one scene over the whole part. Unless it follows a video they showed: then it's as many as that one took. */
export function isOneTake(p: Pick<Project, 'format' | 'follow'>): boolean {
  return !p.follow && modeOf(p) !== 'music';
}

/** A tidy pick: a known mode, a known preset (or custom with words), an address only where it's used. */
export function cleanFormat(pick: FormatPick): FormatPick {
  const mode: VideoMode = pick.mode === 'live' || pick.mode === 'band' || pick.mode === 'snippet' ? pick.mode : 'music';
  if (mode === 'music') return { mode };
  const known = PRESETS.find((x) => x.id === pick.preset && x.mode === mode);
  const custom = pick.custom?.trim().slice(0, 600);
  const preset = known ? known.id : pick.preset === 'custom' || custom ? 'custom' : undefined;
  const address = pick.address?.trim().slice(0, 200);
  const band = mode === 'band' ? cleanBand(pick.band) : undefined;
  return {
    mode,
    ...(preset ? { preset } : {}),
    ...(preset === 'custom' && custom ? { custom } : {}),
    ...(address && (known?.address || preset === 'custom') ? { address } : {}),
    ...(band ? { band } : {}),
    ...(mode === 'band' && pick.closeUps !== undefined ? { closeUps: !!pick.closeUps } : {}),
  };
}

/** Where the take happens, in words for the switch (or for the artist, shooting it for real). */
export function placeFor(p: Pick<Project, 'format' | 'backgrounds' | 'songRead'>): string | undefined {
  const preset = presetOf(p);
  const address = p.format?.address?.trim();
  if (!preset) {
    const custom = p.format?.preset === 'custom' ? p.format.custom?.trim() : undefined;
    if (!custom) return undefined;
    const there = address ? `${custom} At ${address}.` : custom;
    return modeOf(p) === 'band' && p.backgrounds !== 'real' ? `${there} ${bandWords(bandOf(p))}` : there;
  }
  if (p.backgrounds === 'real') return `${preset.real}${address ? ` At ${address}.` : ''}`;
  if (preset.address && address) return `${address}: the artist's own street, exactly as it looks there. ${preset.place}`;
  return preset.mode === 'band' ? `${preset.place} ${bandWords(bandOf(p))}` : preset.place;
}

/** The shot a preset fixes, as the director's call. */
export function shotCallFor(p: Pick<Project, 'format'>): ShotCall | undefined {
  const preset = presetOf(p);
  if (!preset) return undefined;
  const { framing, angle, pose, move, why } = preset.shot;
  return { framing, angle, pose, move, why, by: 'director' };
}

/** What the director tells the artist about the format, for its own planning. */
export function formatSummary(p: Pick<Project, 'format' | 'backgrounds' | 'songRead'>): Record<string, unknown> | undefined {
  if (!p.format) return undefined;
  const preset = presetOf(p);
  return {
    mode: p.format.mode,
    setup: preset?.title ?? (p.format.preset === 'custom' ? 'their own idea' : undefined),
    place: placeFor(p),
    shot: preset ? `${preset.shot.framing}, ${preset.shot.angle} angle, ${preset.shot.pose}, camera ${preset.shot.move}` : undefined,
    custom: p.format.custom,
    address: p.format.address,
    band: p.format.mode === 'band' ? bandNames(bandOf(p)) : undefined,
    // It cuts to the players' hands: those are planned already.
    closeUps: p.format.mode === 'band' ? closeUpsOn(p) : undefined,
  };
}

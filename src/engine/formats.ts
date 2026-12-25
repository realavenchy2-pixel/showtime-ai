import type { CameraMove, FormatPick, Framing, Pose, Project, ShotAngle, ShotCall, VideoMode } from './types';

// The three modes and their setups. A pro music video is scenes, worlds and b-roll. A live
// performance is one take of the whole part, at a setup people know from the freestyle sets. A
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
  /** The place, written for the switch. Its words also give the props (a mic on a stand, a table). */
  place: string;
  /** What to look for when shooting it for real. */
  real: string;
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
  // ---------- Snippets ----------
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

/** A live performance or a snippet is filmed in one take: one scene over the whole part. */
export function isOneTake(p: Pick<Project, 'format'>): boolean {
  const mode = modeOf(p);
  return mode === 'live' || mode === 'snippet';
}

/** A tidy pick: a known mode, a known preset (or custom with words), an address only where it's used. */
export function cleanFormat(pick: FormatPick): FormatPick {
  const mode: VideoMode = pick.mode === 'live' || pick.mode === 'snippet' ? pick.mode : 'music';
  if (mode === 'music') return { mode };
  const known = PRESETS.find((x) => x.id === pick.preset && x.mode === mode);
  const custom = pick.custom?.trim().slice(0, 600);
  const preset = known ? known.id : pick.preset === 'custom' || custom ? 'custom' : undefined;
  const address = pick.address?.trim().slice(0, 200);
  return {
    mode,
    ...(preset ? { preset } : {}),
    ...(preset === 'custom' && custom ? { custom } : {}),
    ...(address && (known?.address || preset === 'custom') ? { address } : {}),
  };
}

/** Where the take happens, in words for the switch (or for the artist, shooting it for real). */
export function placeFor(p: Pick<Project, 'format' | 'backgrounds'>): string | undefined {
  const preset = presetOf(p);
  const address = p.format?.address?.trim();
  if (!preset) {
    const custom = p.format?.preset === 'custom' ? p.format.custom?.trim() : undefined;
    if (!custom) return undefined;
    return address ? `${custom} At ${address}.` : custom;
  }
  if (p.backgrounds === 'real') return `${preset.real}${address ? ` At ${address}.` : ''}`;
  if (preset.address && address) return `${address}: the artist's own street, exactly as it looks there. ${preset.place}`;
  return preset.place;
}

/** The shot a preset fixes, as the director's call. */
export function shotCallFor(p: Pick<Project, 'format'>): ShotCall | undefined {
  const preset = presetOf(p);
  if (!preset) return undefined;
  const { framing, angle, pose, move, why } = preset.shot;
  return { framing, angle, pose, move, why, by: 'director' };
}

/** What the director tells the artist about the format, for its own planning. */
export function formatSummary(p: Pick<Project, 'format' | 'backgrounds'>): Record<string, unknown> | undefined {
  if (!p.format) return undefined;
  const preset = presetOf(p);
  return {
    mode: p.format.mode,
    setup: preset?.title ?? (p.format.preset === 'custom' ? 'their own idea' : undefined),
    place: placeFor(p),
    shot: preset ? `${preset.shot.framing}, ${preset.shot.angle} angle, ${preset.shot.pose}, camera ${preset.shot.move}` : undefined,
    custom: p.format.custom,
    address: p.format.address,
  };
}

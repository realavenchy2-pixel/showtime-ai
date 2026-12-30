import type { StageId } from '@/engine/types';

/** A step for when there's a director to call, and what it is when there isn't. Without that, it's left out. */
type OnCall = { onCall: string; without?: string };

/** What's there to do at a step. `call`: the director can be called right now. */
export const stepsFor = (id: StageId, call: boolean): string[] => GUIDE[id].steps.flatMap((s) => (typeof s === 'string' ? [s] : call ? [s.onCall] : s.without ? [s.without] : []));

/** Every step in the director's own words, and what the artist does there. */
export const GUIDE: Record<StageId, { line: string; steps: (string | OnCall)[] }> = {
  song: {
    line: "Give me the song first. Everything comes off the record.",
    steps: [
      "Upload your song. If it's in a text or an email, share it and save it to your files first.",
      "I listen for the tempo, the hook and what it's about before I say a word.",
      'Pick the shape you post in: upright, square or wide. It comes out in the others too.',
    ],
  },
  looks: {
    line: "Tell me what you see. If you don't see anything yet, that's my job.",
    steps: [
      { onCall: 'Get me on a call and talk it through like you would with a friend, or answer a few quick questions.', without: 'Say what you see, or answer a few quick questions.' },
      'Pick what it is: a music video, a live performance, a live band or a snippet, all of the song or a part.',
      'I lay the whole shoot out as a storyboard. Change anything, then we shoot.',
    ],
  },
  shoot: {
    line: 'One scene at a time. We get that one right, then we move.',
    steps: [
      'Every scene comes with its shot: close or wide, where the phone goes and where you stand.',
      { onCall: 'On a call I walk you through it: show me the spot, set the phone, then say "roll it". Say "next" and we move.' },
      'Slide the song to start anywhere, then record with it playing.',
      "I watch every take back and tell you if it's a keeper. You have the last word.",
      'Already shot it? Upload your clips and I line them up with the song.',
    ],
  },
  cut: {
    line: "I cut on the beat. You'll feel it before you see it.",
    steps: ['I sort your takes and cut them to the song.', 'Shuffle for a different cut, or swap the take on any shot.', 'Nothing is rendered yet, so changing your mind is free.'],
  },
  switch: {
    line: "This is the one people will ask you about.",
    steps: ['Every scene moves into its new place. You stay exactly as you performed.', 'Drag to compare, redo what looks off, approve the rest.'],
  },
  broll: {
    line: 'A few cutaways and the song gets room to breathe.',
    steps: ['I match cutaways to your lyrics.', 'Tell me your own ideas, or upload clips you already have.', 'Keep the ones that hit, or skip them.'],
  },
  edit: {
    line: 'This is where it turns into a video.',
    steps: ['Watch it all together: cuts, cutaways and effects on the beat.', 'Tell me what to change, or pick the effects yourself.', 'Lock it when it feels right.'],
  },
  export: {
    line: "Last stop. Then it's out in the world.",
    steps: ['Pick every shape you post in.', '1080p, or 720p for a long one on a phone. 1440p and 4K are $5 more for each half minute.', 'Download it, post it, and come back any time to touch it up for free.'],
  },
};

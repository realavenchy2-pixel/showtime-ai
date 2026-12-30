import { LegalPage, type LegalSection } from '@/components/LegalPage';

const SECTIONS: LegalSection[] = [
  {
    title: 'Who can use it',
    body: ['You need to be 18 or older. Keep your account to yourself: what happens on it is on you.'],
  },
  {
    title: 'Your music and your videos are yours',
    body: [
      'You keep everything you bring and everything you make here. You give us permission to process it, and to pass it to the services that work for us, only to make your video.',
      'Only use songs, clips, photos and places you have the right to use, and only film people who said yes.',
    ],
  },
  {
    title: 'What it is not for',
    body: [
      'Do not make anything illegal, hateful or meant to hurt someone, anything sexual, anything with children in danger, or a video that makes a real person look like they did or said something they did not.',
      'We can stop a video or close an account that does.',
    ],
  },
  {
    title: 'The AI part',
    body: [
      'Your director is an AI, and so are the parts of a video it makes. It can be wrong, and it can surprise you. Watch your video before you post it, and tell people it uses AI where the place you post asks for that.',
    ],
  },
  {
    title: 'What you pay',
    body: [
      'You pay for what you make, as you make it. There is no subscription and nothing renews. Every video shows its price in dollars before anything is charged, and you pay for a video once. Your first video shot where you are is free, and until paying opens so is every hook. Touch-ups are free unless they make the video something that costs more, like a hook that grows into the whole song, and then you only pay the difference. Bigger sizes and max detail show their price where you pick them.',
      'What you add to your balance stays there until you use it. It is only for making videos on Showtime: it cannot be turned back into cash or moved to somebody else, except where the law says so.',
      'Time on camera with your director comes with your account, and you get more of it with everything you pay for.',
      'If something you paid for does not finish on our side, what it cost goes back to your balance. For anything else about a payment, write to us.',
    ],
  },
  {
    title: 'It is a beta',
    body: [
      'Showtime is new. Things can break, change or go offline, and your work is saved on your own device, so keep copies of what matters to you.',
      'We offer it as it is, without promises that it will always work or fit every use. As far as the law allows, we are not responsible for losses that come from using it, and the most we can owe you is what you paid us in the last three months.',
    ],
  },
  {
    title: 'Changes',
    body: ['We can update these terms. If a change matters, we will say so in the app before it starts, and using Showtime after that means you agree.'],
  },
];

export default function TermsScreen() {
  return <LegalPage title="Terms" updated="December 26, 2026" intro="These are the rules for using Showtime AI at showtimeai.app. By signing in or making a video, you agree to them." sections={SECTIONS} />;
}

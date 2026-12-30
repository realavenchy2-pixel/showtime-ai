import { LegalPage, type LegalSection } from '@/components/LegalPage';

// What the app and the studio server really do with an artist's data. Change the code, change this
// page: a new tracker, a new place things are kept, or a new kind of service all belong here.

const SECTIONS: LegalSection[] = [
  {
    title: 'What we keep',
    body: [
      'Your account: the email address you sign in with, your first name and an ID from Google when you sign in that way, and your balance.',
      'What your director remembers about you, so you never start over: what you go by, the names of your last videos, when you made them and the one thing to do better, and short notes about how you like to work that come out of your calls. It is kept on this device, and with your account when you are signed in. You can see every line of it under Account, throw any of it out, or have your director forget all of it. It is only used by your director, to work with you.',
      'What your videos used: which steps ran, how many seconds, and what they cost, so you are charged once and only for what you used.',
      'Payments go through Stripe. We never see or keep your card number, only that a payment went through and which Stripe customer you are.',
    ],
  },
  {
    title: 'What stays on your device',
    body: [
      'Your songs, takes, chat with your director and finished videos are saved in your browser on this device, not on our servers. Clear your browser data and they are gone, so save the videos you want to keep.',
      'So a close-up lands on you, your device finds where a face is in your take. It only looks for a face, not whose it is, and nothing is sent anywhere for it. Where you were in the frame is saved here with your video, and goes when you delete it.',
      'For the stage light, your device tells you from the room behind you in every frame of a take. That happens on your device too, and it is gone when you close the page.',
    ],
  },
  {
    title: 'What gets sent to make your video',
    body: [
      'Some steps need more than your phone. When you use one, we send only what it needs to the AI and hosting services that do the work for us: your song so it can be listened to, still frames from your camera or takes so your director can see them, what you type or say, a photo of you when you ask to be drawn, the drawings so they can move, a video you show your director so they can watch it, and a render when you ask for a bigger size or a change to it.',
      'The words on your screen come from listening to the part of the song you are shooting, with a few seconds on each side of it and the name of the song. That happens as you shoot, even before you sign in, and that piece of sound is not kept. Once you are signed in, the whole song is listened to the same way, so your director knows it.',
      'We do not keep copies of those files on our own servers, and we do not use your songs, face or videos to train AI. The services that process them each have their own rules for how long they keep something.',
      // True for as long as GEMINI_API_KEY is on Google's free plan. On a paid one they don't, and this line goes.
      'One of them needs saying out loud. While we are in beta, the service that listens to your song, watches a video you show your director and makes some of the pictures may keep what we send it, have people check some of it, and use it to make its own products better.',
    ],
  },
  {
    title: 'Calls with your director',
    body: [
      'Your director is an AI. On a call, your voice is turned into words and still frames from your camera are looked at so it can answer you. We do not record calls. If you point your camera at a video for them to watch, up to half a minute of what it sees and hears is sent so they can watch it, and it is deleted from storage within the hour, like a clip you show them. You can turn your camera or mic off any time, type instead of talking, or turn talking off for good in Account. If you make your own director, their name, what they call you and anything else you wrote about them are kept in your browser and sent along when you talk, so they know who to be.',
      "While you are on a call, your browser keeps the last minute of it in this device's memory, so you can save a moment right after it happens. It is gone once you close the call, unless you save a clip. When you roll a take from a call, the few seconds before it are saved on this device with your video, so you can make a behind the scenes clip. We never get any of it. It only goes somewhere if you share it.",
    ],
  },
  {
    title: 'What we never do',
    body: ['We do not sell your data, and there are no advertising trackers in the app.', 'From Google we only use your email address and account ID, to sign you in, and your first name, so your director knows what to call you.'],
  },
  {
    title: 'Your say over it',
    body: [
      'Ask us and we will tell you what we have about you, fix it, or delete your account and everything tied to it. Records of payments can be kept as long as the law asks for.',
      'Showtime is for adults. If you are under 18, please do not use it.',
      'If this policy changes in a way that matters, we will say so in the app before it does.',
    ],
  },
];

export default function PrivacyScreen() {
  return <LegalPage title="Privacy" updated="December 30, 2026" intro="The short version: your music and videos live on your device, we send out only what a step needs to make your video, and we do not sell anything about you." sections={SECTIONS} />;
}

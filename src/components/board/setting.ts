/** The places a storyboard frame knows how to rough in. */
export type Setting =
  | 'room'
  | 'window'
  | 'bedroom'
  | 'kitchen'
  | 'hallway'
  | 'stairs'
  | 'street'
  | 'car'
  | 'studio'
  | 'stage'
  | 'crowd'
  | 'roof'
  | 'outside'
  | 'garage'
  | 'basement'
  | 'water';

// The most telling word wins, so "by the window in your bedroom" is the window and "your car on the
// block" is the car.
const WORDS: [RegExp, Setting][] = [
  [/\b(car|whip|truck|driver'?s seat|dash(board)?|backseat|lambo|parking lot)\b/, 'car'],
  [/\b(window|curtains?|blinds)\b/, 'window'],
  [/\b(stairs?|staircase|stairwell|stoop|steps)\b/, 'stairs'],
  [/\b(hall(way)?|corridor|tunnel)\b/, 'hallway'],
  [/\b(kitchen|stove|fridge|counter|diner|table)\b/, 'kitchen'],
  [/\b(roof(top)?|skyline|penthouse|balcony)\b/, 'roof'],
  [/\b(stage|arena|concert|spotlight|hanging mic|void)\b/, 'stage'],
  [/\b(crowd|party|club|crew|cypher)\b/, 'crowd'],
  [/\b(studio|booth|microphone|recording)\b/, 'studio'],
  [/\b(basement|laundry|boiler)\b/, 'basement'],
  [/\b(garage|warehouse|shutter)\b/, 'garage'],
  [/\b(beach|ocean|lake|pool|water|river|shore)\b/, 'water'],
  [/\b(street|block|corner|alley|city|sidewalk|store|hood|neighborhood|house)\b/, 'street'],
  [/\b(yard|backyard|porch|fence|park|field|garden|driveway|outside|trees?|woods|court)\b/, 'outside'],
  [/\b(bed(room)?|couch|sofa)\b/, 'bedroom'],
];

/** What to sketch for a place described in words. A plain room when nothing gives it away. */
export function settingOf(place: string): Setting {
  const text = place.toLowerCase();
  // The first place named is where it happens; the rest is set dressing.
  let best: { at: number; setting: Setting } | undefined;
  for (const [re, setting] of WORDS) {
    const at = text.search(re);
    if (at >= 0 && (!best || at < best.at - 24)) best = { at, setting };
  }
  return best?.setting ?? 'room';
}

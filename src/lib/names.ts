/** First words that are only half of what someone goes by: "Big Tone" isn't "Big". */
const HALF =
  /^(?:your|the|miss|ms|mrs|mr|sir|lady|king|queen|prince|princess|saint|st|big|lil|little|young|old|og|dj|mc|coach|doc|dr|uncle|unc|auntie|aunt|tia|tio|cousin|cuz|brother|sister|papa|mama|grandma|granny|grandpa|pastor|captain)\.?$/i;

/** What to call a director in a sentence: their first name, or all of it when the first word isn't a name on its own. */
export function firstName(name: string): string {
  const whole = name.trim();
  const [first, ...rest] = whole.split(/\s+/);
  return rest.length && (first.length < 3 || HALF.test(first)) ? whole : first;
}

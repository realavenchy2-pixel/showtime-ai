// Real Showtime results, shown before anyone pays. Every "after" is SwitchX output from the
// artist's own raw take, frame for frame. Nothing here is a mock-up or a reference photo.

export interface SwitchExample {
  id: string;
  title: string;
  /** What the raw take was, and where it went. */
  line: string;
  /** Raw frame and the switched frame at the same moment. */
  before: number;
  after: number;
  /** The reference image the location was built from. */
  ref: number;
  /** The raw take wiping into the switched one, 9:16. */
  wipe: number;
  /** The finished look on its own, 9:16. */
  snippet: number;
}

export const SWITCH_EXAMPLES: SwitchExample[] = [
  {
    id: 'rooftop',
    title: 'Rooftop helipad',
    line: 'A bedroom with two flags on the wall, switched to a helipad over the city at night.',
    before: require('../../assets/examples/rooftop_before.jpg'),
    after: require('../../assets/examples/rooftop_after.jpg'),
    ref: require('../../assets/examples/rooftop_ref.jpg'),
    wipe: require('../../assets/examples/wipe_rooftop_916.mp4'),
    snippet: require('../../assets/examples/snip_rooftop.mp4'),
  },
  {
    id: 'garage',
    title: 'Steel garage',
    line: 'The same bedroom, switched to a corrugated steel garage in black and white.',
    before: require('../../assets/examples/garage_before.jpg'),
    after: require('../../assets/examples/garage_after.jpg'),
    ref: require('../../assets/examples/garage_ref.jpg'),
    wipe: require('../../assets/examples/wipe_garage_916.mp4'),
    snippet: require('../../assets/examples/snip_garage.mp4'),
  },
];

/** Short loops from finished Showtime videos. */
export const FINISHED_SNIPPETS: { id: string; title: string; source: number }[] = [
  { id: 'rooftop', title: 'Rooftop', source: require('../../assets/examples/snip_rooftop.mp4') },
  { id: 'garage', title: 'Garage', source: require('../../assets/examples/snip_garage.mp4') },
  { id: 'carlot', title: 'Car lot', source: require('../../assets/examples/snip_carlot.mp4') },
];

/**
 * The take on the first screen, finished three more ways: the app's own looks, drawn by the picture engine an export
 * uses, with each style's own light behind him. Nothing's been touched anywhere else.
 */
export const SAME_TAKE: { id: string; title: string; source: number }[] = [
  { id: 'bw', title: 'Black and white', source: require('../../assets/examples/take_bw.mp4') },
  { id: 'night', title: 'Night film', source: require('../../assets/examples/take_night.mp4') },
  { id: 'film', title: 'Warm film', source: require('../../assets/examples/take_film.mp4') },
];

/**
 * The first screen: one shot of his, two seconds the way the phone saw it, a flash, and two bars of it finished: all
 * of him with the song's name on the wall, then in close, a line of his song on each. It's drawn by the same picture
 * engine an export uses, light and all. It says "Same take, finished" over it, so it has to be: one take, never a cut
 * to another. `still` is half and half, for before it plays. When there's a better one,
 * scripts/make-first-flash.py makes all of it from a "Raw to finished" export, and `rawSec` is how long it's raw.
 */
export const FIRST_FLASH: { clip: number; still: number; rawSec: number; keep: string } = {
  clip: require('../../assets/hero/flash.mp4'),
  still: require('../../assets/hero/flash.jpg'),
  rawSec: 2,
  /** The part that stays when the screen isn't the clip's shape, across and then down: his face, on the left and up top. */
  keep: '10% 20%',
};

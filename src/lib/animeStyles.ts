import type { AnimeStyleId } from '@/engine/types';

/** One original picture drawn in each style, by the same words the studio draws with. */
export const ANIME_PICTURE: Record<AnimeStyleId, number> = {
  gloss: require('../../assets/anime/gloss.jpg'),
  cel: require('../../assets/anime/cel.jpg'),
  ink: require('../../assets/anime/ink.jpg'),
  game: require('../../assets/anime/game.jpg'),
  neon: require('../../assets/anime/neon.jpg'),
};

import type { AnimeStyleId } from '@/engine/types';

/** One original picture drawn in each style, by the same words the studio draws with. The game has its screen on, the way they come out. */
export const ANIME_PICTURE: Record<AnimeStyleId, number> = {
  gloss: require('../../assets/anime/gloss.jpg'),
  cel: require('../../assets/anime/cel.jpg'),
  ink: require('../../assets/anime/ink.jpg'),
  game: require('../../assets/anime/game.jpg'),
  neon: require('../../assets/anime/neon.jpg'),
};

/** The game without its screen: next to a price, the money in the corner of it reads like one. */
export const GAME_SCENE: number = require('../../assets/anime/game-scene.jpg');

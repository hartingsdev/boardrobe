// What determines the poster of a game. Drawing it is in src/lib/games/poster.ts.
import type { Game } from '#lib/shared/types.js';

/** What determines a drawn poster. */
export type PosterSource = Pick<Game, 'id' | 'title' | 'motif' | 'categories' | 'tags' | 'color'>;

/** What determines the picture of a game: its own or the poster. */
export type PosterGame = PosterSource & Pick<Game, 'imageId'>;

/** Only these fields, so that lists do not send the whole game to the browser. */
export const posterOf = ({ id, title, motif, categories, tags, color, imageId }: PosterGame): PosterGame => ({
	id,
	title,
	motif,
	categories,
	tags,
	color,
	imageId
});

/**
 * The names of the poster colours 1 to 8, in the order of `PALETTES` (src/lib/games/poster.ts), for the descriptions of the
 * MCP tools, which are always in English. The interface takes its own from the texts.
 */
export const COLOR_NAMES = ['Yellow', 'Light blue', 'Orange', 'Night blue', 'Light green', 'Pink', 'Teal', 'Lilac'];

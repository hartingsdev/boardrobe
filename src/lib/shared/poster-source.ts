// What determines the poster of a game. Drawing it is in src/lib/games/poster.ts.
import { textKey, type Game, type MotifName } from '#lib/shared/types.js';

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

/** For each motif its colour when none is chosen. */
const MOTIF_COLORS: Record<MotifName, number> = {
	mountains: 2,
	bird: 1,
	planet: 4,
	mars: 4,
	tiles: 2,
	factory: 3,
	castle: 5,
	island: 7,
	agents: 6,
	pyramid: 3,
	crown: 7,
	tree: 6,
	dice: 1,
	pencil: 8,
	meeples: 8,
	globe: 4,
	cauldron: 3,
	field: 5,
	moon: 4,
	gem: 8,
	train: 2
};

/** Beginning of a tag or category and the scene for it, when no motif is set. People write them in English or German. */
const KINDS: [start: string, scene: MotifName][] = [
	['tile', 'tiles'],
	['card', 'crown'],
	['trick', 'moon'],
	['coop', 'globe'],
	['co-op', 'globe'],
	['building', 'island'],
	['word', 'pencil'],
	['econom', 'factory'],
	['dice', 'dice'],
	['strateg', 'field'], // also “Strategie”
	['luck', 'cauldron'],
	['push your luck', 'cauldron'],
	['push-your-luck', 'cauldron'],
	['game of chance', 'cauldron'],
	['legespiel', 'tiles'],
	['plättchen', 'tiles'],
	['karten', 'crown'],
	['stich', 'moon'],
	['koop', 'globe'],
	['aufbau', 'island'],
	['wort', 'pencil'],
	['wirtschaft', 'factory'],
	['würfel', 'dice'],
	['glück', 'cauldron']
];

/** The scene of a game: its motif, otherwise that of the first known tag or category, otherwise meeples. */
export function sceneOf(game: Pick<Game, 'motif' | 'categories' | 'tags'>): MotifName {
	if (game.motif) return game.motif;
	// Tags first: “Drafting” or “Card game” says more about the picture than “Strategy”.
	for (const label of [...game.tags, ...game.categories]) {
		const key = textKey(label);
		const kind = KINDS.find(([start]) => key.startsWith(start));
		if (kind) return kind[1];
	}
	return 'meeples';
}

/**
 * The number of the colours of a game (`COLOR_NAMES`): the chosen ones, otherwise those of its motif, otherwise fixed
 * ones by its id.
 */
export function colorOf(game: Pick<Game, 'id' | 'motif' | 'color'>): number {
	if (game.color !== null) return game.color;
	return game.motif ? MOTIF_COLORS[game.motif] : (game.id % COLOR_NAMES.length) + 1;
}

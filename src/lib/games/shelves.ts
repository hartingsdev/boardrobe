// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { rating, type Rating } from '#lib/games/rating.js';
import { search } from '#lib/shared/search.js';
import type { Game } from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';

/** By playing time; `similar` stands alone, with titles that only resemble the text. */
export type ShelfKey = 'short' | 'medium' | 'long' | 'unknown' | 'similar';

/** What a game needs to be on a shelf. Visitors get no locations, so there a game has none. */
export type ShelfGame = Pick<
	Game,
	'id' | 'title' | 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes' | 'bestPlayers' | 'poorPlayers'
> &
	Partial<Pick<Game, 'locationIds'>>;

export interface Shelf<G extends ShelfGame = Game> {
	key: ShelfKey;
	games: G[];
}

export interface ShelfFilter {
	/** Part of the title, or something similar if no title contains it; empty: all. */
	text: string;
	/** “How many players?”; `null`: any. */
	players: number | null;
	/** “How much time do you have?” in minutes; `null`: any. */
	minutes: number | null;
	/** Only games at this location; `null`: all. */
	locationId: number | null;
}

/** In the order of the page: up to 30 min, up to an hour, longer, and those with missing details. */
const SHELVES = ['short', 'medium', 'long', 'unknown'] as const;

/** What counts is the longest given playing time, otherwise the shortest. */
export const duration = (game: Pick<Game, 'minMinutes' | 'maxMinutes'>): number | null =>
	game.maxMinutes ?? game.minMinutes;

/** Whether a game meets a condition; `unknown` if the detail is missing. Without a condition (`null`) all fit. */
export type Fit = 'fits' | 'out' | 'unknown';

/**
 * `out`: a known limit rules the number out. Otherwise both limits must be known (`fits`); if not,
 * nothing can be said (`unknown`).
 */
export function fitsPlayers(game: Pick<Game, 'minPlayers' | 'maxPlayers'>, players: number | null): Fit {
	if (players === null) return 'fits';
	const { minPlayers, maxPlayers } = game;
	const tooFew = maxPlayers !== null && maxPlayers < players;
	const tooMany = minPlayers !== null && minPlayers > players;
	if (tooFew || tooMany) return 'out';
	return minPlayers === null || maxPlayers === null ? 'unknown' : 'fits';
}

export function fitsMinutes(game: Pick<Game, 'minMinutes' | 'maxMinutes'>, minutes: number | null): Fit {
	if (minutes === null) return 'fits';
	const needed = duration(game);
	if (needed === null) return 'unknown';
	return needed > minutes ? 'out' : 'fits';
}

/** A game can be at several locations; one of them is enough. */
export const fitsLocation = (game: Partial<Pick<Game, 'locationIds'>>, locationId: number | null): Fit =>
	locationId === null || game.locationIds?.includes(locationId) ? 'fits' : 'out';

/** With a chosen number of players: “best with” first, “not great with” last, everything else in between. */
export const RANK: Record<Rating | 'none', number> = { best: 0, none: 1, poor: 2 };

/**
 * Filters the games and sorts them onto shelves by playing time, each alphabetically, with a
 * chosen number of players by recommendation first. Games whose playing time or, with a chosen number
 * of players, whose player count is unknown are on the shelf `unknown`. Empty shelves are left
 * out. The function does not filter archived games; whoever calls it passes only games
 * on the shelf.
 *
 * If no title contains the text, there is only the shelf `similar` with the titles that resemble it, best
 * match first. That is decided before the other filters: a game they hide is there all the same, and
 * offering similar ones instead would make it look missing.
 */
export function buildShelves<G extends ShelfGame>(games: G[], f: ShelfFilter): Shelf<G>[] {
	const { items, onlySimilar } = search(games, f.text, (game) => game.title);
	const placed: Record<(typeof SHELVES)[number], G[]> = { short: [], medium: [], long: [], unknown: [] };
	const similar: G[] = [];

	for (const game of items) {
		if (fitsLocation(game, f.locationId) === 'out' || fitsMinutes(game, f.minutes) === 'out') continue;
		const fit = fitsPlayers(game, f.players);
		if (fit === 'out') continue;
		if (onlySimilar) {
			similar.push(game);
			continue;
		}

		const minutes = duration(game);
		if (fit === 'unknown' || minutes === null) placed.unknown.push(game);
		else if (minutes <= 30) placed.short.push(game);
		else if (minutes <= 60) placed.medium.push(game);
		else placed.long.push(game);
	}

	if (onlySimilar) return similar.length ? [{ key: 'similar', games: similar }] : [];
	const players = f.players;
	const rank = (game: G) => (players === null ? 0 : RANK[rating(game, players) ?? 'none']);
	return SHELVES.filter((key) => placed[key].length > 0).map((key) => ({
		key,
		games: placed[key].sort(
			(a, b) => rank(a) - rank(b) || compareNames(a.title, b.title) || a.id - b.id
		)
	}));
}

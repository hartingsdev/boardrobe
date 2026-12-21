// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { rating, type Rating } from '#lib/games/rating.js';
import { textKey, type Game } from '#lib/shared/types.js';

export type ShelfKey = 'short' | 'medium' | 'long' | 'unknown';

export interface Shelf {
	key: ShelfKey;
	title: string;
	games: Game[];
}

export interface ShelfFilter {
	/** Part of the title; empty: all. */
	text: string;
	/** “How many players?”; `null`: any. */
	players: number | null;
	/** “How much time do you have?” in minutes; `null`: any. */
	minutes: number | null;
	/** Only games at this location; `null`: all. */
	locationId: number | null;
}

const SHELVES: { key: ShelfKey; title: string }[] = [
	{ key: 'short', title: 'Up to 30 min' },
	{ key: 'medium', title: '30 to 60 min' },
	{ key: 'long', title: 'Over 1 hour' },
	{ key: 'unknown', title: 'Missing details' }
];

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
export const fitsLocation = (game: Pick<Game, 'locationIds'>, locationId: number | null): Fit =>
	locationId === null || game.locationIds.includes(locationId) ? 'fits' : 'out';

/** With a chosen number of players: “best with” first, “not great with” last, everything else in between. */
export const RANK: Record<Rating | 'none', number> = { best: 0, none: 1, poor: 2 };

/**
 * Filters the games and sorts them onto shelves by playing time, each alphabetically (in English), with a
 * chosen number of players by recommendation first. Games whose playing time or, with a chosen number
 * of players, whose player count is unknown are under “Missing details”. Empty shelves are left
 * out. The function does not filter archived games; whoever calls it passes only games
 * on the shelf.
 */
export function buildShelves(games: Game[], f: ShelfFilter): Shelf[] {
	const text = textKey(f.text);
	const placed: Record<ShelfKey, Game[]> = { short: [], medium: [], long: [], unknown: [] };

	for (const game of games) {
		if (text && !textKey(game.title).includes(text)) continue;
		if (fitsLocation(game, f.locationId) === 'out' || fitsMinutes(game, f.minutes) === 'out') continue;
		const fit = fitsPlayers(game, f.players);
		if (fit === 'out') continue;

		const minutes = duration(game);
		if (fit === 'unknown' || minutes === null) placed.unknown.push(game);
		else if (minutes <= 30) placed.short.push(game);
		else if (minutes <= 60) placed.medium.push(game);
		else placed.long.push(game);
	}

	const collator = new Intl.Collator('en');
	const players = f.players;
	const rank = (game: Game) => (players === null ? 0 : RANK[rating(game, players) ?? 'none']);
	return SHELVES.filter(({ key }) => placed[key].length > 0).map(({ key, title }) => ({
		key,
		title,
		games: placed[key].sort(
			(a, b) => rank(a) - rank(b) || collator.compare(a.title, b.title) || a.id - b.id
		)
	}));
}

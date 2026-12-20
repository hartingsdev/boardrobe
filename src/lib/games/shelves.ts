// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { rating, type Rating } from '#lib/games/rating.js';
import { textKey, type Game } from '#lib/games/types.js';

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
const duration = (game: Game): number | null => game.maxMinutes ?? game.minMinutes;

/**
 * `out`: a known limit rules the number out. Otherwise both limits must be known (`fits`); if not,
 * nothing can be said (`unknown`).
 */
function fitsPlayers(game: Game, players: number): 'fits' | 'out' | 'unknown' {
	const { minPlayers, maxPlayers } = game;
	const tooFew = maxPlayers !== null && maxPlayers < players;
	const tooMany = minPlayers !== null && minPlayers > players;
	if (tooFew || tooMany) return 'out';
	return minPlayers === null || maxPlayers === null ? 'unknown' : 'fits';
}

/** With a chosen number of players: “best with” first, “not great with” last, everything else in between. */
const RANK: Record<Rating | 'none', number> = { best: 0, none: 1, poor: 2 };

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
		if (f.locationId !== null && !game.locationIds.includes(f.locationId)) continue;

		let unknown = false;
		if (f.players !== null) {
			const fit = fitsPlayers(game, f.players);
			if (fit === 'out') continue;
			unknown = fit === 'unknown';
		}
		const minutes = duration(game);
		if (f.minutes !== null && minutes !== null && minutes > f.minutes) continue;

		if (unknown || minutes === null) placed.unknown.push(game);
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

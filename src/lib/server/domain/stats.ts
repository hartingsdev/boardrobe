import { dateSchema, type Game } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { getGame, searchGames } from '#lib/server/domain/games.js';
import { parseInput } from '#lib/server/domain/errors.js';

export interface PlayedGame {
	game: Game;
	count: number;
	/** Platz nach Anzahl der Partien; gleiche Anzahl teilt sich einen Platz (1, 2, 2, 4). */
	rank: number;
}

export interface LongestAgo {
	game: Game;
	lastPlayed: string;
	/** Tage von der letzten Partie bis heute. */
	days: number;
	/** Platz nach dem Tag der letzten Partie; derselbe Tag teilt sich einen Platz. */
	rank: number;
}

export interface Statistics {
	/** Alle Spiele mit Partien, auch archivierte. */
	mostPlayed: PlayedGame[];
	/** Spiele im Regal mit Partien, die letzte Partie am längsten her zuerst. */
	longestAgo: LongestAgo[];
	/** Spiele im Regal ohne Partie, die vorher nicht gespielt wurden. */
	neverPlayed: Game[];
	/** Spiele im Regal ohne Partie, bei denen „vorher gespielt“ ja oder unbekannt ist. */
	noPlayYet: Game[];
}

interface Totals {
	count: number;
	lastPlayed: string;
}

/** Partien je Spiel des Kontos: Anzahl und Tag der letzten. */
function totals(db: Database, accountId: number): Map<number, Totals> {
	const rows = db
		.prepare(
			`SELECT game_id AS gameId, COUNT(*) AS count, MAX(played_on) AS lastPlayed
			 FROM plays WHERE account_id = ? GROUP BY game_id`
		)
		.all(accountId) as { gameId: number; count: number; lastPlayed: string }[];
	return new Map(rows.map(({ gameId, ...rest }) => [gameId, rest]));
}

/** Plätze für eine bereits sortierte Liste: gleicher Wert, gleicher Platz, danach wird übersprungen. */
function ranks<T>(sorted: T[], value: (item: T) => string | number): number[] {
	const result: number[] = [];
	sorted.forEach((item, index) => {
		result.push(index > 0 && value(item) === value(sorted[index - 1]) ? result[index - 1] : index + 1);
	});
	return result;
}

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/**
 * Die Listen der Statistik. Innerhalb gleicher Werte stehen die Spiele deutsch nach Titel sortiert.
 * Archivierte Spiele zählen nur bei `mostPlayed`.
 */
export function statistics(db: Database, accountId: number, today: string): Statistics {
	parseInput(dateSchema, today, 'today');
	const byGame = totals(db, accountId);
	const collator = new Intl.Collator('de');
	const shelf = searchGames(db, accountId, {});
	const archived = searchGames(db, accountId, { archived: true });

	const mostPlayed = [...shelf, ...archived]
		.filter((game) => byGame.has(game.id))
		.map((game) => ({ game, count: (byGame.get(game.id) as Totals).count }))
		.sort(
			(a, b) =>
				b.count - a.count || collator.compare(a.game.title, b.game.title) || a.game.id - b.game.id
		);
	const mostPlayedRanks = ranks(mostPlayed, (entry) => entry.count);

	const longestAgo = shelf
		.filter((game) => byGame.has(game.id))
		.map((game) => ({ game, lastPlayed: (byGame.get(game.id) as Totals).lastPlayed }))
		.sort(
			(a, b) =>
				(a.lastPlayed < b.lastPlayed ? -1 : a.lastPlayed > b.lastPlayed ? 1 : 0) ||
				collator.compare(a.game.title, b.game.title) ||
				a.game.id - b.game.id
		);
	const longestAgoRanks = ranks(longestAgo, (entry) => entry.lastPlayed);

	const unplayed = shelf.filter((game) => !byGame.has(game.id));
	return {
		mostPlayed: mostPlayed.map((entry, i) => ({ ...entry, rank: mostPlayedRanks[i] })),
		longestAgo: longestAgo.map((entry, i) => ({
			...entry,
			days: dayNumber(today) - dayNumber(entry.lastPlayed),
			rank: longestAgoRanks[i]
		})),
		neverPlayed: unplayed.filter((game) => game.playedBefore === false),
		noPlayYet: unplayed.filter((game) => game.playedBefore !== false)
	};
}

/**
 * Platz eines Spiels nach Partien, wie in `statistics().mostPlayed`: `of` zählt die Spiele mit
 * mindestens einer Partie, auch archivierte. Ohne Partie `null`; ein fremdes oder unbekanntes
 * Spiel ist `not_found`.
 */
export function gameRank(
	db: Database,
	accountId: number,
	gameId: number
): { rank: number; of: number; count: number } | null {
	getGame(db, accountId, gameId);
	const byGame = totals(db, accountId);
	const mine = byGame.get(gameId);
	if (!mine) return null;
	const better = [...byGame.values()].filter((other) => other.count > mine.count).length;
	return { rank: better + 1, of: byGame.size, count: mine.count };
}

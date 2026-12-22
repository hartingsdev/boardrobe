import { dateSchema } from '#lib/shared/schemas.js';
import type { Game } from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import type { Database } from '#lib/server/db.js';
import { getGame, searchGames } from '#lib/server/domain/games.js';
import { listPlayers, type Player } from '#lib/server/domain/players.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

export interface PlayedGame {
	game: Game;
	count: number;
	/** Rank by number of plays; the same number shares a rank (1, 2, 2, 4). */
	rank: number;
}

export interface LongestAgo {
	game: Game;
	lastPlayed: string;
	/** Days from the last play until today. */
	days: number;
	/** Rank by the day of the last play; the same day shares a rank. */
	rank: number;
}

export interface Statistics {
	/** All games with plays, including archived ones. */
	mostPlayed: PlayedGame[];
	/** Games on the shelf with plays, the one whose last play is longest ago first. */
	longestAgo: LongestAgo[];
	/** Games on the shelf without a play that were not played before either. */
	neverPlayed: Game[];
	/** Games on the shelf without a play for which “played before” is yes or unknown. */
	noPlayYet: Game[];
	/** The regular players with at least one play whose result was recorded, by name: no ranking. */
	wins: PlayerWins[];
}

export interface PlayerWins {
	player: Player;
	/** Plays won, alone, with others or, in a cooperative game, together with everybody. */
	won: number;
	/** Their plays for which a result was recorded. */
	plays: number;
}

interface Totals {
	count: number;
	lastPlayed: string;
}

/** Plays per game of the account: number and day of the last one. */
function totals(db: Database, owner: Owner): Map<number, Totals> {
	const rows = db
		.prepare(
			`SELECT game_id AS gameId, COUNT(*) AS count, MAX(played_on) AS lastPlayed
			 FROM plays WHERE account_id = ? GROUP BY game_id`
		)
		.all(accountOf(owner)) as { gameId: number; count: number; lastPlayed: string }[];
	return new Map(rows.map(({ gameId, ...rest }) => [gameId, rest]));
}

/** Day of the last play per game of the account, including archived ones; games without a play are missing. */
export const lastPlayed = (db: Database, owner: Owner): Map<number, string> =>
	new Map([...totals(db, owner)].map(([gameId, { lastPlayed }]) => [gameId, lastPlayed]));

function playerWins(db: Database, owner: Owner): PlayerWins[] {
	const rows = db
		.prepare(
			// The win of a guest with the name of the player belongs to the player, as when reading the play.
			`SELECT pp.player_id AS id, COUNT(*) AS plays, SUM(COALESCE(p.won, pp.won OR EXISTS (
			   SELECT 1 FROM play_guests same WHERE same.play_id = p.id AND same.won = 1 AND text_key(same.name) = pl.name_key))) AS won
			 FROM play_players pp JOIN plays p ON p.id = pp.play_id
			 JOIN players pl ON pl.id = pp.player_id AND pl.account_id = p.account_id
			 WHERE p.account_id = ? AND (p.won IS NOT NULL
			   OR EXISTS (SELECT 1 FROM play_players other WHERE other.play_id = p.id AND other.won = 1)
			   OR EXISTS (SELECT 1 FROM play_guests guest WHERE guest.play_id = p.id AND guest.won = 1))
			 GROUP BY pp.player_id`
		)
		.all(accountOf(owner)) as { id: number; won: number; plays: number }[];
	const byPlayer = new Map(rows.map(({ id, won, plays }) => [id, { won, plays }]));
	return listPlayers(db, owner).flatMap((player) => {
		const counted = byPlayer.get(player.id);
		return counted ? [{ player, ...counted }] : [];
	});
}

/** Ranks for a list that is already sorted: same value, same rank, then ranks are skipped. */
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
 * The lists of the statistics. Among equal values the games are sorted by title. Archived games count only
 * in `mostPlayed`.
 */
export function statistics(db: Database, owner: Owner, today: string): Statistics {
	parseInput(dateSchema, today, 'today');
	const byGame = totals(db, owner);
	const shelf = searchGames(db, owner, {});
	const archived = searchGames(db, owner, { archived: true });

	const mostPlayed = [...shelf, ...archived]
		.filter((game) => byGame.has(game.id))
		.map((game) => ({ game, count: (byGame.get(game.id) as Totals).count }))
		.sort(
			(a, b) =>
				b.count - a.count || compareNames(a.game.title, b.game.title) || a.game.id - b.game.id
		);
	const mostPlayedRanks = ranks(mostPlayed, (entry) => entry.count);

	const longestAgo = shelf
		.filter((game) => byGame.has(game.id))
		.map((game) => ({ game, lastPlayed: (byGame.get(game.id) as Totals).lastPlayed }))
		.sort(
			(a, b) =>
				(a.lastPlayed < b.lastPlayed ? -1 : a.lastPlayed > b.lastPlayed ? 1 : 0) ||
				compareNames(a.game.title, b.game.title) ||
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
		noPlayYet: unplayed.filter((game) => game.playedBefore !== false),
		wins: playerWins(db, owner)
	};
}

/**
 * Rank of a game by plays, as in `statistics().mostPlayed`: `of` counts the games with at least one play,
 * including archived ones. `null` without a play; a game that is unknown or belongs to someone else is
 * `not_found`.
 */
export function gameRank(
	db: Database,
	owner: Owner,
	gameId: number
): { rank: number; of: number; count: number } | null {
	getGame(db, owner, gameId);
	const byGame = totals(db, owner);
	const mine = byGame.get(gameId);
	if (!mine) return null;
	const better = [...byGame.values()].filter((other) => other.count > mine.count).length;
	return { rank: better + 1, of: byGame.size, count: mine.count };
}

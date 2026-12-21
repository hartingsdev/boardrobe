// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { playsText } from '#lib/games/format.js';
import { posterOf, type PosterGame } from '#lib/shared/poster-source.js';
import type { Game } from '#lib/shared/types.js';

/** A row of a statistic: rank, game, value and a bar for it. */
export interface RankRow {
	game: PosterGame;
	rank: number | null;
	value: string;
	/** Length of the bar in per cent, relative to the largest value of the list. */
	share: number;
}

/** A game without a logged play. */
export interface OpenRow {
	game: PosterGame;
	playedBefore: boolean | null;
}

/** What the rows need from `Statistics`. */
interface Source {
	mostPlayed: { game: Game; count: number; rank: number }[];
	longestAgo: { game: Game; days: number; rank: number }[];
	neverPlayed: Game[];
	noPlayYet: Game[];
	wins: { player: { id: number; name: string }; won: number; plays: number }[];
}

/** How often somebody has won: “7 of 12”. */
export interface WinRow {
	id: number;
	name: string;
	value: string;
}

const daysText = (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);

/** The statistics as rows for display; `never` and `open` have no rank and no value. */
export function statisticsRows({ mostPlayed, longestAgo, neverPlayed, noPlayYet, wins }: Source) {
	const most = Math.max(1, ...mostPlayed.map(({ count }) => count));
	const longest = Math.max(1, ...longestAgo.map(({ days }) => days));
	return {
		most: mostPlayed.map(
			({ game, count, rank }): RankRow => ({
				game: posterOf(game),
				rank,
				value: playsText(count),
				share: (count * 100) / most
			})
		),
		longest: longestAgo.map(
			({ game, days, rank }): RankRow => ({
				game: posterOf(game),
				rank,
				value: daysText(days),
				share: (days * 100) / longest
			})
		),
		never: neverPlayed.map((game): RankRow => ({ game: posterOf(game), rank: null, value: '', share: 0 })),
		open: noPlayYet.map((game): OpenRow => ({ game: posterOf(game), playedBefore: game.playedBefore })),
		wins: wins.map(({ player, won, plays }): WinRow => ({ ...player, value: `${won} of ${plays}` }))
	};
}

/**
 * The selection without numbers that are no longer in the list of open games (for example because the game has
 * a play by now, is archived, or the list belongs to a different account): they should be neither sent nor
 * counted. If nothing is missing, the same list is returned, so that nothing is drawn anew.
 */
export function keepListed(selected: number[], rows: { game: { id: number } }[]): number[] {
	const listed = new Set(rows.map(({ game }) => game.id));
	return selected.every((id) => listed.has(id)) ? selected : selected.filter((id) => listed.has(id));
}

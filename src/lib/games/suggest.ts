// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { MINUTE_OPTIONS } from '#lib/games/filter.js';
import { capital, playersText, ratingText } from '#lib/games/format.js';
import { rating } from '#lib/games/rating.js';
import { duration, fitsLocation, fitsMinutes, fitsPlayers, RANK, type ShelfFilter } from '#lib/games/shelves.js';
import type { Game } from '#lib/shared/types.js';

/** What the evening is like: the filters of the games view without the search. */
export type Evening = Omit<ShelfFilter, 'text'>;

export interface PlayHistory {
	/** Day of the last play by id of the game; games without a play are missing. */
	lastPlayed: ReadonlyMap<number, string>;
	today: string;
}

export interface Suggestion<T> {
	game: T;
	/** What was asked for but is unknown for this game. */
	missing: ('players' | 'minutes')[];
}

type Candidate = Parameters<typeof fitsPlayers>[0] &
	Parameters<typeof fitsMinutes>[0] &
	Parameters<typeof fitsLocation>[0] &
	Parameters<typeof rating>[0] &
	Pick<Game, 'id'>;

const CONDITIONS = {
	players: (game: Candidate, { players }: Evening) => fitsPlayers(game, players),
	minutes: (game: Candidate, { minutes }: Evening) => fitsMinutes(game, minutes),
	location: (game: Candidate, { locationId }: Evening) => fitsLocation(game, locationId)
};
export type Condition = keyof typeof CONDITIONS;

const DAY_MS = 86_400_000;
const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const daysBetween = (from: string, to: string) => Math.max(0, (utc(to).getTime() - utc(from).getTime()) / DAY_MS);

/** From here on, a longer break no longer raises the chance. Never played counts the same. */
const LONG_AGO = 365;

/**
 * All games that suit the evening, in the order in which to suggest them: those that fit for certain before those
 * with missing details; within both “best with” first and “not great with” last; and within these groups by
 * chance, in which a game has the better prospects the longer ago it was last played.
 *
 * `chance` gives a number from 0 to below 1 for each game; a smaller one brings it forward. As long as it stays the
 * same for a game, so does the order, whatever else changes about the evening.
 */
export function suggestions<T extends Candidate>(
	games: T[],
	evening: Evening,
	{ lastPlayed, today }: PlayHistory,
	chance: (game: T) => number
): Suggestion<T>[] {
	const { players } = evening;
	return games
		.filter((game) => Object.values(CONDITIONS).every((fits) => fits(game, evening) !== 'out'))
		.map((game) => {
			const last = lastPlayed.get(game.id);
			const weight = 1 + Math.min(last === undefined ? LONG_AGO : daysBetween(last, today), LONG_AGO);
			return {
				game,
				missing: (['players', 'minutes'] as const).filter((name) => CONDITIONS[name](game, evening) === 'unknown'),
				rank: players === null ? 0 : RANK[rating(game, players) ?? 'none'],
				// A draw without putting back: twice the weight, twice the chance to be the next one.
				turn: -Math.log(1 - chance(game)) / weight
			};
		})
		.sort(
			(a, b) =>
				Number(a.missing.length > 0) - Number(b.missing.length > 0) ||
				a.rank - b.rank ||
				a.turn - b.turn ||
				a.game.id - b.game.id
		)
		.map(({ game, missing }) => ({ game, missing }));
}

/** Single conditions first, then pairs, then all together. */
const COMBINATIONS: Condition[][] = [
	['players'],
	['minutes'],
	['location'],
	['players', 'minutes'],
	['players', 'location'],
	['minutes', 'location'],
	['players', 'minutes', 'location']
];

/** The fewest conditions that already rule out every game; empty if something fits. */
export const obstacle = (games: Candidate[], evening: Evening): Condition[] =>
	COMBINATIONS.find((names) =>
		games.every((game) => names.some((name) => CONDITIONS[name](game, evening) === 'out'))
	) ?? [];

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (count: number) => NUMBERS[count] ?? String(count);
const playersInWords = (count: number) => `${inWords(count)} ${count === 1 ? 'player' : 'players'}`;
const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** “None of your games is for seven players and done in 30 min.” */
export function obstacleText(names: Condition[], { players, minutes }: Evening, location: string): string {
	const texts: Record<Condition, string> = {
		players: `for ${playersInWords(players ?? 0)}`,
		minutes: `done in ${MINUTE_OPTIONS.find(({ value }) => value === minutes)?.label ?? `${minutes} min`}`,
		location: `at “${location}”`
	};
	return `None of your games is ${and.format(names.map((name) => texts[name]))}.`;
}

/** Whole calendar months between two days. */
function monthsBetween(from: string, to: string): number {
	const [a, b] = [utc(from), utc(to)];
	const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
	return b.getUTCDate() < a.getUTCDate() ? months - 1 : months;
}

/** “Not played for three months.” */
export function lastPlayedText(last: string | null, playedBefore: boolean | null, today: string): string {
	if (last === null) return playedBefore === false ? 'Never played.' : 'No play logged yet.';
	const days = daysBetween(last, today);
	if (days === 0) return 'Already played today.';
	if (days === 1) return 'Last played yesterday.';
	if (days < 14) return `Last played ${inWords(days)} days ago.`;
	const months = monthsBetween(last, today);
	if (months < 2) return `Not played for ${inWords(Math.floor(days / 7))} weeks.`;
	if (months < 12) return `Not played for ${inWords(months)} months.`;
	const years = Math.floor(months / 12);
	return `Not played for ${years === 1 ? 'a year' : `${inWords(years)} years`}.`;
}

/** Why this game: “Fits four players, up to 45 min. Not played for three months.” Claims nothing that is unknown. */
export function reasonText(
	game: Omit<Candidate, 'id' | 'locationIds'> & Pick<Game, 'playedBefore'>,
	{ players }: Evening,
	last: string | null,
	today: string
): string {
	const { minPlayers, maxPlayers, maxMinutes } = game;
	const known = minPlayers !== null && maxPlayers !== null;
	const minutes = duration(game);
	const facts = [
		known &&
			(players === null
				? `for ${playersText(minPlayers, maxPlayers)} ${maxPlayers === 1 ? 'player' : 'players'}`
				: ratingText(game, players) || `fits ${playersInWords(players)}`),
		minutes !== null && `${maxMinutes === null ? 'from' : 'up to'} ${minutes}\u00a0min`
	].filter((fact) => fact !== false);
	const fit = facts.length ? `${capital(facts.join(', '))}. ` : '';
	return fit + lastPlayedText(last, game.playedBefore, today);
}

const MISSING = { players: 'the number of players', minutes: 'the playing time' };

/** What to check before starting; empty if nothing is missing. */
export const missingText = (missing: Suggestion<unknown>['missing']): string =>
	missing.length === 0
		? ''
		: `${capital(and.format(missing.map((name) => MISSING[name])))} ${missing.length === 1 ? 'is' : 'are'} missing here, so have a look at the box.`;

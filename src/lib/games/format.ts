// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import { rating } from '#lib/games/rating.js';
import type { Complexity, Expansion, Feel, Game, Mode, Outcome, OutcomeReason, Play } from '#lib/games/types.js';

export const UNKNOWN = 'unknown';

export const gamesText = (count: number): string => (count === 1 ? '1 game' : `${count} games`);
export const playsText = (count: number): string => (count === 1 ? '1 play' : `${count} plays`);

function range(min: number | null, max: number | null): string | null {
	if (min === null && max === null) return null;
	if (max === null) return `${min}+`;
	if (min === null) return `up to ${max}`;
	return min === max ? String(min) : `${min}–${max}`;
}

export const playersText = (min: number | null, max: number | null): string =>
	range(min, max) ?? UNKNOWN;

export function minutesText(min: number | null, max: number | null): string {
	const text = range(min, max);
	return text === null ? UNKNOWN : `${text} min`;
}

/** Players and time in one line, for the collection: “2–4 players, 45 min”. */
export function shortFacts(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): string {
	const players = range(game.minPlayers, game.maxPlayers);
	const minutes = range(game.minMinutes, game.maxMinutes);
	if (players === null && minutes === null) return `Players and time ${UNKNOWN}`;
	const whole = (part: string) => part.replaceAll(' ', '\u00a0');
	// The line should only break between the two facts. “Players unknown” keeps an ordinary space: with larger
	// text it could be too wide for a tile and would then break in the middle of a word.
	return [
		players === null ? `Players ${UNKNOWN}` : whole(`${players} ${game.maxPlayers === 1 ? 'player' : 'players'}`),
		whole(minutes === null ? `time ${UNKNOWN}` : `${minutes} min`)
	].join(', ');
}

const GROUP = ['', 'alone', 'with two', 'with three', 'with four', 'with five', 'with six', 'with seven'];

/** “Best with five” or “Not great with five”; empty if the recommendation highlights nothing. */
export function ratingText(game: Pick<Game, 'bestPlayers' | 'poorPlayers'>, players: number): string {
	const group = GROUP[players];
	const result = rating(game, players);
	if (!group || result === null) return '';
	return `${result === 'best' ? 'Best' : 'Not great'} ${group}`;
}

const or = new Intl.ListFormat('en-GB', { type: 'disjunction' });

/** “best with 3 or 4, not great with 2”; empty if nothing is known. */
export function recommendationText({ bestPlayers, poorPlayers }: Pick<Game, 'bestPlayers' | 'poorPlayers'>): string {
	return [
		bestPlayers.length > 0 && `best with ${or.format(bestPlayers.map(String))}`,
		poorPlayers.length > 0 && `not great with ${or.format(poorPlayers.map(String))}`
	]
		.filter(Boolean)
		.join(', ');
}

/**
 * The “Players” line in the details: the player count on the box and the recommendation. “unknown” only
 * appears if both are missing; with a known recommendation but no player count it would be misleading beside it.
 */
export function peopleText(
	game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers'>
): string {
	return [range(game.minPlayers, game.maxPlayers), recommendationText(game)].filter(Boolean).join(', ') || UNKNOWN;
}

export const COMPLEXITY_LABELS: Record<Complexity, string> = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };
export const MODE_LABELS: Record<Mode, string> = {
	competitive: 'Competitive',
	cooperative: 'Cooperative',
	teams: 'Teams'
};
export const FEEL_LABELS: Record<Feel, string> = {
	sociable: 'Sociable',
	thinky: 'Thinky',
	relaxed: 'Relaxed',
	tense: 'Tense'
};

/** “Medium, 2.27 of 5”; without the number only the level. */
export function complexityText({ complexity, weight }: Pick<Game, 'complexity' | 'weight'>): string {
	if (complexity === null) return UNKNOWN;
	return COMPLEXITY_LABELS[complexity] + (weight === null ? '' : `, ${weight} of 5`);
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// The following are empty if nothing is known: the details then leave the line out.

/** “Competitive, sociable, tense”. */
export const styleText = ({ mode, feel }: Pick<Game, 'mode' | 'feel'>): string =>
	capital([mode && MODE_LABELS[mode], ...feel.map((entry) => FEEL_LABELS[entry])].filter(Boolean).join(', ').toLowerCase());

/** “5 min to set up, 10 min to explain”. */
export const startText = ({ setupMinutes, explainMinutes }: Pick<Game, 'setupMinutes' | 'explainMinutes'>): string =>
	[
		setupMinutes !== null && `${setupMinutes} min to set up`,
		explainMinutes !== null && `${explainMinutes} min to explain`
	]
		.filter(Boolean)
		.join(', ');

/** “Second Edition, 2020”. */
export const editionText = ({ edition, year }: Pick<Game, 'edition' | 'year'>): string =>
	[edition, year].filter((part) => part !== null).join(', ');

const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
export const namesText = (names: string[]): string => and.format(names);

/** “2021, 3–8 players, up to 60 min”: year and what the expansion changes; empty if nothing is known. */
export function expansionFacts(expansion: Omit<Expansion, 'id' | 'name' | 'rulesUrl'>): string {
	const players = range(expansion.minPlayers, expansion.maxPlayers);
	const minutes = range(expansion.minMinutes, expansion.maxMinutes);
	return [
		expansion.year,
		players && `${players} ${expansion.maxPlayers === 1 ? 'player' : 'players'}`,
		minutes && `${minutes} min`
	]
		.filter(Boolean)
		.join(', ');
}

/** “plus Cities and Leaders”: the expansions of a play; empty without any. */
export const plusText = ({ expansions }: Pick<Play, 'expansions'>): string =>
	expansions.length === 0 ? '' : `plus ${namesText(expansions.map(({ name }) => name))}`;

export const OUTCOME_LABELS: Record<Outcome, string> = { great: 'Great', okay: 'Okay', didnt_fit: 'Didn’t fit' };
export const REASON_LABELS: Record<OutcomeReason, string> = {
	wrong_group: 'Wrong group',
	too_many_players: 'Too many players',
	too_few_players: 'Too few players',
	too_long: 'Too long',
	too_complicated: 'Too complicated',
	wrong_mood: 'Wrong mood'
};

/** “Didn’t fit, too many players”: how a play went; empty without an answer. */
export const outcomeText = ({ outcome, outcomeReasons }: Pick<Play, 'outcome' | 'outcomeReasons'>): string =>
	outcome === null
		? ''
		: [OUTCOME_LABELS[outcome], ...outcomeReasons.map((reason) => REASON_LABELS[reason].toLowerCase())].join(', ');

/** “6 players: didn’t fit, too many players”; without players only the answer, empty without an answer. */
export function tableOutcomeText(play: Pick<Play, 'outcome' | 'outcomeReasons' | 'players'>): string {
	const text = outcomeText(play);
	const count = play.players.length;
	if (!text || !count) return text;
	return `${count} ${count === 1 ? 'player' : 'players'}: ${text.toLowerCase()}`;
}

const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** “7.8, December 2026”: the rating and when it was looked up. */
export function bggText({ bggRating, bggRatedOn }: Pick<Game, 'bggRating' | 'bggRatedOn'>): string {
	if (bggRating === null) return '';
	return [bggRating.toFixed(1), bggRatedOn && month.format(new Date(`${bggRatedOn}T00:00:00Z`))]
		.filter(Boolean)
		.join(', ');
}

const day = new Intl.DateTimeFormat('en-GB', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'UTC'
});

/** A calendar day `YYYY-MM-DD` as “1 Dec 2026”. */
export const dayText = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));

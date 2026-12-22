import { advice, minuteChoice, playersRange } from './games.js';
import { formats } from './formats.js';

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (count: number) => NUMBERS[count] ?? String(count);
const players = (count: number) => `${inWords(count)} ${count === 1 ? 'player' : 'players'}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How long ago the last play was. */
type Since =
	| { unit: 'days' | 'weeks' | 'months' | 'years'; count: number }
	/** No play is known: `never` if it is certain that there was none. */
	| 'never'
	| 'nothingLogged';

function since(last: Since): string {
	if (last === 'never') return 'Never played.';
	if (last === 'nothingLogged') return 'No play logged yet.';
	const { unit, count } = last;
	if (unit === 'days') {
		if (count === 0) return 'Already played today.';
		return count === 1 ? 'Last played yesterday.' : `Last played ${inWords(count)} days ago.`;
	}
	if (unit === 'years') return count === 1 ? 'Not played for a year.' : `Not played for ${inWords(count)} years.`;
	return `Not played for ${inWords(count)} ${unit}.`;
}

/** The sheet “What shall we play?”. */
export const suggest = {
	title: 'What shall we play?',
	teaser: 'One game that suits your evening',
	askLocation: 'Where are you?',
	anyLocation: 'Any location',
	/**
	 * Why this game: “Fits four players, up to 45 min. Not played for three months.” Whatever is not certain is `null`.
	 * `rating` is the recommendation for the chosen number of players; without a chosen one the range counts.
	 */
	reason: ({
		fits,
		range,
		rating,
		minutes,
		last
	}: {
		fits: number | null;
		range: { min: number; max: number } | null;
		rating: 'best' | 'poor' | null;
		minutes: { count: number; atMost: boolean } | null;
		last: Since;
	}) => {
		const forPlayers =
			fits !== null
				? (rating && advice({ rating, players: fits })) || `fits ${players(fits)}`
				: range && `for ${playersRange(range)}`;
		const time = minutes && `${minutes.atMost ? 'up to' : 'from'} ${minutes.count}\u00a0min`;
		const fit = [forPlayers, time].filter(Boolean).join(', ');
		return fit ? `${capital(fit)}. ${since(last)}` : since(last);
	},
	/** What to check before starting; at least one of the two is missing. */
	missing: (missing: ('players' | 'minutes')[]) =>
		missing.length === 2
			? 'The number of players and the playing time are missing here, so have a look at the box.'
			: missing[0] === 'players'
				? 'The number of players is missing here, so have a look at the box.'
				: 'The playing time is missing here, so have a look at the box.',
	/** “None of your games is for seven players and done in 30 min.” Only the conditions that rule everything out. */
	obstacle: (conditions: { players?: number; minutes?: number; location?: string }) =>
		`None of your games is ${formats.and(
			[
				conditions.players !== undefined && `for ${players(conditions.players)}`,
				conditions.minutes !== undefined && `done in ${minuteChoice(conditions.minutes)}`,
				conditions.location !== undefined && `at “${conditions.location}”`
			].filter((part) => part !== false)
		)}.`,
	onlyOne: 'That was the only game that fits',
	noMore: 'That was every game that fits',
	noMoreText: 'Change an answer above, or go through them once more.',
	none: 'No game fits',
	play: 'Let’s play this',
	another: 'Another one',
	startAgain: 'Start again'
};

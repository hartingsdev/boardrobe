// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules.
import type { Texts } from '#lib/texts/index.js';

/** The filters of the games view. 0 means “any” in each case. */
export interface GameFilter {
	text: string;
	players: number;
	minutes: number;
	/** Only games at the main location. */
	main: boolean;
}

export const NO_FILTER: GameFilter = { text: '', players: 0, minutes: 0, main: false };

export const PLAYER_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7];
export const MINUTE_CHOICES = [0, 30, 60, 120];

/** The choices as the games view and “What shall we play?” offer them. */
export const playerOptions = (t: Texts) => PLAYER_CHOICES.map((value) => ({ value, label: t.games.playerChoice(value) }));
export const minuteOptions = (t: Texts) => MINUTE_CHOICES.map((value) => ({ value, label: t.games.minuteChoice(value) }));

/** Reads the filters from the address; anything that is not on offer does not count. */
export function parseFilter(params: Pick<URLSearchParams, 'get'>): GameFilter {
	const choice = (name: string, choices: number[]) =>
		choices.find((value) => String(value) === params.get(name)) ?? 0;
	return {
		text: params.get('q') ?? '',
		players: choice('players', PLAYER_CHOICES),
		minutes: choice('minutes', MINUTE_CHOICES),
		main: params.get('location') === 'main'
	};
}

/** The filters as a suffix for addresses, with `?`, or empty. */
export function filterQuery(filter: GameFilter): string {
	const params = new URLSearchParams();
	if (filter.text) params.set('q', filter.text);
	if (filter.players) params.set('players', String(filter.players));
	if (filter.minutes) params.set('minutes', String(filter.minutes));
	if (filter.main) params.set('location', 'main');
	const query = params.toString();
	return query && `?${query}`;
}

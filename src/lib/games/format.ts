// Pure logic, also runs in the browser: import nothing from `src/lib/server` and no Node modules. How the facts are worded
// is up to the texts of the language (`Texts['facts']` and `Texts['plays']`).
import type { Play } from '#lib/shared/types.js';
import type { Texts } from '#lib/texts/index.js';

/** As many names a list of plays shows of a longer list. */
const NAMES_SHOWN = 8;

/** The names in full, or the first ones and how many are left out; never just one, its name is as short as that. */
const shortened = (names: string[]): { names: string[]; more: number } =>
	names.length <= NAMES_SHOWN + 1
		? { names, more: 0 }
		: { names: names.slice(0, NAMES_SHOWN), more: names.length - NAMES_SHOWN };

/** Who won; empty if nothing was recorded. */
export function resultText(t: Texts, { winners, won }: Pick<Play, 'winners' | 'won'>): string {
	if (won !== null) return won ? t.plays.wonTogether : t.plays.lostTogether;
	return winners.length === 0 ? '' : t.plays.winners(shortened(winners));
}

/** Everybody at the table, guests last. */
export const companyText = (t: Texts, { players, guests }: Pick<Play, 'players' | 'guests'>): string =>
	t.plays.company(shortened([...players, ...guests].map(({ name }) => name)));

/** How a play went; empty without an answer. */
export const outcomeText = (t: Texts, { outcome, outcomeReasons }: Pick<Play, 'outcome' | 'outcomeReasons'>): string =>
	outcome === null ? '' : t.plays.answer({ outcome, reasons: outcomeReasons });

/** The same with the number of players in front; without players only the answer. */
export function tableOutcomeText(
	t: Texts,
	play: Pick<Play, 'outcome' | 'outcomeReasons' | 'players' | 'guests'>
): string {
	const players = play.players.length + play.guests.length;
	if (play.outcome === null || players === 0) return outcomeText(t, play);
	return t.plays.answerOfTable({ players, outcome: play.outcome, reasons: play.outcomeReasons });
}

/**
 * A play as the diary and the page of a game list it: the people already as text, so that a page does not
 * carry the names it leaves out.
 */
export function listedPlay(t: Texts, play: Play) {
	const { players, guests, winners, won, ...rest } = play;
	return {
		...rest,
		company: companyText(t, play),
		result: resultText(t, play),
		tableOutcome: tableOutcomeText(t, play)
	};
}
export type ListedPlay = ReturnType<typeof listedPlay>;

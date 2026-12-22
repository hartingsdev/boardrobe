import { facts, minuteChoice, playersRange, together } from './games.js';
import type { Texts } from '../types.js';

type Suggest = Texts['suggest'];

const NUMBERS = ['null', 'einem', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'];
/** After “vor” and “seit”; from two on the words do not change. */
const inWords = (count: number) => NUMBERS[count] ?? String(count);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function since(last: Parameters<Suggest['reason']>[0]['last']): string {
	if (last === 'never') return 'Noch nie gespielt.';
	if (last === 'nothingLogged') return 'Noch keine Partie eingetragen.';
	const { unit, count } = last;
	if (unit === 'days') {
		if (count === 0) return 'Heute schon gespielt.';
		return count === 1 ? 'Zuletzt gestern gespielt.' : `Zuletzt vor ${inWords(count)} Tagen gespielt.`;
	}
	if (count === 1) {
		return `Seit ${{ weeks: 'einer Woche', months: 'einem Monat', years: 'einem Jahr' }[unit]} nicht gespielt.`;
	}
	return `Seit ${inWords(count)} ${{ weeks: 'Wochen', months: 'Monaten', years: 'Jahren' }[unit]} nicht gespielt.`;
}

/** “passt zu viert”, in two parts, because the subject of the sentence can stand between them. */
const suits = (players: number) => [players === 1 ? 'geht' : 'passt', together(players)] as const;

export const suggest: Suggest = {
	title: 'Was spielen wir?',
	teaser: 'Ein Spiel, das zu eurem Abend passt',
	askLocation: 'Wo seid ihr?',
	anyLocation: 'Egal wo',
	reason: ({ fits, range, rating, minutes, last }) => {
		const forPlayers =
			fits !== null
				? (rating && facts.advice({ rating, players: fits })) || suits(fits).join(' ')
				: range && `für ${playersRange(range)}`;
		const time = minutes && `${minutes.atMost ? 'bis' : 'ab'} ${minutes.count}\u00a0min`;
		const fit = [forPlayers, time].filter(Boolean).join(', ');
		return fit ? `${capital(fit)}. ${since(last)}` : since(last);
	},
	missing: (missing) =>
		missing.length === 2
			? 'Personenzahl und Spielzeit fehlen hier, schau also kurz auf die Schachtel.'
			: missing[0] === 'players'
				? 'Die Personenzahl fehlt hier, schau also kurz auf die Schachtel.'
				: 'Die Spielzeit fehlt hier, schau also kurz auf die Schachtel.',
	obstacle: ({ players, minutes, location }) => {
		const [first, ...others] = [
			...(players === undefined ? [] : [suits(players)]),
			...(minutes === undefined ? [] : [['ist', `in ${minuteChoice(minutes)} fertig`] as const])
		];
		// “Am Ort „Keller“” works with every name; “im Keller” and “bei Alex” would need the right preposition.
		if (!first) return location === undefined ? 'Kein Spiel passt.' : `Am Ort „${location}“ steht keins deiner Spiele.`;
		const [verb, rest] = first;
		const start =
			location === undefined ? `Keins deiner Spiele ${verb}` : `Am Ort „${location}“ ${verb} keins deiner Spiele`;
		return `${[`${start} ${rest}`, ...others.map((other) => other.join(' '))].join(' und ')}.`;
	},
	onlyOne: 'Das war das einzige, das passt',
	noMore: 'Das waren alle, die passen',
	noMoreText: 'Ändere oben eine Antwort oder geh alle Spiele noch einmal durch.',
	none: 'Kein Spiel passt',
	play: 'Das spielen wir',
	another: 'Was anderes',
	startAgain: 'Von vorn'
};

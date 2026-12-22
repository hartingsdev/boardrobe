import { describe, expect, it } from 'vitest';
import german from '#lib/texts/de/index.js';
import { problems as germanProblems } from '#lib/texts/de/problems.js';
import english from '#lib/texts/en/index.js';
import { problems as englishProblems } from '#lib/texts/en/problems.js';
import type { Texts } from '#lib/texts/index.js';
import { problem, problemText } from '#lib/texts/problem.js';
import { germanWords, wordsOf } from '../support/vocabulary';

/** All plain texts of a catalogue with their path. */
function plain(value: unknown, path = ''): [string, string][] {
	if (typeof value === 'string') return [[path, value]];
	if (typeof value !== 'object' || value === null) return [];
	return Object.entries(value).flatMap(([name, entry]) => plain(entry, path ? `${path}.${name}` : name));
}

describe('the German catalogue', () => {
	/** The same word in both languages. */
	const SAME = [
		/^(?:ui|common)\.(?:optional|name)$/,
		/^game\.links$/,
		/^gameForm\.(?:motifs\.(?:planet|mars|meeples)|colours\.2)$/,
		/^access\.agents\.(?:claude|claude-code|codex)$/,
		/^archive\.needsLocation\.after$/
	];

	it('says nothing in English', () => {
		const reference = new Map(plain({ ...english, problems: englishProblems }));
		const same = plain({ ...german, problems: germanProblems }).filter(([path, text]) => reference.get(path) === text).map(([path]) => path);
		expect(same.filter((path) => !SAME.some((one) => one.test(path)))).toEqual([]);
	});

	it('follows the rules of the word list', () => {
		const words = germanWords();
		for (const wrong of ['bitte', 'ungültig', 'mitspieler', 'spieler', 'agent']) {
			expect(words.has(wrong), wrong).toBe(false);
		}
		const all = plain({ ...german, problems: germanProblems });
		// Quotation marks as in German, dots after a space, no special characters for gender.
		expect(all.filter(([, text]) => /[“][^“„]*”|”|"|\S…|\p{L}[*:_]innen|\p{Ll}Innen/u.test(text))).toEqual([]);
		// An error is one or more whole sentences.
		expect(plain(germanProblems).filter(([, text]) => !/^[„\p{Lu}].*\.$/u.test(text) && !text.startsWith('locationId'))).toEqual([]);
	});

	it('the search for words finds the ones of the catalogue and only those', () => {
		const words = germanWords();
		for (const word of wordsOf('Tagebuch Partie eintragen Mo Dezember zu viert')) expect(words, word).toContain(word);
		for (const word of wordsOf('the games plays days never players shelf with')) expect(words, word).not.toContain(word);
	});
});

describe('German sentences', () => {
	const { facts, plays, diary, stats, suggest, games, access, labels, more, game, archive } = german;

	it('about players and time', () => {
		const range = (min: number | null, max: number | null) => ({ minPlayers: min, maxPlayers: max, minMinutes: null, maxMinutes: 45 });
		const short = (min: number | null, max: number | null) => facts.short(range(min, max)).replaceAll('\u00a0', ' ');
		expect(short(2, 4)).toBe('2–4 Personen, bis 45 min');
		expect(short(1, 1)).toBe('1 Person, bis 45 min');
		expect(short(2, null)).toBe('ab 2 Personen, bis 45 min');
		expect(short(1, null)).toBe('ab 1 Person, bis 45 min');
		expect(short(null, 4)).toBe('bis 4 Personen, bis 45 min');
		expect(short(null, null)).toBe('Personen unbekannt, bis 45 min');
		expect(facts.recommendation({ bestPlayers: [3, 4], poorPlayers: [2] })).toBe('Am besten mit 3 oder 4, eher nicht mit 2');
		expect(facts.recommendation({ bestPlayers: [], poorPlayers: [2] })).toBe('Eher nicht mit 2');
		expect(facts.advice({ rating: 'best', players: 5 })).toBe('Am besten zu fünft');
		expect(facts.advice({ rating: 'poor', players: 1 })).toBe('Eher nicht allein');
		expect(facts.style({ mode: 'teams', feel: ['tense'] })).toBe('In Teams, spannend');
		expect(facts.style({ mode: null, feel: ['sociable', 'thinky'] })).toBe('Gesellig, knifflig');
		expect(facts.weight(2.27)).toBe('2,27 von 5');
		expect(facts.bggRating({ rating: 7.8, on: '2026-12-01' })).toBe('7,8, Dezember 2026');
		expect([0, 1, 2, 7].map(games.playerChoiceAlone)).toEqual(['Personen', 'Allein', 'Zu zweit', 'Zu siebt']);
	});

	it('about plays', () => {
		expect(plays.winners({ names: ['Anna'], more: 0 })).toBe('Anna hat gewonnen');
		expect(plays.winners({ names: ['Anna', 'Ben'], more: 0 })).toBe('Anna und Ben haben gewonnen');
		expect(plays.winners({ names: ['Anna', 'Ben'], more: 1 })).toBe('Anna, Ben und eine weitere Person haben gewonnen');
		expect(plays.winners({ names: ['Anna', 'Ben'], more: 3 })).toBe('Anna, Ben und 3 weitere haben gewonnen');
		const withThem = (more: number) => plays.withCompany(plays.company({ names: ['Anna', 'Ben'], more }));
		expect([0, 1, 3].map(withThem)).toEqual(['mit Anna, Ben', 'mit Anna, Ben und einer weiteren Person', 'mit Anna, Ben und 3 weiteren']);
		expect(plays.answerOfTable({ players: 6, outcome: 'didnt_fit', reasons: ['too_many_players', 'wrong_mood'] })).toBe(
			'6 Personen: passte nicht, zu viele Leute, falsche Stimmung'
		);
		expect(diary.day('2026-12-14')).toBe('Mo, 14. Dezember');
		expect(diary.month({ plays: 7, listed: 1 })).toBe('7 Partien, 1 davon in der Liste');
		expect(game.played({ count: 1, rank: 2, of: 14 })).toBe('1 Partie, Platz 2 von 14');
		expect([0, 1, 5].map(stats.daysAgo)).toEqual(['heute', 'gestern', 'vor 5 Tagen']);
		expect(stats.markedPlayed(3)).toBe('3 Spiele als schon gespielt markiert.');
	});

	it('about suggestions', () => {
		const reason = (given: Partial<Parameters<typeof suggest.reason>[0]>) =>
			suggest.reason({ fits: null, range: null, rating: null, minutes: null, last: 'never', ...given }).replaceAll('\u00a0', ' ');
		const minutes = { count: 45, atMost: true };
		expect(reason({ fits: 4, minutes, last: { unit: 'months', count: 3 } })).toBe('Passt zu viert, bis 45 min. Seit drei Monaten nicht gespielt.');
		expect(reason({ fits: 1, last: { unit: 'years', count: 1 } })).toBe('Geht allein. Seit einem Jahr nicht gespielt.');
		expect(reason({ fits: 2, rating: 'best', last: { unit: 'days', count: 1 } })).toBe('Am besten zu zweit. Zuletzt gestern gespielt.');
		expect(reason({ range: { min: 2, max: 4 }, minutes, last: { unit: 'days', count: 13 } })).toBe('Für 2–4 Personen, bis 45 min. Zuletzt vor 13 Tagen gespielt.');
		expect(reason({ minutes, last: { unit: 'weeks', count: 2 } })).toBe('Bis 45 min. Seit zwei Wochen nicht gespielt.');
		expect(reason({})).toBe('Noch nie gespielt.');
	});

	it('about what rules every game out, for each combination', () => {
		const [players, minutes, location] = [7, 30, 'Keller'];
		expect(suggest.obstacle({ players })).toBe('Keins deiner Spiele passt zu siebt.');
		expect(suggest.obstacle({ players: 1 })).toBe('Keins deiner Spiele geht allein.');
		expect(suggest.obstacle({ minutes })).toBe('Keins deiner Spiele ist in 30 min fertig.');
		expect(suggest.obstacle({ location })).toBe('Am Ort „Keller“ steht keins deiner Spiele.');
		expect(suggest.obstacle({ players, minutes })).toBe('Keins deiner Spiele passt zu siebt und ist in 30 min fertig.');
		expect(suggest.obstacle({ players, location })).toBe('Am Ort „Keller“ passt keins deiner Spiele zu siebt.');
		expect(suggest.obstacle({ minutes, location })).toBe('Am Ort „Keller“ ist keins deiner Spiele in 30 min fertig.');
		expect(suggest.obstacle({ players, minutes, location })).toBe('Am Ort „Keller“ passt keins deiner Spiele zu siebt und ist in 30 min fertig.');
	});

	it('about lists, keys and the archive', () => {
		expect(more.playersText(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C und noch 2');
		expect(labels.category.deleteQuestion({ name: 'X', games: 1 })).toBe('„X“ löschen? 1 Spiel verliert diese Kategorie. Kein Spiel wird gelöscht.');
		expect(labels.tag.deleteQuestion({ name: 'X', games: 2 })).toBe('„X“ löschen? 2 Spiele verlieren dieses Stichwort. Kein Spiel wird gelöscht.');
		expect(access.facts({ readOnly: true, created: '2026-12-01', rotated: '2026-03-02' })).toBe('Nur lesen, erstellt am 1. Dez. 2026, erneuert am 2. März 2026');
		expect(archive.restored({ title: 'Azul', location: 'Keller' })).toBe('„Azul“ steht wieder im Regal: Keller');
	});

	it('about errors with one and with several numbers', () => {
		const say = (counts: number[], code: 'countsAboveMaximum' | 'maximumBelowCounts') =>
			problemText(germanProblems, problem(code, { counts, list: 'bestPlayers', limit: 4 }));
		expect(say([5], 'countsAboveMaximum')).toBe('5 passt nicht zu „Am besten mit“: Das Spiel geht mit höchstens 4 Personen.');
		expect(say([5, 6], 'countsAboveMaximum')).toBe('5 und 6 passen nicht zu „Am besten mit“: Das Spiel geht mit höchstens 4 Personen.');
		expect(say([5, 6], 'maximumBelowCounts')).toBe(
			'„Personen bis“ (4) passt nicht zu „Am besten mit“, denn dort stehen 5 und 6. Nimm die Zahlen dort heraus oder erhöhe „Personen bis“.'
		);
		// The errors name the lists as the form does, in both languages.
		for (const [texts, problems] of [[german, germanProblems], [english, englishProblems]] as const) {
			const text = problems.countsInBothLists([3]);
			for (const list of Object.values(texts.gameForm.lists)) expect(text).toContain(list);
		}
	});
});

describe('the type check of a language', () => {
	it('refuses a list that lacks one and an area with an extra entry', () => {
		// @ts-expect-error seven colours are missing
		const colours: Texts['gameForm']['colours'] = ['Gelb'];
		// @ts-expect-error a day is missing
		const weekdays: Texts['formats']['weekdays'] = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
		// @ts-expect-error not in English
		const extra: Texts['named'] = { added: (name) => name, removed: '' };
		expect([colours, weekdays, extra]).toHaveLength(3);
	});
});

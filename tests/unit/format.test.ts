import { describe, expect, it } from 'vitest';
import { dayText, minutesText, peopleText, playersText, ratingText, recommendationText, shortFacts } from '#lib/games/format.js';

describe('Angaben als Text', () => {
	it('nennt Bereiche, einzelne Werte und offene Grenzen', () => {
		expect(playersText(2, 4)).toBe('2–4');
		expect(playersText(2, 2)).toBe('2');
		expect(playersText(2, null)).toBe('ab 2');
		expect(playersText(null, 4)).toBe('bis 4');
		expect(minutesText(30, 45)).toBe('30–45 min');
		expect(minutesText(45, 45)).toBe('45 min');
		expect(minutesText(null, 45)).toBe('bis 45 min');
	});

	it('schreibt „unbekannt“, wo nichts bekannt ist', () => {
		expect(playersText(null, null)).toBe('unbekannt');
		expect(minutesText(null, null)).toBe('unbekannt');
	});

	it('fasst Personen und Dauer für die Zeile unter dem Plakat zusammen', () => {
		const none = { minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null };
		expect(shortFacts({ ...none, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, minMinutes: 30 })).toBe('2–4\u00a0Pers., 30–45\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 2, maxPlayers: 4 })).toBe('2–4\u00a0Pers., Dauer\u00a0unbekannt');
		expect(shortFacts({ ...none, minMinutes: 45, maxMinutes: 45 })).toBe('Personen unbekannt, 45\u00a0min');
		expect(shortFacts({ ...none, minPlayers: 2, maxMinutes: 45 })).toBe('ab\u00a02\u00a0Pers., bis\u00a045\u00a0min');
		expect(shortFacts(none)).toBe('Personen und Dauer unbekannt');
	});

	describe('Empfehlung unter dem Plakat', () => {
		const game = { bestPlayers: [3, 4], poorPlayers: [1, 8] };

		it('nennt „am besten“ und „eher nicht“ mit der Gruppe', () => {
			expect(ratingText(game, 3)).toBe('Zu dritt am besten');
			expect(ratingText(game, 4)).toBe('Zu viert am besten');
			expect(ratingText({ bestPlayers: [5], poorPlayers: [] }, 5)).toBe('Zu fünft am besten');
			expect(ratingText({ bestPlayers: [], poorPlayers: [5] }, 5)).toBe('Zu fünft eher nicht');
			expect(ratingText(game, 1)).toBe('Allein eher nicht');
			expect(ratingText({ bestPlayers: [2], poorPlayers: [] }, 2)).toBe('Zu zweit am besten');
			expect(ratingText({ bestPlayers: [6], poorPlayers: [7] }, 6)).toBe('Zu sechst am besten');
			expect(ratingText({ bestPlayers: [6], poorPlayers: [7] }, 7)).toBe('Zu siebt eher nicht');
		});

		it('sagt nichts, wenn die Zahl in keiner Liste steht, keine Personenzahl gewählt ist oder es keine Gruppe gibt', () => {
			expect(ratingText(game, 2)).toBe('');
			expect(ratingText(game, 0)).toBe('');
			expect(ratingText({ bestPlayers: [], poorPlayers: [] }, 3)).toBe('');
			expect(ratingText({ bestPlayers: [8], poorPlayers: [] }, 8)).toBe('');
		});
	});

	describe('Empfehlung in den Details', () => {
		it('nennt „am besten“ und „eher nicht“ mit allen Zahlen', () => {
			expect(recommendationText({ bestPlayers: [3, 4], poorPlayers: [2] })).toBe('am besten 3 oder 4, eher nicht 2');
			expect(recommendationText({ bestPlayers: [3], poorPlayers: [] })).toBe('am besten 3');
			expect(recommendationText({ bestPlayers: [], poorPlayers: [1, 2, 8] })).toBe('eher nicht 1, 2 oder 8');
			expect(recommendationText({ bestPlayers: [2, 3, 4], poorPlayers: [6, 7] })).toBe(
				'am besten 2, 3 oder 4, eher nicht 6 oder 7'
			);
		});

		it('ist leer, wenn nichts bekannt ist', () => {
			expect(recommendationText({ bestPlayers: [], poorPlayers: [] })).toBe('');
		});
	});

	describe('Personen in den Details', () => {
		const people = (min: number | null, max: number | null, bestPlayers: number[] = [], poorPlayers: number[] = []) =>
			peopleText({ minPlayers: min, maxPlayers: max, bestPlayers, poorPlayers });

		it('nennt Spielerzahl und Empfehlung zusammen', () => {
			expect(people(2, 4, [3, 4], [2])).toBe('2–4, am besten 3 oder 4, eher nicht 2');
			expect(people(2, 4)).toBe('2–4');
			expect(people(2, null, [3])).toBe('ab 2, am besten 3');
		});

		it('schreibt „unbekannt“ nur, wenn gar nichts zu den Personen bekannt ist', () => {
			expect(people(null, null)).toBe('unbekannt');
		});

		it('lässt „unbekannt“ weg, wenn es eine Empfehlung gibt, auch ohne Spielerzahl', () => {
			expect(people(null, null, [3])).toBe('am besten 3');
			expect(people(null, null, [], [1, 2])).toBe('eher nicht 1 oder 2');
			expect(people(null, null, [3, 4], [2])).toBe('am besten 3 oder 4, eher nicht 2');
		});
	});

	it('schreibt Tage deutsch und unabhängig von der Zeitzone', () => {
		expect(dayText('2026-12-01')).toBe('1. Dez. 2026');
	});
});

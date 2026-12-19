import { describe, expect, it } from 'vitest';
import { bestText, dayText, minutesText, originText, playersText, ratingText } from '#lib/games/format.js';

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

	it('nennt die Empfehlung nur, wenn sie etwas aussagt', () => {
		const votes = {
			'1': { best: 0, recommended: 1, notRecommended: 9 },
			'3': { best: 9, recommended: 1, notRecommended: 0 },
			'4': { best: 8, recommended: 1, notRecommended: 0 },
			'5': { best: 0, recommended: 9, notRecommended: 0 }
		};
		expect(ratingText(votes, 1)).toBe('Allein eher nicht');
		expect(ratingText(votes, 3)).toBe('Zu dritt am besten');
		expect(ratingText(votes, 5)).toBe('');
		expect(ratingText(votes, 6)).toBe('');
		expect(ratingText(null, 3)).toBe('');
		expect(bestText(votes)).toBe('am besten 3 oder 4');
		expect(bestText(null)).toBe('');
	});

	it('nennt die Herkunft, eigene Angaben brauchen keine', () => {
		expect(originText(['own', null])).toBe('');
		expect(originText(['estimate', 'estimate'])).toBe('geschätzt');
		expect(originText(['bgg', 'own'])).toBe('von BoardGameGeek');
		expect(originText(['bgg', 'estimate'])).toBe('von BoardGameGeek, geschätzt');
	});

	it('schreibt Tage deutsch und unabhängig von der Zeitzone', () => {
		expect(dayText('2026-12-01')).toBe('1. Dez. 2026');
	});
});

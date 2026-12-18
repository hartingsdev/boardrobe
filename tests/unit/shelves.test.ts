import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { effective, type BggValues } from '#lib/games/effective.js';
import { bestWith, rating, type Votes } from '#lib/games/rating.js';
import { buildShelves, type ShelfFilter, type ShelfGame } from '#lib/games/shelves.js';
import type { Game } from '#lib/games/types.js';

let nextId = 1;
const game = (title: string, over: Partial<Game> = {}): Game => ({
	id: nextId++,
	title,
	locationId: 1,
	minPlayers: null,
	maxPlayers: null,
	minMinutes: null,
	maxMinutes: null,
	complexity: null,
	tags: [],
	estimated: [],
	note: null,
	color: null,
	playedBefore: null,
	bggId: null,
	imageId: null,
	archivedAt: null,
	...over
});

const bgg = (over: Partial<BggValues> = {}): BggValues => ({
	minPlayers: null,
	maxPlayers: null,
	minMinutes: null,
	maxMinutes: null,
	averageWeight: null,
	votes: {},
	...over
});

const votes = (best: number, recommended: number, notRecommended: number) => ({
	best,
	recommended,
	notRecommended
});

/** Ein Spiel fürs Regal; die Stimmen kommen, falls nicht genannt, aus den BGG-Werten. */
const item = (
	title: string,
	over: Partial<Game> = {},
	values: BggValues | null = null,
	stimmen: Votes | null = values?.votes ?? null
): ShelfGame => {
	const g = game(title, over);
	return { game: g, eff: effective(g, values), votes: stimmen };
};

const NO_FILTER: ShelfFilter = { text: '', players: null, minutes: null, locationId: null };
const shelves = (games: ShelfGame[], f: Partial<ShelfFilter> = {}) =>
	buildShelves(games, { ...NO_FILTER, ...f });
const shelf = (result: ReturnType<typeof shelves>, key: string) =>
	result.find((entry) => entry.key === key)?.games.map((entry) => entry.game.title);
const keys = (result: ReturnType<typeof shelves>) => result.map((entry) => entry.key);

describe('effective', () => {
	it('nimmt eigene Angaben und nennt sie „own“', () => {
		const g = game('Azul', {
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'mittel',
			tags: ['Legespiel']
		});
		expect(effective(g, null)).toEqual({
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'mittel',
			source: {
				minPlayers: 'own',
				maxPlayers: 'own',
				minMinutes: 'own',
				maxMinutes: 'own',
				complexity: 'own',
				tags: 'own'
			}
		});
	});

	it('lässt unbekannte Angaben leer, ohne Quelle', () => {
		expect(effective(game('Azul'), null)).toEqual({
			minPlayers: null,
			maxPlayers: null,
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			source: {
				minPlayers: null,
				maxPlayers: null,
				minMinutes: null,
				maxMinutes: null,
				complexity: null,
				tags: null
			}
		});
	});

	it('füllt leere Angaben aus BGG', () => {
		const eff = effective(
			game('Azul'),
			bgg({ minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 45, averageWeight: 1.8 })
		);
		expect(eff).toMatchObject({
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'leicht'
		});
		expect(eff.source).toEqual({
			minPlayers: 'bgg',
			maxPlayers: 'bgg',
			minMinutes: 'bgg',
			maxMinutes: 'bgg',
			complexity: 'bgg',
			tags: null
		});
	});

	it('leitet die Komplexität aus dem BGG-Gewicht ab: unter 2,0 leicht, unter 3,0 mittel, sonst schwer', () => {
		const complexity = (averageWeight: number | null) =>
			effective(game('Azul'), bgg({ averageWeight })).complexity;
		expect(complexity(1)).toBe('leicht');
		expect(complexity(1.99)).toBe('leicht');
		expect(complexity(2)).toBe('mittel');
		expect(complexity(2.99)).toBe('mittel');
		expect(complexity(3)).toBe('schwer');
		expect(complexity(4.6)).toBe('schwer');
		expect(complexity(null)).toBeNull();
	});

	it('zählt ein BGG-Gewicht von 0 (noch nicht bewertet) als unbekannt', () => {
		const unrated = effective(game('Azul'), bgg({ averageWeight: 0 }));
		expect(unrated.complexity).toBeNull();
		expect(unrated.source.complexity).toBeNull();
		const own = effective(game('Azul', { complexity: 'schwer' }), bgg({ averageWeight: 0 }));
		expect([own.complexity, own.source.complexity]).toEqual(['schwer', 'own']);
		const estimated = effective(
			game('Azul', { complexity: 'mittel', estimated: ['complexity'] }),
			bgg({ averageWeight: 0 })
		);
		expect([estimated.complexity, estimated.source.complexity]).toEqual(['mittel', 'estimate']);
		expect(effective(game('Azul'), bgg({ averageWeight: 0.01 })).complexity).toBe('leicht');
	});

	describe('widersprüchliche Bereiche aus verschiedenen Quellen', () => {
		const range = (min: number | null, max: number | null, minMinutes = false) => {
			const [lo, hi] = minMinutes ? ['minMinutes', 'maxMinutes'] : ['minPlayers', 'maxPlayers'];
			return { [lo]: min, [hi]: max };
		};

		it.each([
			['Spielerzahl', false],
			['Dauer', true]
		])('lässt bei %s die Angabe niedrigerer Rangfolge weg', (_, minutes) => {
			const [lo, hi] = minutes ? (['minMinutes', 'maxMinutes'] as const) : (['minPlayers', 'maxPlayers'] as const);
			// Eigenes Minimum 6, BGG-Maximum 5: BGG steht niedriger, das Maximum entfällt.
			const ownMin = effective(game('Azul', range(6, null, minutes)), bgg(range(null, 5, minutes)));
			expect([ownMin[lo], ownMin.source[lo]]).toEqual([6, 'own']);
			expect([ownMin[hi], ownMin.source[hi]]).toEqual([null, null]);
			// Eigenes Maximum 3, BGG-Minimum 4: das Minimum entfällt.
			const ownMax = effective(game('Azul', range(null, 3, minutes)), bgg(range(4, null, minutes)));
			expect([ownMax[lo], ownMax.source[lo]]).toEqual([null, null]);
			expect([ownMax[hi], ownMax.source[hi]]).toEqual([3, 'own']);
			// Geschätztes Minimum 6, BGG-Maximum 5: die Schätzung steht niedriger.
			const estimate = effective(
				game('Azul', { ...range(6, null, minutes), estimated: [lo] }),
				bgg(range(null, 5, minutes))
			);
			expect([estimate[lo], estimate.source[lo]]).toEqual([null, null]);
			expect([estimate[hi], estimate.source[hi]]).toEqual([5, 'bgg']);
			// Eigenes Maximum 3, geschätztes Minimum 4: die Schätzung entfällt.
			const ownVsEstimate = effective(
				game('Azul', { ...range(4, 3, minutes), estimated: [lo] }),
				null
			);
			expect([ownVsEstimate[lo], ownVsEstimate.source[lo]]).toEqual([null, null]);
			expect([ownVsEstimate[hi], ownVsEstimate.source[hi]]).toEqual([3, 'own']);
		});

		it.each([
			['Spielerzahl', false],
			['Dauer', true]
		])('fällt bei %s auf die nächste Angabe zurück, die nicht widerspricht', (_, minutes) => {
			const [lo, hi] = minutes ? (['minMinutes', 'maxMinutes'] as const) : (['minPlayers', 'maxPlayers'] as const);
			// Eigenes Minimum 4, BGG-Maximum 3, geschätztes Maximum 6: BGG entfällt, die Schätzung gilt.
			const maxFallback = effective(
				game('Azul', { ...range(4, 6, minutes), estimated: [hi] }),
				bgg(range(null, 3, minutes))
			);
			expect([maxFallback[lo], maxFallback.source[lo]]).toEqual([4, 'own']);
			expect([maxFallback[hi], maxFallback.source[hi]]).toEqual([6, 'estimate']);
			// Eigenes Maximum 3, BGG-Minimum 4, geschätztes Minimum 2: BGG entfällt, die Schätzung gilt.
			const minFallback = effective(
				game('Azul', { ...range(2, 3, minutes), estimated: [lo] }),
				bgg(range(4, null, minutes))
			);
			expect([minFallback[lo], minFallback.source[lo]]).toEqual([2, 'estimate']);
			expect([minFallback[hi], minFallback.source[hi]]).toEqual([3, 'own']);
			// Auch die Schätzung widerspricht: dann bleibt die Angabe leer.
			const none = effective(
				game('Azul', { ...range(6, 4, minutes), estimated: [hi] }),
				bgg(range(null, 5, minutes))
			);
			expect([none[lo], none.source[lo]]).toEqual([6, 'own']);
			expect([none[hi], none.source[hi]]).toEqual([null, null]);
			// Gleich ist kein Widerspruch: das geschätzte Maximum 4 passt zum eigenen Minimum 4.
			const equal = effective(
				game('Azul', { ...range(4, 4, minutes), estimated: [hi] }),
				bgg(range(null, 3, minutes))
			);
			expect([equal[hi], equal.source[hi]]).toEqual([4, 'estimate']);
		});

		it('lässt Bereiche, die sich nicht widersprechen, und gleiche Quellen unberührt', () => {
			const fine = effective(game('Azul', { minPlayers: 2 }), bgg({ maxPlayers: 4 }));
			expect(fine).toMatchObject({ minPlayers: 2, maxPlayers: 4 });
			const equal = effective(game('Azul', { minPlayers: 4 }), bgg({ maxPlayers: 4 }));
			expect(equal).toMatchObject({ minPlayers: 4, maxPlayers: 4 });
			// Beides von BGG: BGG selbst widerspricht sich, wir ändern daran nichts.
			const same = effective(game('Azul'), bgg({ minPlayers: 5, maxPlayers: 3 }));
			expect(same).toMatchObject({ minPlayers: 5, maxPlayers: 3 });
		});

		it('wirkt auf die Regale: das widersprüchliche Maximum zählt nicht mehr', () => {
			// Eigenes „ab 6“, BGG „bis 5“: ohne das BGG-Maximum ist die Obergrenze unbekannt.
			const entry = item('Azul', { minPlayers: 6, maxMinutes: 20 }, bgg({ maxPlayers: 5 }));
			expect(entry.eff.maxPlayers).toBeNull();
			expect(shelf(shelves([entry], { players: 7 }), 'unbekannt')).toEqual(['Azul']);
		});
	});

	it('lässt eigene Angaben vor BGG gelten, auch wenn BGG etwas anderes sagt', () => {
		const eff = effective(
			game('Azul', { minPlayers: 3, maxMinutes: 90, complexity: 'schwer' }),
			bgg({ minPlayers: 2, maxPlayers: 4, maxMinutes: 45, averageWeight: 1.2 })
		);
		expect(eff).toMatchObject({ minPlayers: 3, maxPlayers: 4, maxMinutes: 90, complexity: 'schwer' });
		expect(eff.source).toMatchObject({
			minPlayers: 'own',
			maxPlayers: 'bgg',
			maxMinutes: 'own',
			complexity: 'own'
		});
	});

	it('lässt BGG vor einer Schätzung gelten, die Schätzung vor dem Nichts', () => {
		const g = game('Azul', {
			minPlayers: 2,
			maxPlayers: 5,
			maxMinutes: 60,
			complexity: 'schwer',
			estimated: ['minPlayers', 'maxPlayers', 'maxMinutes', 'complexity']
		});
		const eff = effective(g, bgg({ minPlayers: 3, maxMinutes: 40, averageWeight: 1.2 }));
		expect(eff).toMatchObject({ minPlayers: 3, maxPlayers: 5, maxMinutes: 40, complexity: 'leicht' });
		expect(eff.source).toMatchObject({
			minPlayers: 'bgg',
			maxPlayers: 'estimate',
			maxMinutes: 'bgg',
			complexity: 'bgg'
		});
		const alone = effective(g, null);
		expect(alone).toMatchObject({ minPlayers: 2, maxPlayers: 5, maxMinutes: 60, complexity: 'schwer' });
		expect(alone.source).toMatchObject({
			minPlayers: 'estimate',
			maxPlayers: 'estimate',
			maxMinutes: 'estimate',
			complexity: 'estimate'
		});
	});

	it('zählt eine Angabe nur als Schätzung, wenn ihr Feld in estimated steht', () => {
		const g = game('Azul', { minPlayers: 2, maxPlayers: 4, estimated: ['maxPlayers'] });
		const eff = effective(g, bgg({ minPlayers: 1, maxPlayers: 6 }));
		expect(eff.minPlayers).toBe(2);
		expect(eff.maxPlayers).toBe(6);
		expect(eff.source).toMatchObject({ minPlayers: 'own', maxPlayers: 'bgg' });
	});

	it('nennt Schlagwörter eigen oder geschätzt und nimmt sie nie von BGG', () => {
		const source = (g: Game) => effective(g, bgg({ minPlayers: 1 })).source.tags;
		expect(source(game('Azul', { tags: ['Legespiel'] }))).toBe('own');
		expect(source(game('Azul', { tags: ['Legespiel'], estimated: ['tags'] }))).toBe('estimate');
		expect(source(game('Azul'))).toBeNull();
		expect(source(game('Azul', { estimated: ['tags'] }))).toBeNull();
	});

	it('ignoriert die Markierung „geschätzt“ an einem Feld ohne Wert', () => {
		const eff = effective(game('Azul', { estimated: ['minPlayers'] }), null);
		expect(eff.minPlayers).toBeNull();
		expect(eff.source.minPlayers).toBeNull();
	});
});

describe('rating', () => {
	const poll = (key: string, best: number, recommended: number, notRecommended: number): Votes => ({
		[key]: votes(best, recommended, notRecommended)
	});

	it('nimmt die Einstufung mit den meisten Stimmen', () => {
		expect(rating(poll('4', 10, 5, 1), 4)).toBe('best');
		expect(rating(poll('4', 2, 9, 1), 4)).toBe('recommended');
		expect(rating(poll('4', 1, 2, 7), 4)).toBe('not');
		expect(rating(poll('4', 4, 3, 3), 4)).toBe('best');
	});

	it('gibt bei Gleichstand an der Spitze keine Aussage', () => {
		expect(rating(poll('4', 5, 5, 0), 4)).toBeNull();
		expect(rating(poll('4', 3, 5, 5), 4)).toBeNull();
		expect(rating(poll('4', 5, 0, 5), 4)).toBeNull();
		expect(rating(poll('4', 3, 3, 3), 4)).toBeNull();
	});

	it('gibt ohne Stimmen keine Aussage', () => {
		expect(rating(poll('4', 0, 0, 0), 4)).toBeNull();
		expect(rating({}, 4)).toBeNull();
		expect(rating(null, 4)).toBeNull();
		expect(rating(poll('3', 10, 0, 0), 4)).toBeNull();
	});

	it('zieht „4+“ für 4 nicht heran, nur die Zahl selbst', () => {
		expect(rating(poll('4+', 9, 0, 0), 4)).toBeNull();
		expect(rating({ '4+': votes(9, 0, 0), '4': votes(0, 0, 2) }, 4)).toBe('not');
		expect(rating(poll('4+', 9, 0, 0), 5)).toBeNull();
	});

	it('sucht die Zahl als ganzen Schlüssel, nicht als Teil eines anderen', () => {
		expect(rating(poll('10', 9, 0, 0), 1)).toBeNull();
		expect(rating(poll('10', 9, 0, 0), 10)).toBe('best');
	});
});

describe('bestWith', () => {
	it('liefert alle Personenzahlen mit „am besten“, aufsteigend', () => {
		const v: Votes = {
			'10': votes(6, 1, 0),
			'2': votes(8, 3, 0),
			'3': votes(2, 6, 1),
			'4': votes(9, 2, 0),
			'5': votes(1, 2, 8)
		};
		expect(bestWith(v)).toEqual([2, 4, 10]);
	});

	it('lässt „n+“, Gleichstände und leere Stimmen aus', () => {
		const v: Votes = {
			'2': votes(5, 5, 0),
			'3': votes(0, 0, 0),
			'4': votes(7, 0, 0),
			'4+': votes(9, 0, 0)
		};
		expect(bestWith(v)).toEqual([4]);
	});

	it('liefert nichts ohne Stimmen', () => {
		expect(bestWith(null)).toEqual([]);
		expect(bestWith({})).toEqual([]);
		expect(bestWith({ '3': votes(0, 4, 0) })).toEqual([]);
	});
});

describe('buildShelves', () => {
	describe('Bretter nach Dauer', () => {
		it('ordnet 30, 31, 60 und 61 Minuten kurz, mittel, mittel und lang zu', () => {
			const result = shelves([
				item('A30', { maxMinutes: 30 }),
				item('B31', { maxMinutes: 31 }),
				item('C60', { maxMinutes: 60 }),
				item('D61', { maxMinutes: 61 })
			]);
			expect(shelf(result, 'kurz')).toEqual(['A30']);
			expect(shelf(result, 'mittel')).toEqual(['B31', 'C60']);
			expect(shelf(result, 'lang')).toEqual(['D61']);
			expect(shelf(result, 'unbekannt')).toBeUndefined();
		});

		it('legt Spiele ohne Dauer unter „Angaben fehlen“', () => {
			const result = shelves([item('Azul'), item('Catan', { maxMinutes: 45 })]);
			expect(shelf(result, 'unbekannt')).toEqual(['Azul']);
			expect(shelf(result, 'mittel')).toEqual(['Catan']);
		});

		it('trägt Schlüssel, Titel und Reihenfolge der Bretter; leere Bretter entfallen', () => {
			const all = shelves([
				item('Z', { maxMinutes: 30 }),
				item('Y', { maxMinutes: 45 }),
				item('X', { maxMinutes: 90 }),
				item('W')
			]);
			expect(all.map((entry) => [entry.key, entry.title])).toEqual([
				['kurz', 'Bis 30 min'],
				['mittel', '30 bis 60 min'],
				['lang', 'Über 1 Stunde'],
				['unbekannt', 'Angaben fehlen']
			]);
			expect(keys(shelves([item('X', { maxMinutes: 90 }), item('Z', { maxMinutes: 10 })]))).toEqual([
				'kurz',
				'lang'
			]);
			expect(shelves([])).toEqual([]);
		});

		it('misst die längste Dauer, sonst die kürzeste', () => {
			const result = shelves([
				item('Spanne', { minMinutes: 20, maxMinutes: 45 }),
				item('Nur ab', { minMinutes: 20 }),
				item('Nur bis', { maxMinutes: 90 })
			]);
			expect(shelf(result, 'kurz')).toEqual(['Nur ab']);
			expect(shelf(result, 'mittel')).toEqual(['Spanne']);
			expect(shelf(result, 'lang')).toEqual(['Nur bis']);
		});

		it('nutzt die wirksamen Werte: BGG füllt eine fehlende Dauer', () => {
			const result = shelves([
				item('Mit BGG', {}, bgg({ maxMinutes: 120 })),
				item('Eigen vor BGG', { maxMinutes: 20 }, bgg({ maxMinutes: 120 }))
			]);
			expect(shelf(result, 'lang')).toEqual(['Mit BGG']);
			expect(shelf(result, 'kurz')).toEqual(['Eigen vor BGG']);
		});

		it('sortiert alphabetisch nach deutscher Sortierung, bei Gleichstand nach Nummer', () => {
			const first = item('Azul', { maxMinutes: 20 });
			const second = item('Azul', { maxMinutes: 20 });
			const result = shelves([
				item('Zoo', { maxMinutes: 20 }),
				second,
				item('Älter', { maxMinutes: 20 }),
				first,
				item('ärgern', { maxMinutes: 20 })
			]);
			expect(shelf(result, 'kurz')).toEqual(['Älter', 'ärgern', 'Azul', 'Azul', 'Zoo']);
			expect(result[0].games[2]).toBe(first);
			expect(result[0].games[3]).toBe(second);
		});

		it('behält die Einträge selbst und verändert die übergebene Liste nicht', () => {
			const list = [item('B', { maxMinutes: 20 }), item('A', { maxMinutes: 20 })];
			const copy = [...list];
			const result = shelves(list);
			expect(list).toEqual(copy);
			expect(list[0]).toBe(copy[0]);
			expect(result[0].games[0]).toBe(list[1]);
		});
	});

	describe('Personenzahl', () => {
		const field = (extra: Partial<Game>) => item('Spiel', { maxMinutes: 20, ...extra });

		it('behält bei 4 Personen 2–4 und entfernt 5–8', () => {
			const result = shelves(
				[
					item('Passt', { minPlayers: 2, maxPlayers: 4, maxMinutes: 20 }),
					item('Zu viele', { minPlayers: 5, maxPlayers: 8, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(shelf(result, 'kurz')).toEqual(['Passt']);
			expect(keys(result)).toEqual(['kurz']);
		});

		it('behält die Grenzen selbst und entfernt knapp daneben', () => {
			const fits = (min: number, max: number, players: number) =>
				shelves([field({ minPlayers: min, maxPlayers: max })], { players }).length === 1;
			expect(fits(2, 4, 2)).toBe(true);
			expect(fits(2, 4, 4)).toBe(true);
			expect(fits(2, 4, 1)).toBe(false);
			expect(fits(2, 4, 5)).toBe(false);
			expect(fits(1, 1, 1)).toBe(true);
		});

		it('legt Spiele ohne Angabe zur Spielerzahl unter „Angaben fehlen“', () => {
			const result = shelves([item('Unklar', { maxMinutes: 20 }), item('Auch ohne')], { players: 4 });
			expect(shelf(result, 'unbekannt')).toEqual(['Auch ohne', 'Unklar']);
			expect(keys(result)).toEqual(['unbekannt']);
		});

		it('entfernt ein Spiel, dessen bekannte Grenze die Zahl ausschließt, auch ohne die andere', () => {
			const result = shelves(
				[
					item('Nur bis 3', { maxPlayers: 3, maxMinutes: 20 }),
					item('Nur ab 5', { minPlayers: 5, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(result).toEqual([]);
		});

		it('verlangt sonst beide Grenzen: eine einzelne passende Grenze führt zu „Angaben fehlen“', () => {
			const result = shelves(
				[
					item('Nur bis 6', { maxPlayers: 6, maxMinutes: 20 }),
					item('Nur ab 2', { minPlayers: 2, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(shelf(result, 'unbekannt')).toEqual(['Nur ab 2', 'Nur bis 6']);
			expect(keys(result)).toEqual(['unbekannt']);
		});

		it('sieht ohne gewählte Personenzahl nicht auf die Spielerzahl', () => {
			const result = shelves([
				item('Zu viele', { minPlayers: 5, maxPlayers: 8, maxMinutes: 20 }),
				item('Ohne', { maxMinutes: 20 })
			]);
			expect(shelf(result, 'kurz')).toEqual(['Ohne', 'Zu viele']);
		});

		it('nutzt die wirksamen Werte: BGG füllt die Spielerzahl', () => {
			const result = shelves(
				[
					item('Mit BGG', { maxMinutes: 20 }, bgg({ minPlayers: 2, maxPlayers: 4 })),
					item('Zu klein', { maxMinutes: 20 }, bgg({ minPlayers: 1, maxPlayers: 2 }))
				],
				{ players: 4 }
			);
			expect(shelf(result, 'kurz')).toEqual(['Mit BGG']);
		});
	});

	describe('Zeit', () => {
		it('entfernt bei 60 Minuten ein Spiel mit 61, behält 60', () => {
			const result = shelves(
				[item('Genau', { maxMinutes: 60 }), item('Zu lang', { maxMinutes: 61 })],
				{ minutes: 60 }
			);
			expect(shelf(result, 'mittel')).toEqual(['Genau']);
			expect(keys(result)).toEqual(['mittel']);
		});

		it('behält ohne Dauer das Spiel unter „Angaben fehlen“', () => {
			const result = shelves([item('Unklar'), item('Lang', { maxMinutes: 90 })], { minutes: 60 });
			expect(shelf(result, 'unbekannt')).toEqual(['Unklar']);
			expect(keys(result)).toEqual(['unbekannt']);
		});

		it('vergleicht die längste Dauer, sonst die kürzeste', () => {
			const fits = (over: Partial<Game>, minutes: number) =>
				shelves([item('Spiel', over)], { minutes }).length === 1;
			expect(fits({ minMinutes: 30, maxMinutes: 90 }, 60)).toBe(false);
			expect(fits({ minMinutes: 30, maxMinutes: 90 }, 90)).toBe(true);
			expect(fits({ minMinutes: 45 }, 30)).toBe(false);
			expect(fits({ minMinutes: 45 }, 45)).toBe(true);
		});
	});

	describe('Suche und Standort', () => {
		const titlesIn = (result: ReturnType<typeof shelves>) =>
			result.flatMap((entry) => entry.games.map((g) => g.game.title));
		const library = () => [
			item('Zug um Zug', { maxMinutes: 60 }),
			item('Azul', { maxMinutes: 30 }),
			item('Flügelschlag', { maxMinutes: 45 }),
			item('Der Herr der Ringe')
		];

		it('findet den Suchtext überall im Titel, ohne auf Groß- und Kleinschreibung zu achten', () => {
			expect(titlesIn(shelves(library(), { text: 'UM' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'zug' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'ZUL' }))).toEqual(['Azul']);
			expect(titlesIn(shelves(library(), { text: 'ringe' }))).toEqual(['Der Herr der Ringe']);
		});

		it('vergleicht über textKey: Leerraum zusammengefasst, Umlaute und Unicode normalisiert', () => {
			expect(titlesIn(shelves(library(), { text: '  zug   um\tzug ' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'FLÜGEL' }))).toEqual(['Flügelschlag']);
			expect(titlesIn(shelves(library(), { text: 'Flu\u0308gel' }))).toEqual(['Flügelschlag']);
		});

		it('zeigt bei leerem oder leerraumigem Suchtext alles', () => {
			expect(titlesIn(shelves(library(), { text: '' }))).toHaveLength(4);
			expect(titlesIn(shelves(library(), { text: '   ' }))).toHaveLength(4);
		});

		it('behandelt Sonderzeichen im Suchtext wörtlich', () => {
			expect(titlesIn(shelves(library(), { text: '%' }))).toEqual([]);
			expect(titlesIn(shelves(library(), { text: '.*' }))).toEqual([]);
		});

		it('zeigt bei gewähltem Standort nur dessen Spiele', () => {
			const games = [
				item('Zuhause 1', { locationId: 1, maxMinutes: 20 }),
				item('Keller', { locationId: 2, maxMinutes: 20 }),
				item('Zuhause 2', { locationId: 1, maxMinutes: 20 })
			];
			expect(titlesIn(shelves(games, { locationId: 1 }))).toEqual(['Zuhause 1', 'Zuhause 2']);
			expect(titlesIn(shelves(games, { locationId: 2 }))).toEqual(['Keller']);
			expect(titlesIn(shelves(games, { locationId: null }))).toHaveLength(3);
		});

		it('verbindet alle Filter', () => {
			const games = [
				item('Azul', { locationId: 1, minPlayers: 2, maxPlayers: 4, maxMinutes: 45 }),
				item('Azul Duell', { locationId: 2, minPlayers: 2, maxPlayers: 2, maxMinutes: 30 }),
				item('Azul Summer', { locationId: 1, minPlayers: 2, maxPlayers: 4, maxMinutes: 90 }),
				item('Catan', { locationId: 1, minPlayers: 2, maxPlayers: 4, maxMinutes: 45 })
			];
			const result = shelves(games, { text: 'azul', players: 4, minutes: 60, locationId: 1 });
			expect(titlesIn(result)).toEqual(['Azul']);
		});
	});

	describe('Reihenfolge nach Empfehlung', () => {
		const rated = (title: string, entry: ReturnType<typeof votes> | null) =>
			item(title, { maxMinutes: 20 }, null, entry ? { '3': entry, '4': votes(0, 9, 0) } : null);
		const games = () => [
			rated('Anker', votes(0, 1, 9)),
			rated('Berg', null),
			rated('Cafe', votes(9, 1, 0)),
			rated('Dorf', votes(1, 9, 0)),
			rated('Eis', votes(7, 2, 1)),
			rated('Fisch', votes(4, 4, 0))
		];

		it('stellt bei gewählter Personenzahl „am besten“ nach oben und „eher nicht“ nach unten', () => {
			const result = shelves(games(), { players: 3 });
			// Spielerzahl unbekannt, also unter „Angaben fehlen“; die Reihenfolge gilt auf jedem Brett.
			expect(shelf(result, 'unbekannt')).toEqual(['Cafe', 'Eis', 'Berg', 'Dorf', 'Fisch', 'Anker']);
		});

		it('ordnet „empfohlen“, keine Aussage und Gleichstand gemeinsam alphabetisch ein', () => {
			const result = shelves(games(), { players: 3 });
			const order = result[0].games.map((g) => g.game.title);
			expect(order.slice(2, 5)).toEqual(['Berg', 'Dorf', 'Fisch']);
		});

		it('wertet nur die gewählte Personenzahl', () => {
			const result = shelves(games(), { players: 4 });
			// Bei 4 sind alle „empfohlen“ oder ohne Stimmen: rein alphabetisch.
			expect(result[0].games.map((g) => g.game.title)).toEqual([
				'Anker',
				'Berg',
				'Cafe',
				'Dorf',
				'Eis',
				'Fisch'
			]);
		});

		it('sortiert ohne gewählte Personenzahl nur alphabetisch', () => {
			const result = shelves(games());
			expect(result[0].games.map((g) => g.game.title)).toEqual([
				'Anker',
				'Berg',
				'Cafe',
				'Dorf',
				'Eis',
				'Fisch'
			]);
		});

		it('ordnet innerhalb der Gruppen deutsch alphabetisch', () => {
			const list = [
				item('Zoo', { maxMinutes: 20 }, null, { '2': votes(9, 0, 0) }),
				item('Älter', { maxMinutes: 20 }, null, { '2': votes(9, 0, 0) }),
				item('Azul', { maxMinutes: 20 }, null, { '2': votes(0, 0, 9) }),
				item('Ärger', { maxMinutes: 20 }, null, { '2': votes(0, 0, 9) })
			];
			const result = shelves(list, { players: 2 });
			expect(result[0].games.map((g) => g.game.title)).toEqual(['Älter', 'Zoo', 'Ärger', 'Azul']);
		});

		it('gilt auf jedem Brett und nach dem Filtern', () => {
			const withRange = (title: string, entry: ReturnType<typeof votes> | null, minutes: number) =>
				item(
					title,
					{ minPlayers: 2, maxPlayers: 4, maxMinutes: minutes },
					null,
					entry ? { '3': entry } : null
				);
			const result = shelves(
				[
					withRange('Kurz nicht', votes(0, 0, 9), 20),
					withRange('Kurz best', votes(9, 0, 0), 20),
					withRange('Lang nicht', votes(0, 0, 9), 90),
					withRange('Lang ohne', null, 90),
					withRange('Lang best', votes(9, 0, 0), 90)
				],
				{ players: 3 }
			);
			expect(shelf(result, 'kurz')).toEqual(['Kurz best', 'Kurz nicht']);
			expect(shelf(result, 'lang')).toEqual(['Lang best', 'Lang ohne', 'Lang nicht']);
		});
	});
});

describe('Module im Browser', () => {
	it.each(['effective', 'rating', 'shelves'])('%s.ts importiert nichts vom Server', (name) => {
		const source = readFileSync(new URL(`../../src/lib/games/${name}.ts`, import.meta.url), 'utf8');
		const imports = [...source.matchAll(/^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gmu)].map(
			(match) => match[1]
		);
		expect(imports.every((from) => from.startsWith('#lib/games/'))).toBe(true);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});

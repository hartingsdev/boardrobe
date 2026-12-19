import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rating } from '#lib/games/rating.js';
import { buildShelves, type ShelfFilter } from '#lib/games/shelves.js';
import type { Game } from '#lib/games/types.js';

let nextId = 1;
const item = (title: string, over: Partial<Game> = {}): Game => ({
	id: nextId++,
	title,
	locationId: 1,
	minPlayers: null,
	maxPlayers: null,
	bestPlayers: [],
	poorPlayers: [],
	minMinutes: null,
	maxMinutes: null,
	complexity: null,
	tags: [],
	estimated: [],
	note: null,
	color: null,
	motif: null,
	playedBefore: null,
	imageId: null,
	archivedAt: null,
	...over
});

const NO_FILTER: ShelfFilter = { text: '', players: null, minutes: null, locationId: null };
const shelves = (games: Game[], f: Partial<ShelfFilter> = {}) =>
	buildShelves(games, { ...NO_FILTER, ...f });
const shelf = (result: ReturnType<typeof shelves>, key: string) =>
	result.find((entry) => entry.key === key)?.games.map((game) => game.title);
const keys = (result: ReturnType<typeof shelves>) => result.map((entry) => entry.key);

describe('rating', () => {
	const lists = (bestPlayers: number[], poorPlayers: number[]) => ({ bestPlayers, poorPlayers });

	it('nennt „best“, wenn die Personenzahl in der Liste „am besten“ steht', () => {
		expect(rating(lists([3, 4], [2]), 3)).toBe('best');
		expect(rating(lists([3, 4], [2]), 4)).toBe('best');
	});

	it('nennt „poor“, wenn die Personenzahl in der Liste „eher nicht“ steht', () => {
		expect(rating(lists([3, 4], [2, 6]), 2)).toBe('poor');
		expect(rating(lists([3, 4], [2, 6]), 6)).toBe('poor');
	});

	it('sagt sonst nichts: weder in einer Liste noch mit leeren Listen', () => {
		expect(rating(lists([3, 4], [2]), 5)).toBeNull();
		expect(rating(lists([], []), 3)).toBeNull();
		expect(rating(lists([3], []), 2)).toBeNull();
	});

	it('vergleicht ganze Zahlen, nicht Teile: 1 steht nicht in [10, 11]', () => {
		expect(rating(lists([10, 11], []), 1)).toBeNull();
		expect(rating(lists([], [10]), 10)).toBe('poor');
	});

	it('braucht vom Spiel nur die beiden Listen', () => {
		expect(rating(item('Azul', { bestPlayers: [2] }), 2)).toBe('best');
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
			result.flatMap((entry) => entry.games.map((game) => game.title));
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
		const order = (result: ReturnType<typeof shelves>, key = 'kurz') => shelf(result, key);
		const rated = (title: string, bestPlayers: number[], poorPlayers: number[] = [], over: Partial<Game> = {}) =>
			item(title, { minPlayers: 1, maxPlayers: 8, maxMinutes: 20, bestPlayers, poorPlayers, ...over });
		const games = () => [
			rated('Anker', [], [5]),
			rated('Berg', []),
			rated('Cafe', [5]),
			rated('Dorf', [3], [4]),
			rated('Eis', [5, 6]),
			rated('Fisch', [], [4, 5])
		];

		it('stellt bei 5 Personen „am besten“ nach oben, „eher nicht“ nach unten, den Rest alphabetisch dazwischen', () => {
			expect(order(shelves(games(), { players: 5 }))).toEqual(['Cafe', 'Eis', 'Berg', 'Dorf', 'Anker', 'Fisch']);
		});

		it('wertet nur die gewählte Personenzahl', () => {
			expect(order(shelves(games(), { players: 3 }))).toEqual(['Dorf', 'Anker', 'Berg', 'Cafe', 'Eis', 'Fisch']);
			expect(order(shelves(games(), { players: 4 }))).toEqual(['Anker', 'Berg', 'Cafe', 'Eis', 'Dorf', 'Fisch']);
		});

		it('sortiert ohne gewählte Personenzahl nur alphabetisch', () => {
			expect(order(shelves(games()))).toEqual(['Anker', 'Berg', 'Cafe', 'Dorf', 'Eis', 'Fisch']);
		});

		it('ordnet innerhalb der Gruppen deutsch alphabetisch', () => {
			const list = [
				rated('Zoo', [2]),
				rated('Älter', [2]),
				rated('Azul', [], [2]),
				rated('Ärger', [], [2])
			];
			expect(order(shelves(list, { players: 2 }))).toEqual(['Älter', 'Zoo', 'Ärger', 'Azul']);
		});

		it('gilt auf jedem Brett und nach dem Filtern', () => {
			const withRange = (title: string, best: number[], poor: number[], minutes: number) =>
				rated(title, best, poor, { minPlayers: 2, maxPlayers: 4, maxMinutes: minutes });
			const result = shelves(
				[
					withRange('Kurz nicht', [], [3], 20),
					withRange('Kurz best', [3], [], 20),
					withRange('Lang nicht', [], [3], 90),
					withRange('Lang ohne', [], [], 90),
					withRange('Lang best', [3], [], 90),
					withRange('Kurz neutral', [], [], 20)
				],
				{ players: 3 }
			);
			expect(shelf(result, 'kurz')).toEqual(['Kurz best', 'Kurz neutral', 'Kurz nicht']);
			expect(shelf(result, 'lang')).toEqual(['Lang best', 'Lang ohne', 'Lang nicht']);
		});

		it('ordnet auch das Brett „Angaben fehlen“ nach Empfehlung, wenn die Spielerzahl unbekannt ist', () => {
			const result = shelves(
				[
					item('Zebra', { maxMinutes: 20, poorPlayers: [3] }),
					item('Mitte', { maxMinutes: 20 }),
					item('Spitze', { maxMinutes: 20, bestPlayers: [3] })
				],
				{ players: 3 }
			);
			expect(shelf(result, 'unbekannt')).toEqual(['Spitze', 'Mitte', 'Zebra']);
		});

		it('schließt nichts wegen der Listen aus: Aussortiert wird nur nach der erlaubten Spielerzahl', () => {
			const result = shelves(
				[rated('Passt', [], [4], { minPlayers: 2, maxPlayers: 4 }), rated('Zu klein', [2], [], { minPlayers: 1, maxPlayers: 2 })],
				{ players: 4 }
			);
			expect(shelf(result, 'kurz')).toEqual(['Passt']);
		});
	});
});

describe('Module im Browser', () => {
	it.each(['rating', 'shelves'])('%s.ts importiert nichts vom Server', (name) => {
		const source = readFileSync(new URL(`../../src/lib/games/${name}.ts`, import.meta.url), 'utf8');
		const imports = [...source.matchAll(/^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gmu)].map(
			(match) => match[1]
		);
		expect(imports.every((from) => from.startsWith('#lib/games/'))).toBe(true);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
	createLocation,
	deleteLocation,
	listLocations,
	renameLocation,
	requireLocation,
	setMainLocation
} from '#lib/server/domain/locations.js';
import { archiveGame, createGame, getGame, restoreGame, updateGame } from '#lib/server/domain/games.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
beforeEach(() => {
	fx = testDb();
});

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

describe('createLocation und listLocations', () => {
	it('legt Standorte an und listet sie in der Reihenfolge des Anlegens', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		expect(listLocations(db, a)).toEqual([
			{ id: home, name: 'Zuhause', isMain: true, gameCount: 0 },
			{ id: cellar, name: 'Keller', isMain: false, gameCount: 0 }
		]);
	});

	it('macht den ersten Standort zum Hauptstandort und lässt ihn beim zweiten unberührt', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Zuhause');
		createLocation(db, a, 'Keller');
		expect(listLocations(db, a).filter((row) => row.isMain).map((row) => row.id)).toEqual([first]);
	});

	it('kürzt den Namen', () => {
		const { db, a } = fx;
		createLocation(db, a, '  Zuhause \n');
		expect(names(listLocations(db, a))).toEqual(['Zuhause']);
	});

	it('weist leere, zu lange und falsche Namen mit Feld name ab', () => {
		const { db, a } = fx;
		expectDomainError(() => createLocation(db, a, ''), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, '   '), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, 'x'.repeat(201)), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, 5 as unknown as string), 'invalid', 'name');
		expect(listLocations(db, a)).toEqual([]);
		createLocation(db, a, 'x'.repeat(200));
		expect(listLocations(db, a)).toHaveLength(1);
	});

	it('erkennt „Zuhause“ und „ZUHAUSE “ als denselben Namen', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const error = expectDomainError(() => createLocation(db, a, 'ZUHAUSE '), 'conflict', 'name');
		expect(error.message).toBe('Es gibt schon einen Standort „ZUHAUSE“.');
	});

	it('gleicht Umlaute über Unicode-Normalisierung an', () => {
		const { db, a } = fx;
		createLocation(db, a, '\u00dcbungsraum');
		expectDomainError(() => createLocation(db, a, 'U\u0308bungsraum'), 'conflict', 'name');
	});

	it('lässt denselben Namen in einem anderen Konto zu', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Zuhause');
		const other = createLocation(db, b, 'Zuhause');
		expect(listLocations(db, b)).toEqual([{ id: other, name: 'Zuhause', isMain: true, gameCount: 0 }]);
	});

	it('zählt nur Spiele im Regal, nicht archivierte', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Zuhause');
		createGame(db, a, { title: 'Azul', locationId: home });
		const gone = createGame(db, a, { title: 'Alt', locationId: home });
		archiveGame(db, a, gone.id);
		expect(listLocations(db, a)[0].gameCount).toBe(1);
	});

	it('zeigt dem anderen Konto nichts', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Zuhause');
		expect(listLocations(db, b)).toEqual([]);
	});
});

describe('renameLocation', () => {
	it('benennt um und kürzt', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'Zuhause');
		renameLocation(db, a, id, '  Wohnung ');
		expect(names(listLocations(db, a))).toEqual(['Wohnung']);
	});

	it('erlaubt, nur die Schreibweise des eigenen Namens zu ändern', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'zuhause');
		renameLocation(db, a, id, 'Zuhause');
		expect(names(listLocations(db, a))).toEqual(['Zuhause']);
	});

	it('weist einen Namen ab, den ein anderer Standort schon trägt', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		expectDomainError(() => renameLocation(db, a, cellar, ' zuhause'), 'conflict', 'name');
		expect(names(listLocations(db, a))).toEqual(['Zuhause', 'Keller']);
	});

	it('weist ungültige Namen ab', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'Zuhause');
		expectDomainError(() => renameLocation(db, a, id, ' '), 'invalid', 'name');
		expectDomainError(() => renameLocation(db, a, id, 'x'.repeat(201)), 'invalid', 'name');
	});

	it('kennt unbekannte Standorte nicht', () => {
		expectDomainError(() => renameLocation(fx.db, fx.a, 9999, 'Keller'), 'not_found');
	});
});

describe('setMainLocation', () => {
	it('legt den Hauptstandort fest', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		setMainLocation(db, a, cellar);
		expect(listLocations(db, a).map((row) => row.isMain)).toEqual([false, true]);
	});

	it('berührt das andere Konto nicht', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		const other = createLocation(db, b, 'Zuhause');
		setMainLocation(db, a, cellar);
		expect(listLocations(db, b)[0]).toMatchObject({ id: other, isMain: true });
	});
});

describe('deleteLocation', () => {
	it('löscht einen leeren Standort', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		deleteLocation(db, a, cellar);
		expect(names(listLocations(db, a))).toEqual(['Zuhause']);
	});

	it('weist einen Standort mit Spiel ab und lässt alles stehen', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Zuhause');
		const game = createGame(db, a, { title: 'Azul', locationId: home });
		const error = expectDomainError(() => deleteLocation(db, a, home), 'conflict');
		expect(error.message).toBe('An diesem Standort stehen noch Spiele. Ziehe sie zuerst um.');
		expect(names(listLocations(db, a))).toEqual(['Zuhause']);
		expect(getGame(db, a, game.id).locationId).toBe(home);
	});

	it('gelingt mit nur archivierten Spielen; deren Standort ist dann leer, Wiederherstellen verlangt einen', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		const game = createGame(db, a, { title: 'Azul', locationId: cellar });
		archiveGame(db, a, game.id);
		deleteLocation(db, a, cellar);
		expect(getGame(db, a, game.id).locationId).toBeNull();
		expect(getGame(db, a, game.id).archivedAt).not.toBeNull();
		expectDomainError(() => restoreGame(db, a, game.id), 'invalid', 'locationId');
	});

	it('weist einen Standort mit archivierten und aktiven Spielen ab und lässt auch die archivierten stehen', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		const archived = createGame(db, a, { title: 'Archiviert', locationId: cellar });
		const active = createGame(db, a, { title: 'Im Regal', locationId: cellar });
		archiveGame(db, a, archived.id);

		const error = expectDomainError(() => deleteLocation(db, a, cellar), 'conflict');

		expect(error.message).toBe('An diesem Standort stehen noch Spiele. Ziehe sie zuerst um.');
		expect(names(listLocations(db, a))).toEqual(['Zuhause', 'Keller']);
		// Nichts wurde halb getan: Das archivierte Spiel hat seinen Standort noch.
		expect(getGame(db, a, archived.id).locationId).toBe(cellar);
		expect(getGame(db, a, active.id).locationId).toBe(cellar);
		// Ist das aktive Spiel umgezogen, geht es, und das archivierte verliert den Standort.
		updateGame(db, a, active.id, { locationId: listLocations(db, a)[0].id });
		deleteLocation(db, a, cellar);
		expect(names(listLocations(db, a))).toEqual(['Zuhause']);
		expect(getGame(db, a, archived.id).locationId).toBeNull();
	});

	it('setzt auch ein archiviertes Spiel zurück, das noch einen Standort trägt', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		const game = createGame(db, a, { title: 'Azul', locationId: cellar });
		db.prepare("UPDATE games SET archived_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(game.id);
		deleteLocation(db, a, cellar);
		expect(getGame(db, a, game.id).locationId).toBeNull();
		expectDomainError(() => restoreGame(db, a, game.id), 'invalid', 'locationId');
	});

	it('lässt Partien den Namen des gelöschten Standorts behalten', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		const cellar = createLocation(db, a, 'Keller');
		const home = listLocations(db, a)[0].id;
		const game = createGame(db, a, { title: 'Azul', locationId: home });
		db.prepare(
			"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name) VALUES (?, ?, '2026-12-01', ?, 'Keller')"
		).run(a, game.id, cellar);
		deleteLocation(db, a, cellar);
		expect(db.prepare('SELECT location_id, location_name FROM plays').get()).toEqual({
			location_id: null,
			location_name: 'Keller'
		});
	});

	it('macht nach dem Löschen des Hauptstandorts den ältesten anderen zum Hauptstandort', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Zuhause');
		const second = createLocation(db, a, 'Keller');
		createLocation(db, a, 'Garten');
		deleteLocation(db, a, first);
		expect(listLocations(db, a).map((row) => [row.id, row.isMain])).toEqual([
			[second, true],
			[expect.any(Number), false]
		]);
	});

	it('lässt den Hauptstandort stehen, wenn ein anderer Standort geht', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Zuhause');
		setMainLocation(db, a, createLocation(db, a, 'Keller'));
		deleteLocation(db, a, first);
		expect(listLocations(db, a).map((row) => [row.name, row.isMain])).toEqual([['Keller', true]]);
	});

	it('wählt nach dem Löschen eines später gewählten Hauptstandorts den ältesten, nicht den zuletzt angelegten', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Zuhause');
		createLocation(db, a, 'Keller');
		const third = createLocation(db, a, 'Garten');
		setMainLocation(db, a, third);
		deleteLocation(db, a, third);
		expect(listLocations(db, a).map((row) => [row.name, row.isMain])).toEqual([
			['Zuhause', true],
			['Keller', false]
		]);
	});

	it('lässt nach dem Löschen des letzten Standorts keinen Hauptstandort; der nächste neue wird einer', () => {
		const { db, a } = fx;
		deleteLocation(db, a, createLocation(db, a, 'Zuhause'));
		expect(listLocations(db, a)).toEqual([]);
		const next = createLocation(db, a, 'Keller');
		expect(listLocations(db, a)).toEqual([{ id: next, name: 'Keller', isMain: true, gameCount: 0 }]);
	});
});

describe('fremde Standorte', () => {
	type Call = (db: typeof fx.db, account: number, id: number) => void;
	const calls: [string, Call][] = [
		['renameLocation', (db, account, id) => renameLocation(db, account, id, 'Neu')],
		['setMainLocation', (db, account, id) => setMainLocation(db, account, id)],
		['deleteLocation', (db, account, id) => deleteLocation(db, account, id)]
	];

	it.each(calls)('ergeben bei %s not_found und ändern nichts', (_name, call) => {
		const { db, a, b } = fx;
		const mine = createLocation(db, a, 'Zuhause');
		createLocation(db, b, 'Zuhause');
		const before = JSON.stringify([listLocations(db, a), listLocations(db, b)]);
		expectDomainError(() => call(db, b, mine), 'not_found');
		expect(JSON.stringify([listLocations(db, a), listLocations(db, b)])).toBe(before);
	});
});

describe('requireLocation', () => {
	it('liefert den aktuellen Namen des Standorts', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Zuhause');
		expect(requireLocation(db, a, home)).toBe('Zuhause');
		renameLocation(db, a, home, 'Wohnzimmer');
		expect(requireLocation(db, a, home)).toBe('Wohnzimmer');
	});

	it('wirft not_found für fremde und unbekannte Standorte, mit dem Feld', () => {
		const { db, a, b } = fx;
		const other = createLocation(db, b, 'Zuhause');
		expectDomainError(() => requireLocation(db, a, other, 'locationId'), 'not_found', 'locationId');
		expectDomainError(() => requireLocation(db, a, 99999), 'not_found');
		expectDomainError(() => requireLocation(db, a, 1.5), 'not_found');
	});
});

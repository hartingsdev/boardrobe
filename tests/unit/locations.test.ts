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
import type { Owner } from '#lib/server/scope.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
beforeEach(() => {
	fx = testDb();
});

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

describe('createLocation and listLocations', () => {
	it('creates locations and lists them in the order of creation', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		expect(listLocations(db, a)).toEqual([
			{ id: home, name: 'Home', isMain: true, gameCount: 0 },
			{ id: cellar, name: 'Cellar', isMain: false, gameCount: 0 }
		]);
	});

	it('makes the first location the main location and leaves it untouched for the second', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Home');
		createLocation(db, a, 'Cellar');
		expect(listLocations(db, a).filter((row) => row.isMain).map((row) => row.id)).toEqual([first]);
	});

	it('trims the name', () => {
		const { db, a } = fx;
		createLocation(db, a, '  Home \n');
		expect(names(listLocations(db, a))).toEqual(['Home']);
	});

	it('rejects empty, too long and wrong names with the field name', () => {
		const { db, a } = fx;
		expectDomainError(() => createLocation(db, a, ''), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, '   '), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, 'x'.repeat(201)), 'invalid', 'name');
		expectDomainError(() => createLocation(db, a, 5 as unknown as string), 'invalid', 'name');
		expect(listLocations(db, a)).toEqual([]);
		createLocation(db, a, 'x'.repeat(200));
		expect(listLocations(db, a)).toHaveLength(1);
	});

	it('recognises “Home” and “HOME ” as the same name', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const error = expectDomainError(() => createLocation(db, a, 'HOME '), 'conflict', 'name');
		expect(error.message).toBe('There is already a location called “HOME”.');
	});

	it('matches umlauts through Unicode normalisation', () => {
		const { db, a } = fx;
		createLocation(db, a, '\u00dcbungsraum');
		expectDomainError(() => createLocation(db, a, 'U\u0308bungsraum'), 'conflict', 'name');
	});

	it('allows the same name in another account', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Home');
		const other = createLocation(db, b, 'Home');
		expect(listLocations(db, b)).toEqual([{ id: other, name: 'Home', isMain: true, gameCount: 0 }]);
	});

	it('counts only games on the shelf, not archived ones', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Home');
		createGame(db, a, { title: 'Azul', locationId: home });
		const gone = createGame(db, a, { title: 'Old', locationId: home });
		archiveGame(db, a, gone.id);
		expect(listLocations(db, a)[0].gameCount).toBe(1);
	});

	it('shows the other account nothing', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Home');
		expect(listLocations(db, b)).toEqual([]);
	});
});

describe('renameLocation', () => {
	it('renames and trims', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'Home');
		renameLocation(db, a, id, '  Flat ');
		expect(names(listLocations(db, a))).toEqual(['Flat']);
	});

	it('allows changing only the spelling of its own name', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'home');
		renameLocation(db, a, id, 'Home');
		expect(names(listLocations(db, a))).toEqual(['Home']);
	});

	it('rejects a name that another location already has', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		expectDomainError(() => renameLocation(db, a, cellar, ' home'), 'conflict', 'name');
		expect(names(listLocations(db, a))).toEqual(['Home', 'Cellar']);
	});

	it('rejects invalid names', () => {
		const { db, a } = fx;
		const id = createLocation(db, a, 'Home');
		expectDomainError(() => renameLocation(db, a, id, ' '), 'invalid', 'name');
		expectDomainError(() => renameLocation(db, a, id, 'x'.repeat(201)), 'invalid', 'name');
	});

	it('does not know unknown locations', () => {
		expectDomainError(() => renameLocation(fx.db, fx.a, 9999, 'Cellar'), 'not_found');
	});
});

describe('setMainLocation', () => {
	it('sets the main location', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		setMainLocation(db, a, cellar);
		expect(listLocations(db, a).map((row) => row.isMain)).toEqual([false, true]);
	});

	it('does not touch the other account', () => {
		const { db, a, b } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		const other = createLocation(db, b, 'Home');
		setMainLocation(db, a, cellar);
		expect(listLocations(db, b)[0]).toMatchObject({ id: other, isMain: true });
	});
});

describe('deleteLocation', () => {
	it('deletes an empty location', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		deleteLocation(db, a, cellar);
		expect(names(listLocations(db, a))).toEqual(['Home']);
	});

	it('rejects a location with a game and leaves everything in place', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Home');
		const game = createGame(db, a, { title: 'Azul', locationId: home });
		const error = expectDomainError(() => deleteLocation(db, a, home), 'conflict');
		expect(error.message).toBe('There are still games at this location. Move them first.');
		expect(names(listLocations(db, a))).toEqual(['Home']);
		expect(getGame(db, a, game.id).locationId).toBe(home);
	});

	it('works with archived games only; their location is then empty, restoring demands one', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		const game = createGame(db, a, { title: 'Azul', locationId: cellar });
		archiveGame(db, a, game.id);
		deleteLocation(db, a, cellar);
		expect(getGame(db, a, game.id).locationId).toBeNull();
		expect(getGame(db, a, game.id).archivedAt).not.toBeNull();
		expectDomainError(() => restoreGame(db, a, game.id), 'invalid', 'locationId');
	});

	it('rejects a location with archived and active games and leaves the archived ones in place, too', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		const archived = createGame(db, a, { title: 'Archived', locationId: cellar });
		const active = createGame(db, a, { title: 'On the shelf', locationId: cellar });
		archiveGame(db, a, archived.id);

		const error = expectDomainError(() => deleteLocation(db, a, cellar), 'conflict');

		expect(error.message).toBe('There are still games at this location. Move them first.');
		expect(names(listLocations(db, a))).toEqual(['Home', 'Cellar']);
		// Nothing was done halfway: the archived game still has its location.
		expect(getGame(db, a, archived.id).locationId).toBe(cellar);
		expect(getGame(db, a, active.id).locationId).toBe(cellar);
		// Once the active game has moved, it works, and the archived one loses its location.
		updateGame(db, a, active.id, { locationId: listLocations(db, a)[0].id });
		deleteLocation(db, a, cellar);
		expect(names(listLocations(db, a))).toEqual(['Home']);
		expect(getGame(db, a, archived.id).locationId).toBeNull();
	});

	it('also resets an archived game that still has a location', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		const game = createGame(db, a, { title: 'Azul', locationId: cellar });
		db.prepare("UPDATE games SET archived_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(game.id);
		deleteLocation(db, a, cellar);
		expect(getGame(db, a, game.id).locationId).toBeNull();
		expectDomainError(() => restoreGame(db, a, game.id), 'invalid', 'locationId');
	});

	it('lets plays keep the name of the deleted location', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		const cellar = createLocation(db, a, 'Cellar');
		const home = listLocations(db, a)[0].id;
		const game = createGame(db, a, { title: 'Azul', locationId: home });
		db.prepare(
			"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name) VALUES (?, ?, '2026-12-01', ?, 'Cellar')"
		).run(a.accountId, game.id, cellar);
		deleteLocation(db, a, cellar);
		expect(db.prepare('SELECT location_id, location_name FROM plays').get()).toEqual({
			location_id: null,
			location_name: 'Cellar'
		});
	});

	it('makes the oldest other location the main location after the main location is deleted', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Home');
		const second = createLocation(db, a, 'Cellar');
		createLocation(db, a, 'Garden');
		deleteLocation(db, a, first);
		expect(listLocations(db, a).map((row) => [row.id, row.isMain])).toEqual([
			[second, true],
			[expect.any(Number), false]
		]);
	});

	it('leaves the main location in place if another location goes', () => {
		const { db, a } = fx;
		const first = createLocation(db, a, 'Home');
		setMainLocation(db, a, createLocation(db, a, 'Cellar'));
		deleteLocation(db, a, first);
		expect(listLocations(db, a).map((row) => [row.name, row.isMain])).toEqual([['Cellar', true]]);
	});

	it('after a main location chosen later is deleted, picks the oldest, not the one created last', () => {
		const { db, a } = fx;
		createLocation(db, a, 'Home');
		createLocation(db, a, 'Cellar');
		const third = createLocation(db, a, 'Garden');
		setMainLocation(db, a, third);
		deleteLocation(db, a, third);
		expect(listLocations(db, a).map((row) => [row.name, row.isMain])).toEqual([
			['Home', true],
			['Cellar', false]
		]);
	});

	it('leaves no main location after the last location is deleted; the next new one becomes it', () => {
		const { db, a } = fx;
		deleteLocation(db, a, createLocation(db, a, 'Home'));
		expect(listLocations(db, a)).toEqual([]);
		const next = createLocation(db, a, 'Cellar');
		expect(listLocations(db, a)).toEqual([{ id: next, name: 'Cellar', isMain: true, gameCount: 0 }]);
	});
});

describe('someone else’s locations', () => {
	type Call = (db: typeof fx.db, account: Owner, id: number) => void;
	const calls: [string, Call][] = [
		['renameLocation', (db, account, id) => renameLocation(db, account, id, 'New')],
		['setMainLocation', (db, account, id) => setMainLocation(db, account, id)],
		['deleteLocation', (db, account, id) => deleteLocation(db, account, id)]
	];

	it.each(calls)('give not_found for %s and change nothing', (_name, call) => {
		const { db, a, b } = fx;
		const mine = createLocation(db, a, 'Home');
		createLocation(db, b, 'Home');
		const before = JSON.stringify([listLocations(db, a), listLocations(db, b)]);
		expectDomainError(() => call(db, b, mine), 'not_found');
		expect(JSON.stringify([listLocations(db, a), listLocations(db, b)])).toBe(before);
	});
});

describe('requireLocation', () => {
	it('returns the current name of the location', () => {
		const { db, a } = fx;
		const home = createLocation(db, a, 'Home');
		expect(requireLocation(db, a, home)).toBe('Home');
		renameLocation(db, a, home, 'Living room');
		expect(requireLocation(db, a, home)).toBe('Living room');
	});

	it('throws not_found for unknown locations and those of others, with the field', () => {
		const { db, a, b } = fx;
		const other = createLocation(db, b, 'Home');
		expectDomainError(() => requireLocation(db, a, other, 'locationId'), 'not_found', 'locationId');
		expectDomainError(() => requireLocation(db, a, 99999), 'not_found');
		expectDomainError(() => requireLocation(db, a, 1.5), 'not_found');
	});
});

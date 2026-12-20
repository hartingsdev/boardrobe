import { beforeEach, describe, expect, it } from 'vitest';
import type { GameInput } from '#lib/games/types.js';
import { accountFor } from '#lib/server/auth/session.js';
import {
	createCategory,
	deleteCategory,
	listCategories,
	mergeCategory,
	renameCategory
} from '#lib/server/domain/categories.js';
import { START_CATEGORIES } from '#lib/server/domain/start-categories.js';
import { archiveGame, createGame, deleteGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { importGames } from '#lib/server/domain/import.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
let home: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
});

const make = (categories: string[], extra: Partial<GameInput> = {}) =>
	createGame(fx.db, fx.a, { title: 'Azul', locationId: home, categories, ...extra });
const list = (account = fx.a) => listCategories(fx.db, account).map(({ name, gameCount }) => [name, gameCount]);
const idOf = (name: string) => listCategories(fx.db, fx.a).find((category) => category.name === name)!.id;
const of = (id: number) => getGame(fx.db, fx.a, id).categories;

describe('the list of an account', () => {
	it('starts with eight categories when the account is created, and only then', () => {
		const account = accountFor(fx.db, 'https://id.test', 'new');
		const sorted = [...START_CATEGORIES].sort().map((name) => [name, 0]);
		expect(list(account)).toEqual(sorted);
		// Found by every spelling, so the keys are the ones the rest of the app builds.
		for (const name of START_CATEGORIES) {
			expectDomainError(() => createCategory(fx.db, account, name.toUpperCase()), 'conflict', 'name');
		}
		deleteCategory(fx.db, account, listCategories(fx.db, account)[0].id);
		expect(accountFor(fx.db, 'https://id.test', 'new')).toBe(account);
		expect(list(account)).toEqual(sorted.slice(1));
	});

	it('creates categories, each name once regardless of upper and lower case', () => {
		createCategory(fx.db, fx.a, ' Würfel ');
		expect(list()).toEqual([['Würfel', 0]]);
		expectDomainError(() => createCategory(fx.db, fx.a, 'WÜRFEL'), 'conflict', 'name');
		for (const name of ['', ' ', 'a,b', 'x'.repeat(41)]) {
			expectDomainError(() => createCategory(fx.db, fx.a, name), 'invalid', 'name');
		}
		createCategory(fx.db, fx.b, 'Würfel');
		expect(list(fx.b)).toEqual([['Würfel', 0]]);
	});

	it('counts the games, also archived ones', () => {
		archiveGame(fx.db, fx.a, make(['Family', 'Dice']).id);
		make(['Dice']);
		expect(list()).toEqual([
			['Dice', 2],
			['Family', 1]
		]);
	});
});

describe('categories of a game', () => {
	it('uses existing ones in their spelling, adds missing ones and keeps the order', () => {
		createCategory(fx.db, fx.a, 'Family');
		const game = make(['Tile-laying', 'FAMILY', 'tile-laying']);
		expect(game.categories).toEqual(['Tile-laying', 'Family']);
		expect(updateGame(fx.db, fx.a, game.id, { categories: ['family', 'Puzzle'] }).categories).toEqual(['Family', 'Puzzle']);
		expect(updateGame(fx.db, fx.a, game.id, { note: 'x' }).categories).toEqual(['Family', 'Puzzle']);
		// Taken off the last game, a category stays in the list.
		expect(list()).toEqual([
			['Family', 1],
			['Puzzle', 1],
			['Tile-laying', 0]
		]);
		expect(updateGame(fx.db, fx.a, game.id, { categories: [] }).categories).toEqual([]);
		expect(list(fx.b)).toEqual([]);
	});

	it('adds nothing to the list if saving fails or the import is only a dry run', () => {
		const game = make(['Family']);
		expectDomainError(() => make(['New'], { minPlayers: 5, maxPlayers: 2 }), 'invalid');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { categories: ['New'], explainerIds: [99] }), 'not_found');
		const rows = [{ title: 'Catan', location: 'Home', categories: ['Trading'] }];
		expect(importGames(fx.db, fx.a, rows, true).rows[0].status).toBe('created');
		expect(list()).toEqual([['Family', 1]]);
		importGames(fx.db, fx.a, rows, false);
		expect(list()).toEqual([
			['Family', 1],
			['Trading', 1]
		]);
	});

	it('goes away with a deleted game, the list stays', () => {
		deleteGame(fx.db, { dataDir: '/tmp/unused' } as never, fx.a, make(['Family']).id);
		expect(list()).toEqual([['Family', 0]]);
	});
});

describe('rename, merge, delete', () => {
	it('renames a category on all its games, also only in upper and lower case', () => {
		const game = make(['Familie', 'Dice']);
		renameCategory(fx.db, fx.a, idOf('Familie'), 'family');
		renameCategory(fx.db, fx.a, idOf('family'), 'Family');
		expect(of(game.id)).toEqual(['Family', 'Dice']);
		const error = expectDomainError(() => renameCategory(fx.db, fx.a, idOf('Dice'), 'FAMILY'), 'conflict', 'name');
		expect(error.message).toContain('merge');
	});

	it('merges two: their games have the target once, the other one is gone', () => {
		const both = make(['Koop', 'Dice', 'Co-op']);
		const one = make(['Dice', 'Koop']);
		const target = make(['Co-op']);
		mergeCategory(fx.db, fx.a, idOf('Koop'), idOf('Co-op'));
		expect([both, one, target].map(({ id }) => of(id))).toEqual([['Dice', 'Co-op'], ['Dice', 'Co-op'], ['Co-op']]);
		expect(list()).toEqual([
			['Co-op', 3],
			['Dice', 2]
		]);
	});

	it('does not merge a category with itself or with one that does not exist', () => {
		make(['Dice']);
		expectDomainError(() => mergeCategory(fx.db, fx.a, idOf('Dice'), idOf('Dice')), 'invalid', 'targetId');
		for (const target of [999, NaN]) {
			expectDomainError(() => mergeCategory(fx.db, fx.a, idOf('Dice'), target), 'not_found', 'targetId');
		}
		expect(list()).toEqual([['Dice', 1]]);
	});

	it('deletes a category without deleting a game, and its mark “estimated” goes with the last one', () => {
		const game = make(['Dice'], { minPlayers: 2, estimated: ['categories', 'minPlayers'] });
		const two = make(['Dice', 'Family'], { estimated: ['categories'] });
		deleteCategory(fx.db, fx.a, idOf('Dice'));
		expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ categories: [], estimated: ['minPlayers'] });
		expect(getGame(fx.db, fx.a, two.id)).toMatchObject({ categories: ['Family'], estimated: ['categories'] });
	});

	it('categories of another account do not exist', () => {
		const strange = createCategory(fx.db, fx.b, 'Secret');
		const mine = createCategory(fx.db, fx.a, 'Mine');
		expectDomainError(() => renameCategory(fx.db, fx.a, strange, 'X'), 'not_found');
		expectDomainError(() => deleteCategory(fx.db, fx.a, strange), 'not_found');
		expectDomainError(() => mergeCategory(fx.db, fx.a, strange, mine), 'not_found');
		expectDomainError(() => mergeCategory(fx.db, fx.a, mine, strange), 'not_found', 'targetId');
		expect(list(fx.b)).toEqual([['Secret', 0]]);
	});
});

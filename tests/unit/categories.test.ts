import { beforeEach, describe, expect, it } from 'vitest';
import type { GameInput } from '#lib/shared/types.js';
import { accountFor } from '#lib/server/auth/session.js';
import {
	CATEGORIES,
	TAGS,
	createLabel,
	deleteLabel,
	listLabels,
	mergeLabel,
	renameLabel
} from '#lib/server/domain/labels.js';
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
const list = (account = fx.a) => listLabels(CATEGORIES, fx.db, account).map(({ name, gameCount }) => [name, gameCount]);
const idOf = (name: string) => listLabels(CATEGORIES, fx.db, fx.a).find((category) => category.name === name)!.id;
const of = (id: number) => getGame(fx.db, fx.a, id).categories;

describe('the list of an account', () => {
	it('starts with eight categories when the account is created, and only then', () => {
		const account = accountFor(fx.db, 'https://id.test', 'new');
		const sorted = [...START_CATEGORIES].sort().map((name) => [name, 0]);
		expect(list(account)).toEqual(sorted);
		// Found by every spelling, so the keys are the ones the rest of the app builds.
		for (const name of START_CATEGORIES) {
			expectDomainError(() => createLabel(CATEGORIES, fx.db, account, name.toUpperCase()), 'conflict', 'name');
		}
		deleteLabel(CATEGORIES, fx.db, account, listLabels(CATEGORIES, fx.db, account)[0].id);
		expect(accountFor(fx.db, 'https://id.test', 'new')).toEqual(account);
		expect(list(account)).toEqual(sorted.slice(1));
	});

	it('creates categories, each name once regardless of upper and lower case', () => {
		createLabel(CATEGORIES, fx.db, fx.a, ' Würfel ');
		expect(list()).toEqual([['Würfel', 0]]);
		expectDomainError(() => createLabel(CATEGORIES, fx.db, fx.a, 'WÜRFEL'), 'conflict', 'name');
		for (const name of ['', ' ', 'a,b', 'x'.repeat(41)]) {
			expectDomainError(() => createLabel(CATEGORIES, fx.db, fx.a, name), 'invalid', 'name');
		}
		createLabel(CATEGORIES, fx.db, fx.b, 'Würfel');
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
		createLabel(CATEGORIES, fx.db, fx.a, 'Family');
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
		renameLabel(CATEGORIES, fx.db, fx.a, idOf('Familie'), 'family');
		renameLabel(CATEGORIES, fx.db, fx.a, idOf('family'), 'Family');
		expect(of(game.id)).toEqual(['Family', 'Dice']);
		const error = expectDomainError(() => renameLabel(CATEGORIES, fx.db, fx.a, idOf('Dice'), 'FAMILY'), 'conflict', 'name');
		expect(error.message).toContain('merge');
	});

	it('merges two: their games have the target once, the other one is gone', () => {
		const both = make(['Koop', 'Dice', 'Co-op']);
		const one = make(['Dice', 'Koop']);
		const target = make(['Co-op']);
		mergeLabel(CATEGORIES, fx.db, fx.a, idOf('Koop'), idOf('Co-op'));
		expect([both, one, target].map(({ id }) => of(id))).toEqual([['Dice', 'Co-op'], ['Dice', 'Co-op'], ['Co-op']]);
		expect(list()).toEqual([
			['Co-op', 3],
			['Dice', 2]
		]);
	});

	it('does not merge a category with itself or with one that does not exist', () => {
		make(['Dice']);
		expectDomainError(() => mergeLabel(CATEGORIES, fx.db, fx.a, idOf('Dice'), idOf('Dice')), 'invalid', 'targetId');
		for (const target of [999, NaN]) {
			expectDomainError(() => mergeLabel(CATEGORIES, fx.db, fx.a, idOf('Dice'), target), 'not_found', 'targetId');
		}
		expect(list()).toEqual([['Dice', 1]]);
	});

	it('deletes a category without deleting a game, and its mark “estimated” goes with the last one', () => {
		const game = make(['Dice'], { minPlayers: 2, estimated: ['categories', 'minPlayers'] });
		const two = make(['Dice', 'Family'], { estimated: ['categories'] });
		deleteLabel(CATEGORIES, fx.db, fx.a, idOf('Dice'));
		expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ categories: [], estimated: ['minPlayers'] });
		expect(getGame(fx.db, fx.a, two.id)).toMatchObject({ categories: ['Family'], estimated: ['categories'] });
	});

	it('categories of another account do not exist', () => {
		const strange = createLabel(CATEGORIES, fx.db, fx.b, 'Secret');
		const mine = createLabel(CATEGORIES, fx.db, fx.a, 'Mine');
		expectDomainError(() => renameLabel(CATEGORIES, fx.db, fx.a, strange, 'X'), 'not_found');
		expectDomainError(() => deleteLabel(CATEGORIES, fx.db, fx.a, strange), 'not_found');
		expectDomainError(() => mergeLabel(CATEGORIES, fx.db, fx.a, strange, mine), 'not_found');
		expectDomainError(() => mergeLabel(CATEGORIES, fx.db, fx.a, mine, strange), 'not_found', 'targetId');
		expect(list(fx.b)).toEqual([['Secret', 0]]);
	});
});

describe('tags', () => {
	it('work like categories but are a list of their own, empty at the start', () => {
		const account = accountFor(fx.db, 'https://id.test', 'new');
		expect(listLabels(TAGS, fx.db, account)).toEqual([]);
		const game = make(['Family'], { tags: ['Drafting', 'FAMILY', 'drafting'], estimated: ['tags', 'categories'] });
		expect(game).toMatchObject({ categories: ['Family'], tags: ['Drafting', 'FAMILY'], estimated: ['categories', 'tags'] });
		expect(list()).toEqual([['Family', 1]]);
		const tags = () => listLabels(TAGS, fx.db, fx.a);
		expect(tags().map(({ name }) => name)).toEqual(['Drafting', 'FAMILY']);
		mergeLabel(TAGS, fx.db, fx.a, tags()[1].id, tags()[0].id);
		expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ categories: ['Family'], tags: ['Drafting'] });
		const error = expectDomainError(() => createLabel(TAGS, fx.db, fx.a, 'drafting'), 'conflict', 'name');
		expect(error.message).toContain('a tag called');
		deleteLabel(TAGS, fx.db, fx.a, tags()[0].id);
		expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ categories: ['Family'], tags: [], estimated: ['categories'] });
		expectDomainError(() => renameLabel(TAGS, fx.db, fx.b, idOf('Family'), 'X'), 'not_found');
	});
});

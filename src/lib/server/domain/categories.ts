import { categoryNameSchema, textKey } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';

export interface CategorySummary {
	id: number;
	name: string;
	/** Games with this category, including archived ones. */
	gameCount: number;
}

/** The categories of the account, sorted by name. */
export function listCategories(db: Database, accountId: number): CategorySummary[] {
	const rows = db
		.prepare(
			`SELECT c.id, c.name,
			        (SELECT COUNT(*) FROM game_categories gc WHERE gc.category_id = c.id) AS gameCount
			 FROM categories c WHERE c.account_id = ?`
		)
		.all(accountId) as CategorySummary[];
	const collator = new Intl.Collator('en');
	return rows.sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id);
}

/** Throws `not_found` if the category does not belong to the account or does not exist. */
function requireCategory(db: Database, accountId: number, id: number, field?: string): void {
	const found =
		Number.isSafeInteger(id) &&
		db.prepare('SELECT 1 FROM categories WHERE id = ? AND account_id = ?').get(id, accountId) !==
			undefined;
	if (!found) throw new DomainError('not_found', 'This category doesn’t exist.', field);
}

function assertNameFree(db: Database, accountId: number, name: string, exceptId: number): void {
	const taken = db
		.prepare('SELECT 1 FROM categories WHERE account_id = ? AND name_key = ? AND id <> ?')
		.get(accountId, textKey(name), exceptId);
	if (taken) {
		throw new DomainError(
			'conflict',
			`There is already a category called “${name}”.${exceptId ? ' You can merge the two.' : ''}`,
			'name'
		);
	}
}

const insertCategory = (db: Database, accountId: number, name: string): number =>
	Number(
		db
			.prepare('INSERT INTO categories (account_id, name, name_key) VALUES (?, ?, ?)')
			.run(accountId, name, textKey(name)).lastInsertRowid
	);

export function createCategory(db: Database, accountId: number, name: string): number {
	const clean = parseInput(categoryNameSchema, name, 'name');
	return db
		.transaction(() => {
			assertNameFree(db, accountId, clean, 0);
			return insertCategory(db, accountId, clean);
		})
		.immediate();
}

/** Renames a category, and with it on all games that have it. */
export function renameCategory(db: Database, accountId: number, id: number, name: string): void {
	db.transaction(() => {
		requireCategory(db, accountId, id);
		const clean = parseInput(categoryNameSchema, name, 'name');
		assertNameFree(db, accountId, clean, id);
		db.prepare('UPDATE categories SET name = ?, name_key = ? WHERE id = ? AND account_id = ?').run(
			clean,
			textKey(clean),
			id,
			accountId
		);
	}).immediate();
}

/** Merges the category `id` into `targetId`: its games get the other one, and it disappears. */
export function mergeCategory(db: Database, accountId: number, id: number, targetId: number): void {
	db.transaction(() => {
		requireCategory(db, accountId, id);
		requireCategory(db, accountId, targetId, 'targetId');
		if (id === targetId) {
			throw new DomainError('invalid', 'Choose another category to merge with.', 'targetId');
		}
		// A game that already has both keeps the one it has; the rest goes away with the category.
		db.prepare('UPDATE OR IGNORE game_categories SET category_id = ? WHERE category_id = ?').run(targetId, id);
		db.prepare('DELETE FROM categories WHERE id = ? AND account_id = ?').run(id, accountId);
	}).immediate();
}

/** Deletes a category and takes it off its games; the games stay. */
export function deleteCategory(db: Database, accountId: number, id: number): void {
	db.transaction(() => {
		requireCategory(db, accountId, id);
		db.prepare('DELETE FROM categories WHERE id = ? AND account_id = ?').run(id, accountId);
		// Without any category left there is nothing that could be estimated.
		db.prepare(
			`UPDATE games SET estimated = (
			   SELECT json_group_array(mark.value) FROM json_each(games.estimated) mark WHERE mark.value <> 'categories')
			 WHERE account_id = ?
			   AND EXISTS (SELECT 1 FROM json_each(games.estimated) mark WHERE mark.value = 'categories')
			   AND NOT EXISTS (SELECT 1 FROM game_categories gc WHERE gc.game_id = games.id)`
		).run(accountId);
	}).immediate();
}

/**
 * Sets the categories of a game from checked names, in this order. Names are matched through `textKey`;
 * those the account does not have yet are added to its list. Runs in the caller's transaction, so that a
 * later error also undoes new categories.
 */
export function setGameCategories(db: Database, accountId: number, gameId: number, names: string[]): void {
	db.prepare(
		'DELETE FROM game_categories WHERE game_id IN (SELECT id FROM games WHERE id = ? AND account_id = ?)'
	).run(gameId, accountId);
	const find = db.prepare('SELECT id FROM categories WHERE account_id = ? AND name_key = ?').pluck();
	const insert = db.prepare(
		'INSERT OR IGNORE INTO game_categories (game_id, category_id, position) VALUES (?, ?, ?)'
	);
	names.forEach((name, position) => {
		const id = (find.get(accountId, textKey(name)) as number | undefined) ?? insertCategory(db, accountId, name);
		insert.run(gameId, id, position);
	});
}

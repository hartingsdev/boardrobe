import { categoryNameSchema, tagNameSchema } from '#lib/shared/schemas.js';
import { textKey } from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import { problem, type Problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

// Categories and tags work the same way: each is a list of names per account that games refer to. `Labels`
// says which of the two is meant; the names of tables and columns in it are constants, never input.

export interface Labels {
	table: 'categories' | 'tags';
	links: 'game_categories' | 'game_tags';
	column: 'category_id' | 'tag_id';
	/** Field of a game, also in `estimated`. */
	field: 'categories' | 'tags';
	problems: { missing: Problem; mergeItself: Problem; taken: (values: { name: string; mergeable: boolean }) => Problem };
	schema: typeof categoryNameSchema;
}
export const CATEGORIES: Labels = {
	table: 'categories',
	links: 'game_categories',
	column: 'category_id',
	field: 'categories',
	problems: {
		missing: problem('categoryMissing'),
		mergeItself: problem('categoryMergeItself'),
		taken: (values) => problem('categoryTaken', values)
	},
	schema: categoryNameSchema
};
export const TAGS: Labels = {
	table: 'tags',
	links: 'game_tags',
	column: 'tag_id',
	field: 'tags',
	problems: {
		missing: problem('tagMissing'),
		mergeItself: problem('tagMergeItself'),
		taken: (values) => problem('tagTaken', values)
	},
	schema: tagNameSchema
};

/** The names of a game in the row of `games`, in the order given, as a JSON array. */
export const namesJson = ({ table, links, column }: Labels) => `(SELECT json_group_array(l.name ORDER BY gl.position)
	FROM ${links} gl JOIN ${table} l ON l.id = gl.${column}
	WHERE gl.game_id = games.id AND l.account_id = games.account_id)`;

export interface LabelSummary {
	id: number;
	name: string;
	/** Games with this one, including archived ones. */
	gameCount: number;
}

/** The categories or tags of the account, sorted by name. */
export function listLabels(kind: Labels, db: Database, owner: Owner): LabelSummary[] {
	const rows = db
		.prepare(
			`SELECT c.id, c.name,
			        (SELECT COUNT(*) FROM ${kind.links} gl WHERE gl.${kind.column} = c.id) AS gameCount
			 FROM ${kind.table} c WHERE c.account_id = ?`
		)
		.all(accountOf(owner)) as LabelSummary[];
	return rows.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
}

/** Throws `not_found` if it does not belong to the account or does not exist. */
function requireLabel(kind: Labels, db: Database, owner: Owner, id: number, field?: string): void {
	const found =
		Number.isSafeInteger(id) &&
		db.prepare(`SELECT 1 FROM ${kind.table} WHERE id = ? AND account_id = ?`).get(id, accountOf(owner)) !==
			undefined;
	if (!found) throw new DomainError('not_found', kind.problems.missing, field);
}

function assertNameFree(kind: Labels, db: Database, owner: Owner, name: string, exceptId: number): void {
	const taken = db
		.prepare(`SELECT 1 FROM ${kind.table} WHERE account_id = ? AND name_key = ? AND id <> ?`)
		.get(accountOf(owner), textKey(name), exceptId);
	if (taken) {
		throw new DomainError('conflict', kind.problems.taken({ name, mergeable: exceptId !== 0 }), 'name');
	}
}

const insertLabel = (kind: Labels, db: Database, owner: Owner, name: string): number =>
	Number(
		db
			.prepare(`INSERT INTO ${kind.table} (account_id, name, name_key) VALUES (?, ?, ?)`)
			.run(accountOf(owner), name, textKey(name)).lastInsertRowid
	);

export function createLabel(kind: Labels, db: Database, owner: Owner, name: string): number {
	const clean = parseInput(kind.schema, name, 'name');
	return db
		.transaction(() => {
			assertNameFree(kind, db, owner, clean, 0);
			return insertLabel(kind, db, owner, clean);
		})
		.immediate();
}

/** Renames one, and with it on all games that have it. */
export function renameLabel(kind: Labels, db: Database, owner: Owner, id: number, name: string): void {
	db.transaction(() => {
		requireLabel(kind, db, owner, id);
		const clean = parseInput(kind.schema, name, 'name');
		assertNameFree(kind, db, owner, clean, id);
		db.prepare(`UPDATE ${kind.table} SET name = ?, name_key = ? WHERE id = ? AND account_id = ?`).run(
			clean,
			textKey(clean),
			id,
			accountOf(owner)
		);
	}).immediate();
}

/** Merges `id` into `targetId`: its games get the other one, and it disappears. */
export function mergeLabel(kind: Labels, db: Database, owner: Owner, id: number, targetId: number): void {
	db.transaction(() => {
		requireLabel(kind, db, owner, id);
		requireLabel(kind, db, owner, targetId, 'targetId');
		if (id === targetId) {
			throw new DomainError('invalid', kind.problems.mergeItself, 'targetId');
		}
		// A game that already has both keeps the one it has; the rest goes away with it.
		db.prepare(
			`UPDATE OR IGNORE ${kind.links} SET ${kind.column} = ? WHERE ${kind.column} = ?
			   AND game_id IN (SELECT id FROM games WHERE account_id = ?)`
		).run(targetId, id, accountOf(owner));
		db.prepare(`DELETE FROM ${kind.table} WHERE id = ? AND account_id = ?`).run(id, accountOf(owner));
	}).immediate();
}

/** Deletes one and takes it off its games; the games stay. */
export function deleteLabel(kind: Labels, db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		requireLabel(kind, db, owner, id);
		db.prepare(`DELETE FROM ${kind.table} WHERE id = ? AND account_id = ?`).run(id, accountOf(owner));
		// Without any left there is nothing that could be estimated.
		db.prepare(
			`UPDATE games SET estimated = (
			   SELECT json_group_array(mark.value) FROM json_each(games.estimated) mark WHERE mark.value <> '${kind.field}')
			 WHERE account_id = ?
			   AND EXISTS (SELECT 1 FROM json_each(games.estimated) mark WHERE mark.value = '${kind.field}')
			   AND NOT EXISTS (SELECT 1 FROM ${kind.links} gl WHERE gl.game_id = games.id)`
		).run(accountOf(owner));
	}).immediate();
}

/**
 * Sets the categories or tags of a game from checked names, in this order. Names are matched through `textKey`;
 * those the account does not have yet are added to its list. Runs in the caller's transaction, so that a
 * later error also undoes new ones.
 */
export function setGameLabels(kind: Labels, db: Database, owner: Owner, gameId: number, names: string[]): void {
	db.prepare(
		`DELETE FROM ${kind.links} WHERE game_id IN (SELECT id FROM games WHERE id = ? AND account_id = ?)`
	).run(gameId, accountOf(owner));
	const find = db.prepare(`SELECT id FROM ${kind.table} WHERE account_id = ? AND name_key = ?`).pluck();
	const insert = db.prepare(
		`INSERT OR IGNORE INTO ${kind.links} (game_id, ${kind.column}, position)
		 SELECT g.id, l.id, ? FROM games g JOIN ${kind.table} l ON l.account_id = g.account_id
		 WHERE g.id = ? AND l.id = ? AND g.account_id = ?`
	);
	names.forEach((name, position) => {
		const id = (find.get(accountOf(owner), textKey(name)) as number | undefined) ?? insertLabel(kind, db, owner, name);
		insert.run(position, gameId, id, accountOf(owner));
	});
}

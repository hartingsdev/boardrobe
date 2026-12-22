import { nameSchema } from '#lib/shared/schemas.js';
import { textKey } from '#lib/shared/types.js';
import { problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

export interface LocationSummary {
	id: number;
	name: string;
	isMain: boolean;
	/** Games on the shelf, without archived ones. */
	gameCount: number;
}

/** Returns the name of the location; throws `not_found` if it does not belong to the account or is missing. */
export function requireLocation(
	db: Database,
	owner: Owner,
	id: number,
	field?: string
): string {
	const row = Number.isSafeInteger(id)
		? (db.prepare('SELECT name FROM locations WHERE id = ? AND account_id = ?').get(id, accountOf(owner)) as
				| { name: string }
				| undefined)
		: undefined;
	if (!row) throw new DomainError('not_found', problem('locationMissing'), field);
	return row.name;
}

function assertNameFree(db: Database, owner: Owner, name: string, exceptId: number): void {
	const taken = db
		.prepare('SELECT 1 FROM locations WHERE account_id = ? AND name_key = ? AND id <> ?')
		.get(accountOf(owner), textKey(name), exceptId);
	if (taken) throw new DomainError('conflict', problem('locationNameTaken', name), 'name');
}

/** The locations of the account in the order in which they were created. */
export function listLocations(db: Database, owner: Owner): LocationSummary[] {
	const rows = db
		.prepare(
			`SELECT l.id, l.name, a.main_location_id = l.id AS isMain,
			        (SELECT COUNT(*) FROM games g
			          WHERE g.account_id = l.account_id AND g.archived_at IS NULL
			            AND (g.location_id = l.id OR EXISTS (
			              SELECT 1 FROM game_further_locations fl WHERE fl.game_id = g.id AND fl.location_id = l.id))) AS gameCount
			 FROM locations l JOIN accounts a ON a.id = l.account_id
			 WHERE l.account_id = ?
			 ORDER BY l.id`
		)
		.all(accountOf(owner)) as { id: number; name: string; isMain: number; gameCount: number }[];
	return rows.map((row) => ({ ...row, isMain: row.isMain === 1 }));
}

/** Creates a location. The first one of the account becomes the main location. */
export function createLocation(db: Database, owner: Owner, name: string): number {
	const clean = parseInput(nameSchema, name, 'name');
	return db
		.transaction(() => {
			assertNameFree(db, owner, clean, 0);
			const id = Number(
				db
					.prepare('INSERT INTO locations (account_id, name, name_key) VALUES (?, ?, ?)')
					.run(accountOf(owner), clean, textKey(clean)).lastInsertRowid
			);
			db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ? AND main_location_id IS NULL').run(
				id,
				accountOf(owner)
			);
			return id;
		})
		.immediate();
}

export function renameLocation(db: Database, owner: Owner, id: number, name: string): void {
	db.transaction(() => {
		requireLocation(db, owner, id);
		const clean = parseInput(nameSchema, name, 'name');
		assertNameFree(db, owner, clean, id);
		db.prepare('UPDATE locations SET name = ?, name_key = ? WHERE id = ? AND account_id = ?').run(
			clean,
			textKey(clean),
			id,
			accountOf(owner)
		);
	}).immediate();
}

export function setMainLocation(db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		requireLocation(db, owner, id);
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(id, accountOf(owner));
	}).immediate();
}

/**
 * Deletes a location without games on the shelf. Archived games lose it in the process; if it
 * was the main location, the oldest remaining one takes over. Plays keep the name.
 */
export function deleteLocation(db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		requireLocation(db, owner, id);
		const shelved = db
			.prepare(
				`SELECT 1 FROM games g WHERE g.account_id = ? AND g.archived_at IS NULL
				   AND (g.location_id = ? OR EXISTS (
				     SELECT 1 FROM game_further_locations fl WHERE fl.game_id = g.id AND fl.location_id = ?)) LIMIT 1`
			)
			.get(accountOf(owner), id, id);
		if (shelved) {
			throw new DomainError('conflict', problem('locationInUse'));
		}
		// Another location of the game takes the place of the first one.
		db.prepare(
			`UPDATE games SET location_id = (
			   SELECT MIN(fl.location_id) FROM game_further_locations fl WHERE fl.game_id = games.id AND fl.location_id <> ?)
			 WHERE account_id = ? AND location_id = ?`
		).run(id, accountOf(owner), id);
		db.prepare(
			`DELETE FROM game_further_locations WHERE EXISTS (
			   SELECT 1 FROM games g WHERE g.id = game_further_locations.game_id AND g.account_id = ?
			     AND g.location_id = game_further_locations.location_id)`
		).run(accountOf(owner));
		const main = db.prepare('SELECT main_location_id AS id FROM accounts WHERE id = ?').get(accountOf(owner)) as
			| { id: number | null }
			| undefined;
		db.prepare('DELETE FROM locations WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
		if (main?.id === id) {
			db.prepare(
				'UPDATE accounts SET main_location_id = (SELECT MIN(id) FROM locations WHERE account_id = ?) WHERE id = ?'
			).run(accountOf(owner), accountOf(owner));
		}
	}).immediate();
}

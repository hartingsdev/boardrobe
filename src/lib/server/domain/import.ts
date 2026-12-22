import { importRowSchema } from '#lib/shared/schemas.js';
import { cutText, textKey, TITLE_MAX, type ImportRow } from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { createGame } from '#lib/server/domain/games.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

export type { ImportRow };

export interface ImportRowResult {
	/** Position of the row in the input, starting at 0. */
	index: number;
	/** The trimmed title; empty for rows that are not a game with a title. */
	title: string;
	/**
	 * `created`: created. `created_elsewhere`: created, but the title already exists at another location.
	 * `duplicate`: skipped, the title already exists at the same location or in the archive.
	 * `error`: skipped, `message` says why.
	 */
	status: 'created' | 'created_elsewhere' | 'duplicate' | 'error';
	message?: string;
	/** Id of the new game; only in a real run. */
	gameId?: number;
}

export interface ImportResult {
	dryRun: boolean;
	rows: ImportRowResult[];
}

const MAX_ROWS = 200;

/** Aborts the transaction of a dry run and carries the result out. */
class DryRunRollback extends Error {
	constructor(readonly rows: ImportRowResult[]) {
		super('Dry run');
	}
}

interface Known {
	locationId: number | null;
	archived: boolean;
}

const quoted = (name: string) => `“${name}”`;

/**
 * Imports up to 200 games in one transaction. Every row stands for itself: errors in a row (wrong
 * details, unknown location, duplicate) are reported, and the other rows carry on. An unexpected error,
 * from the database for example, undoes everything and is passed on. The dry run takes the same path and
 * undoes everything at the end; it returns the same statuses but no `gameId`. A duplicate is the same
 * title (by `textKey`) at the same location or in the archive; at another location the game is created
 * and the find is reported.
 */
export function importGames(
	db: Database,
	owner: Owner,
	rows: unknown[],
	dryRun: boolean
): ImportResult {
	if (!Array.isArray(rows)) {
		throw new DomainError('invalid', 'The games must be given as a list.', 'rows');
	}
	if (rows.length > MAX_ROWS) {
		throw new DomainError(
			'invalid',
			`You can import at most ${MAX_ROWS} games at once.`,
			'rows'
		);
	}
	if (typeof dryRun !== 'boolean') {
		throw new DomainError('invalid', 'dryRun must be true or false.', 'dryRun');
	}
	try {
		return db
			.transaction((): ImportResult => {
				const results = importAll(db, owner, rows, dryRun);
				if (dryRun) throw new DryRunRollback(results);
				return { dryRun, rows: results };
			})
			.immediate();
	} catch (error) {
		if (error instanceof DryRunRollback) return { dryRun: true, rows: error.rows };
		throw error;
	}
}

function importAll(
	db: Database,
	owner: Owner,
	rows: unknown[],
	dryRun: boolean
): ImportRowResult[] {
	// Locations and titles of the account are loaded once and extended with every row that is created.
	const byName = new Map<string, number>();
	const nameOf = new Map<number, string>();
	for (const location of db
		.prepare('SELECT id, name, name_key AS nameKey FROM locations WHERE account_id = ?')
		.all(accountOf(owner)) as { id: number; name: string; nameKey: string }[]) {
		byName.set(location.nameKey, location.id);
		nameOf.set(location.id, location.name);
	}
	const known = new Map<string, Known[]>();
	const remember = (key: string, entry: Known) => known.set(key, [...(known.get(key) ?? []), entry]);
	for (const game of db
		.prepare(
			`SELECT title_key AS titleKey, location_id AS locationId, archived_at IS NOT NULL AS archived
			 FROM games WHERE account_id = ?
			 UNION ALL
			 SELECT g.title_key, fl.location_id, g.archived_at IS NOT NULL
			 FROM games g JOIN game_further_locations fl ON fl.game_id = g.id WHERE g.account_id = ?`
		)
		.all(accountOf(owner), accountOf(owner)) as { titleKey: string; locationId: number | null; archived: number }[]) {
		remember(game.titleKey, { locationId: game.locationId, archived: game.archived === 1 });
	}

	return Array.from({ length: rows.length }, (_, index): ImportRowResult => {
		const raw = rows[index];
		const failed = (title: string, message: string): ImportRowResult => ({
			index,
			title,
			status: 'error',
			message
		});
		if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
			return failed('', 'This row must be a game given as an object.');
		}

		let row: ImportRow;
		try {
			row = parseInput(importRowSchema, raw);
		} catch (error) {
			if (!(error instanceof DomainError)) throw error;
			const title = (raw as { title?: unknown }).title;
			return failed(typeof title === 'string' ? cutText(title.trim(), TITLE_MAX) : '', error.message);
		}
		const { location, ...game } = row;
		const locationId = byName.get(textKey(location));
		if (locationId === undefined) {
			return failed(game.title, `The location ${quoted(location)} doesn’t exist. Create it first.`);
		}

		const key = textKey(game.title);
		const same = known.get(key) ?? [];
		if (same.some((entry) => entry.locationId === locationId && !entry.archived)) {
			return {
				index,
				title: game.title,
				status: 'duplicate',
				message: `Already exists at the location ${quoted(nameOf.get(locationId) as string)}.`
			};
		}
		if (same.some((entry) => entry.archived)) {
			return { index, title: game.title, status: 'duplicate', message: 'Already exists in the archive.' };
		}
		const elsewhere = [
			...new Set(same.flatMap((entry) => (entry.locationId === null ? [] : [entry.locationId])))
		]
			.map((id) => nameOf.get(id) as string)
			.sort(compareNames);

		try {
			const created = createGame(db, owner, { ...game, locationId });
			remember(key, { locationId, archived: false });
			const result: ImportRowResult = {
				index,
				title: created.title,
				status: elsewhere.length > 0 ? 'created_elsewhere' : 'created'
			};
			if (elsewhere.length > 0) {
				const places = elsewhere.map(quoted).join(', ');
				result.message = `Created, although the game already exists at the ${
					elsewhere.length === 1 ? 'location' : 'locations'
				} ${places}.`;
			}
			if (!dryRun) result.gameId = created.id;
			return result;
		} catch (error) {
			if (!(error instanceof DomainError)) throw error;
			return failed(game.title, error.message);
		}
	});
}

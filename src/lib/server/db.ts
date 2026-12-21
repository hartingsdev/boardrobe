import BetterSqlite3 from 'better-sqlite3';
import { textKey } from '#lib/shared/types.js';

export type Database = BetterSqlite3.Database;

export interface Migration {
	version: number;
	name: string;
	sql: string;
}

// The SQL files are bundled into the server during the build and do not lie next to it as files.
const files = import.meta.glob<string>('/migrations/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
});

export const migrations: Migration[] = Object.entries(files)
	.map(([path, sql]) => {
		const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.sql$/, '');
		const match = /^(\d+)_/.exec(name);
		if (!match) throw new Error(`Migration ${name}: the file name must begin with a number and “_”`);
		return { version: Number(match[1]), name, sql };
	})
	.sort((a, b) => a.version - b.version);

/**
 * Opens the database (WAL, foreign keys on) and applies missing migrations.
 * Every migration runs in a transaction of its own; the version is stored in `user_version`.
 */
export function openDb(path: string, available: Migration[] = migrations): Database {
	const db = new BetterSqlite3(path);
	try {
		db.pragma('journal_mode = WAL');
		db.pragma('foreign_keys = ON');
		migrate(db, available);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}

/**
 * Applies the migrations that the version of the database does not know yet. `openDb` calls it. Throws if
 * a newer version of the app has already migrated the database further: this one does not know its shape.
 */
export function migrate(db: Database, available: Migration[]): void {
	// SQLite itself only lowers the case of ASCII letters; migrations have to build the same keys as the app.
	db.function('text_key', { deterministic: true }, (text) => textKey(String(text)));
	const ordered = [...available].sort((a, b) => a.version - b.version);
	ordered.forEach((migration, index) => {
		if (!Number.isInteger(migration.version) || migration.version < 1) {
			throw new Error(`Migration ${migration.name}: the number must be a whole number of at least 1`);
		}
		if (index > 0 && ordered[index - 1].version === migration.version) {
			throw new Error(`Migration number ${migration.version} is used twice`);
		}
	});

	// The ordinary start: the version has already been reached. Then there is nothing to write, and so no
	// write lock to wait for or fail on either. This read is only the shortcut.
	// Without a single migration there is no version of our own to compare anything with.
	const newest = ordered.at(-1)?.version;
	if (newest === undefined || reached(db, newest)) return;

	for (const migration of ordered) {
		try {
			db.transaction(() => {
				// What counts is only the read here, with the lock in hand: if two processes start at once, one may
				// already have migrated while the other is still looking at the old version.
				const current = db.pragma('user_version', { simple: true }) as number;
				if (migration.version <= current) return;
				db.exec(migration.sql);
				db.pragma(`user_version = ${migration.version}`);
			}).immediate();
		} catch (error) {
			throw new Error(`Migration ${migration.name} failed: ${(error as Error).message}`, {
				cause: error
			});
		}
	}
	// A newer version starting at the same time may have migrated the database further in the meantime.
	reached(db, newest);
}

/** Has the database reached the version `newest`? Throws if it is already further. */
function reached(db: Database, newest: number): boolean {
	const version = db.pragma('user_version', { simple: true }) as number;
	if (version > newest) {
		throw new Error(
			`The database comes from a newer version of the app (database version ${version}, this app knows only ${newest}). Start the newer version or restore a backup from before the update.`
		);
	}
	return version === newest;
}

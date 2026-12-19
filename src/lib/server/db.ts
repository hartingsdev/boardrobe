import BetterSqlite3 from 'better-sqlite3';

export type Database = BetterSqlite3.Database;

export interface Migration {
	version: number;
	name: string;
	sql: string;
}

// Die SQL-Dateien werden beim Bauen in den Server eingebunden und liegen nicht als Dateien daneben.
const files = import.meta.glob<string>('/migrations/*.sql', {
	query: '?raw',
	import: 'default',
	eager: true
});

export const migrations: Migration[] = Object.entries(files)
	.map(([path, sql]) => {
		const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.sql$/, '');
		const match = /^(\d+)_/.exec(name);
		if (!match) throw new Error(`Migration ${name}: Der Dateiname muss mit Nummer und „_“ beginnen`);
		return { version: Number(match[1]), name, sql };
	})
	.sort((a, b) => a.version - b.version);

/**
 * Öffnet die Datenbank (WAL, Fremdschlüssel an) und wendet fehlende Migrationen an.
 * Jede Migration läuft in einer eigenen Transaktion; der Stand steht in `user_version`.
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
 * Wendet die Migrationen an, die der Stand der Datenbank noch nicht kennt. `openDb` ruft es auf. Wirft,
 * wenn eine neuere Version der App die Datenbank schon weiter migriert hat: Diese kennt ihre Form nicht.
 */
export function migrate(db: Database, available: Migration[]): void {
	const ordered = [...available].sort((a, b) => a.version - b.version);
	ordered.forEach((migration, index) => {
		if (!Number.isInteger(migration.version) || migration.version < 1) {
			throw new Error(`Migration ${migration.name}: Die Nummer muss eine ganze Zahl ab 1 sein`);
		}
		if (index > 0 && ordered[index - 1].version === migration.version) {
			throw new Error(`Migrationsnummer ${migration.version} ist doppelt vergeben`);
		}
	});

	// Der gewöhnliche Start: Der Stand ist schon erreicht. Dann gibt es nichts zu schreiben, also auch keine
	// Schreibsperre, auf die man warten oder an der man scheitern könnte. Dieses Lesen ist nur die Abkürzung.
	// Ohne eine einzige Migration gibt es keinen eigenen Stand, mit dem sich etwas vergleichen ließe.
	const newest = ordered.at(-1)?.version;
	if (newest === undefined || reached(db, newest)) return;

	for (const migration of ordered) {
		try {
			db.transaction(() => {
				// Maßgeblich ist erst das Lesen hier, mit der Sperre in der Hand: Starten zwei Prozesse zugleich, hat
				// der eine vielleicht schon migriert, während der andere noch auf den alten Stand schaut.
				const current = db.pragma('user_version', { simple: true }) as number;
				if (migration.version <= current) return;
				db.exec(migration.sql);
				db.pragma(`user_version = ${migration.version}`);
			}).immediate();
		} catch (error) {
			throw new Error(`Migration ${migration.name} fehlgeschlagen: ${(error as Error).message}`, {
				cause: error
			});
		}
	}
	// Eine neuere Version, die zur selben Zeit startet, kann die Datenbank inzwischen weiter migriert haben.
	reached(db, newest);
}

/** Hat die Datenbank den Stand `newest`? Wirft, wenn sie schon weiter ist. */
function reached(db: Database, newest: number): boolean {
	const version = db.pragma('user_version', { simple: true }) as number;
	if (version > newest) {
		throw new Error(
			`Die Datenbank stammt aus einer neueren Version der App (Datenbankstand ${version}, diese App kennt nur ${newest}). Starte die neuere Version oder stelle eine Sicherung von vor der Aktualisierung wieder her.`
		);
	}
	return version === newest;
}

import { openDb, type Database } from '#lib/server/db.js';

/** Frische, migrierte Datenbank im Speicher mit zwei Konten `a` und `b`. */
export function testDb(): { db: Database; a: number; b: number } {
	const db = openDb(':memory:');
	const insert = db.prepare('INSERT INTO accounts(issuer, sub) VALUES (?, ?)');
	const a = Number(insert.run('https://id.test', 'konto-a').lastInsertRowid);
	const b = Number(insert.run('https://id.test', 'konto-b').lastInsertRowid);
	return { db, a, b };
}

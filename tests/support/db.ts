import { openDb, type Database } from '#lib/server/db.js';

/** Fresh, migrated in-memory database with two accounts `a` and `b`. */
export function testDb(): { db: Database; a: number; b: number } {
	const db = openDb(':memory:');
	const insert = db.prepare('INSERT INTO accounts(issuer, sub) VALUES (?, ?)');
	const a = Number(insert.run('https://id.test', 'account-a').lastInsertRowid);
	const b = Number(insert.run('https://id.test', 'account-b').lastInsertRowid);
	return { db, a, b };
}

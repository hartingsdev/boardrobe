import { openDb, type Database } from '#lib/server/db.js';
import { ownerOf, type Owner } from '#lib/server/scope.js';

/** Fresh, migrated in-memory database with two accounts; `a` and `b` are their owners. */
export function testDb(): { db: Database; a: Owner; b: Owner } {
	const db = openDb(':memory:');
	const insert = db.prepare('INSERT INTO accounts(issuer, sub) VALUES (?, ?)');
	const a = ownerOf(Number(insert.run('https://id.test', 'account-a').lastInsertRowid));
	const b = ownerOf(Number(insert.run('https://id.test', 'account-b').lastInsertRowid));
	return { db, a, b };
}

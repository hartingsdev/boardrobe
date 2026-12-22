// A file of its own that imports nothing through `#lib`: the browser tests load it together with `auth/session.ts`
// straight into their process, where `#lib/…` does not resolve.
import type { Database } from '#lib/server/db.js';
import { accountOf, type Owner } from '../scope.js';

/** The list a new account starts with; migration 0005 gave the same one to the accounts that existed. */
export const START_CATEGORIES = [
	'Family',
	'Strategy',
	'Party',
	'Thematic',
	'Abstract',
	'Children',
	'War',
	'Customizable'
];

/** Gives a new account its first list, inside the transaction that creates the account. */
export function addStartCategories(db: Database, owner: Owner): void {
	const insert = db.prepare('INSERT INTO categories (account_id, name, name_key) VALUES (?, ?, ?)');
	// For these names, lower case is the same as `textKey`; a test checks it.
	for (const name of START_CATEGORIES) insert.run(accountOf(owner), name, name.toLowerCase());
}

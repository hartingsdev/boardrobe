// A file of its own that imports nothing through `#lib`: the browser tests load it together with `auth/session.ts`
// straight into their process, where `#lib/…` does not resolve.
import type { Database } from '#lib/server/db.js';
import type { Language } from '#lib/texts/language.js';
import { accountOf, type Owner } from '../scope.js';

/** The list a new account starts with, in English; migration 0005 gave the same one to the accounts that existed. */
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
/** From then on they are entries like any other: choosing another language later does not translate them. */
const IN_LANGUAGE: Record<Language, readonly string[]> = {
	en: START_CATEGORIES,
	de: ['Familie', 'Strategie', 'Party', 'Thematisch', 'Abstrakt', 'Kinder', 'Konflikt', 'Sammelspiel']
};

/** Gives a new account its first list, inside the transaction that creates the account. */
export function addStartCategories(db: Database, owner: Owner, language: Language): void {
	const insert = db.prepare('INSERT INTO categories (account_id, name, name_key) VALUES (?, ?, ?)');
	// For these names, lower case is the same as `textKey`; a test checks it.
	for (const name of IN_LANGUAGE[language]) insert.run(accountOf(owner), name, name.toLowerCase());
}

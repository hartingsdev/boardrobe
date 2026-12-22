// What somebody has set for themselves, on all their devices.
import type { Database } from '#lib/server/db.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { accountOf, type Owner } from '#lib/server/scope.js';
import { isLanguage, type Language } from '#lib/texts/language.js';
import { problem } from '#lib/texts/problem.js';

/** The language chosen for the interface, or `null` to follow the browser. */
export function chosenLanguage(db: Database, owner: Owner): Language | null {
	const language = db.prepare('SELECT language FROM accounts WHERE id = ?').pluck().get(accountOf(owner));
	return isLanguage(language) ? language : null;
}

export function chooseLanguage(db: Database, owner: Owner, language: unknown): void {
	if (language !== null && !isLanguage(language)) throw new DomainError('invalid', problem('languageUnknown'));
	db.prepare('UPDATE accounts SET language = ? WHERE id = ?').run(language, accountOf(owner));
}

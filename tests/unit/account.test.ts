import { describe, expect, it } from 'vitest';
import { accountFor } from '#lib/server/auth/session.js';
import { chooseLanguage, chosenLanguage } from '#lib/server/domain/account.js';
import { CATEGORIES, listLabels } from '#lib/server/domain/labels.js';
import { textKey } from '#lib/shared/types.js';
import { LANGUAGES, languageFor } from '#lib/texts/language.js';
import { expectDomainError } from '../support/domain';
import { testDb } from '../support/db';

describe('the language of an account', () => {
	it('is open at first, can be chosen and taken back, and belongs to one account', () => {
		const { db, a, b } = testDb();
		expect(chosenLanguage(db, a)).toBeNull();
		for (const language of LANGUAGES) {
			chooseLanguage(db, a, language);
			expect(chosenLanguage(db, a)).toBe(language);
			expect(chosenLanguage(db, b)).toBeNull();
		}
		chooseLanguage(db, a, null);
		expect(chosenLanguage(db, a)).toBeNull();
	});

	it('refuses what is not a language and keeps the choice', () => {
		const { db, a } = testDb();
		chooseLanguage(db, a, 'de');
		for (const wrong of ['fr', 'DE', '', undefined, 1, 'toString']) expectDomainError(() => chooseLanguage(db, a, wrong), 'invalid');
		expect(chosenLanguage(db, a)).toBe('de');
	});

	it('counts as no choice if this version does not know it', () => {
		const { db, a } = testDb();
		db.prepare("UPDATE accounts SET language = 'fr'").run();
		expect(chosenLanguage(db, a)).toBeNull();
	});
});

describe('the start categories', () => {
	const names = (db: ReturnType<typeof testDb>['db'], owner: ReturnType<typeof testDb>['a']) =>
		listLabels(CATEGORIES, db, owner).map(({ name }) => name);

	it('are in the language of the first sign-in and stay that way', () => {
		const { db } = testDb();
		const german = ['Abstrakt', 'Familie', 'Kinder', 'Konflikt', 'Party', 'Sammelspiel', 'Strategie', 'Thematisch'];
		const owner = accountFor(db, 'https://id.test', 'new', 'de');
		expect(names(db, owner)).toEqual(german);
		// The language itself stays open, and a later sign-in in English adds nothing.
		expect(chosenLanguage(db, owner)).toBeNull();
		accountFor(db, 'https://id.test', 'new', 'en');
		chooseLanguage(db, owner, 'en');
		expect(names(db, owner)).toEqual(german);
		const keys = db.prepare('SELECT name, name_key FROM categories').all() as { name: string; name_key: string }[];
		for (const { name, name_key } of keys) expect(name_key).toBe(textKey(name));
	});
});

describe('Accept-Language', () => {
	it.each([
		[null, 'en'],
		['', 'en'],
		['de', 'de'],
		['de-AT', 'de'],
		['DE-de,en;q=0.5', 'de'],
		['en-GB,en;q=0.9,de;q=0.8', 'en'],
		['en;q=0.5, de;q=0.9', 'de'],
		// A language the interface does not have: the next one on the list, English at the end.
		['fr-CH, fr;q=0.9, de;q=0.8, en;q=0.7', 'de'],
		['fr, es;q=0.5', 'en'],
		['de;q=0, fr', 'en'],
		['*', 'en'],
		['den', 'en'],
		[';;q=,,de;q=x', 'en']
	])('%s gives %s', (header, language) => {
		expect(languageFor(header)).toBe(language);
	});
});

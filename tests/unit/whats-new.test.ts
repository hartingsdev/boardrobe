import { describe, expect, it } from 'vitest';
import { accountFor } from '#lib/server/auth/session.js';
import { hasNews, seeNews } from '#lib/server/domain/account.js';
import german from '#lib/texts/de/index.js';
import english from '#lib/texts/en/index.js';
import { testDb } from '../support/db';

describe('the notes of the versions', () => {
	const versions = Object.keys(english.whatsNew.notes);

	it('are there for the newest version first, each with at least one sentence', () => {
		const numbers = versions.map((version) => {
			expect(version).toMatch(/^\d+\.\d+\.\d+$/);
			return version.split('.').map(Number);
		});
		expect(numbers).toEqual(numbers.toSorted((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]));
		for (const texts of [english, german]) {
			for (const notes of Object.values(texts.whatsNew.notes)) {
				expect(notes.length).toBeGreaterThan(0);
				for (const note of notes) expect(note).toMatch(/^\p{Lu}.*\.$/u);
			}
		}
	});

	it('are in the same order in every language', () => {
		expect(Object.keys(german.whatsNew.notes)).toEqual(versions);
	});
});

describe('whether an account has news', () => {
	it('ends when it has seen them, for this account only', () => {
		const { db, a, b } = testDb();
		// Both as after the migration: nobody has seen any notes.
		db.prepare('UPDATE accounts SET news_seen = NULL').run();
		expect([hasNews(db, a), hasNews(db, b)]).toEqual([true, true]);
		seeNews(db, a);
		expect([hasNews(db, a), hasNews(db, b)]).toEqual([false, true]);
	});

	it('begins again with the notes of another version', () => {
		const { db, a } = testDb();
		seeNews(db, a);
		db.prepare("UPDATE accounts SET news_seen = '0.9.0'").run();
		expect(hasNews(db, a)).toBe(true);
	});

	it('is no for a new account: for it everything is new', () => {
		const { db } = testDb();
		const owner = accountFor(db, 'https://id.test', 'new');
		expect(hasNews(db, owner)).toBe(false);
		// Signing in again changes nothing.
		db.prepare('UPDATE accounts SET news_seen = NULL').run();
		expect(hasNews(db, accountFor(db, 'https://id.test', 'new'))).toBe(true);
	});
});

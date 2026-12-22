import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLink, deleteLink, listLinks, readerForLink } from '#lib/server/auth/links.js';
import { createKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { sharedAccountOf } from '#lib/server/scope.js';
import { MAX_LINKS } from '#lib/shared/share-link.js';
import { testDb } from '../support/db';
import { expectDomainError } from '../support/domain';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const after = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const input = (over: object = {}) => ({ note: '', shownName: '', lifetime: '30', ...over });

describe('a link to the shelf', () => {
	it('opens the shelf of the account that made it, and of no other', () => {
		const { db, a, b } = testDb();
		const hers = createLink(db, a, input({ shownName: ' Kim ' }), NOW);
		const his = createLink(db, b, input(), NOW);
		const opened = readerForLink(db, hers.token, NOW)!;
		expect(sharedAccountOf(opened.reader)).toBe(a.accountId);
		expect(opened.shownName).toBe('Kim');
		const other = readerForLink(db, his.token, NOW)!;
		expect(sharedAccountOf(other.reader)).toBe(b.accountId);
		expect(other.shownName).toBeNull();
		// Nothing else about the link goes along: not the note, not the end.
		expect(Object.keys(opened).sort()).toEqual(['reader', 'shownName']);
	});

	it('has a secret of 256 random bits, of which only the hash is stored', () => {
		const { db, a } = testDb();
		const tokens = Array.from({ length: MAX_LINKS }, () => createLink(db, a, input(), NOW).token);
		expect(new Set(tokens).size).toBe(MAX_LINKS);
		for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const stored = JSON.stringify(db.prepare('SELECT * FROM share_links').all());
		for (const token of tokens) {
			expect(stored).not.toContain(token);
			expect(stored).toContain(createHash('sha256').update(token).digest('hex'));
		}
		// Whoever sees the list, in the page or in a log of it, learns neither.
		const listed = JSON.stringify(listLinks(db, a));
		expect(listed).not.toMatch(/[0-9a-f]{64}/);
		for (const token of tokens) expect(listed).not.toContain(token);
	});

	it.each([
		['7', 7, '2026-12-26'],
		['30', 30, '2027-01-18']
	])('for %s days works on that many days, today included', (lifetime, days, expiresOn) => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input({ lifetime }), NOW);
		expect(listLinks(db, a)[0].expiresOn).toBe(expiresOn);
		const works = Array.from({ length: 40 }, (_, day) => day).filter((day) => readerForLink(db, token, after(day)));
		expect(works).toHaveLength(days);
	});

	it('ends at midnight in Berlin, not in UTC', () => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input({ lifetime: '7' }), NOW);
		expect(readerForLink(db, token, new Date('2026-12-26T22:59:59.999Z'))).not.toBeNull();
		expect(readerForLink(db, token, new Date('2026-12-26T23:00:00.000Z'))).toBeNull();
	});

	it('without an end keeps working', () => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input({ lifetime: 'none' }), NOW);
		expect(listLinks(db, a)[0].expiresOn).toBeNull();
		expect(readerForLink(db, token, new Date('2099-01-01'))).not.toBeNull();
	});

	it('that is wrong, malformed, deleted or expired opens nothing, each in the same way', () => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input(), NOW);
		const gone = createLink(db, a, input(), NOW);
		deleteLink(db, a, gone.id);
		const secretOf = {
			key: createKey(db, a, 'Script', false).secret,
			session: createSession(db, a, NOW),
			hash: createHash('sha256').update(token).digest('hex')
		};
		const wrong = [
			'', ' ', 'x', gone.token, 'A'.repeat(43), token.slice(0, -1), `${token}A`, ` ${token}`, `${token}\n`, `${token}/`, token.toLowerCase(),
			`${token}' OR '1'='1`, 'ü'.repeat(43), 'A'.repeat(100_000), ...Object.values(secretOf)
		];
		for (const one of wrong) expect(readerForLink(db, one, NOW), one.slice(0, 60)).toBeNull();
		expect(readerForLink(db, token, after(31))).toBeNull();
		expect(readerForLink(db, token, NOW)).not.toBeNull();
	});
});

describe('the links of an account', () => {
	it('are listed newest first with what the owner entered, expired ones included', () => {
		const { db, a, b } = testDb();
		createLink(db, a, input({ note: '  New year  ', shownName: 'Kim', lifetime: '7' }), new Date('2026-01-01T12:00:00Z'));
		createLink(db, a, input({ lifetime: 'none' }), NOW);
		createLink(db, b, input({ note: 'Not mine' }), NOW);
		expect(listLinks(db, a)).toEqual([
			{ id: 2, note: null, shownName: null, createdAt: NOW.toISOString(), expiresOn: null },
			{ id: 1, note: 'New year', shownName: 'Kim', createdAt: '2026-01-01T12:00:00.000Z', expiresOn: '2026-01-07' }
		]);
	});

	it('can only be deleted by that account', () => {
		const { db, a, b } = testDb();
		const { id, token } = createLink(db, a, input(), NOW);
		const foreign = expectDomainError(() => deleteLink(db, b, id), 'not_found');
		expect(foreign.message).toBe(expectDomainError(() => deleteLink(db, b, 999), 'not_found').message);
		expect(readerForLink(db, token, NOW)).not.toBeNull();
		deleteLink(db, a, id);
		expect(readerForLink(db, token, NOW)).toBeNull();
		expect(listLinks(db, a)).toEqual([]);
	});

	it('are limited in number, separately for each account; expired ones count until they are deleted', () => {
		const { db, a, b } = testDb();
		for (let made = 0; made < MAX_LINKS; made += 1) createLink(db, a, input({ lifetime: '7' }), new Date('2020-01-01'));
		expect(expectDomainError(() => createLink(db, a, input(), NOW), 'conflict').message).toContain(String(MAX_LINKS));
		expect(() => createLink(db, b, input(), NOW)).not.toThrow();
		deleteLink(db, a, listLinks(db, a)[0].id);
		expect(() => createLink(db, a, input(), NOW)).not.toThrow();
	});

	it('take a note of 60 and a name of 40 characters, and only the offered times', () => {
		const { db, a } = testDb();
		createLink(db, a, input({ note: 'n'.repeat(60), shownName: 'k'.repeat(40) }), NOW);
		expectDomainError(() => createLink(db, a, input({ note: 'n'.repeat(61) }), NOW), 'invalid', 'note');
		expectDomainError(() => createLink(db, a, input({ shownName: 'k'.repeat(41) }), NOW), 'invalid', 'shownName');
		for (const lifetime of [undefined, null, '', '31', 30, 'forever', 'custom']) {
			expectDomainError(() => createLink(db, a, input({ lifetime }), NOW), 'invalid', 'lifetime');
		}
		expect(listLinks(db, a)).toHaveLength(1);
	});

	it('treat a name that nobody can see as no name', () => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input({ note: '\u200b', shownName: ' \u200b\u2060 ' }), NOW);
		expect(readerForLink(db, token, NOW)!.shownName).toBeNull();
		expect(listLinks(db, a)[0].note).toBeNull();
	});

	it('are not in the export, neither secret nor hash nor note', () => {
		const { db, a } = testDb();
		const { token } = createLink(db, a, input({ note: 'LinkNote', shownName: 'LinkName' }), NOW);
		const text = JSON.stringify(exportAccount(db, a));
		for (const secret of [token, createHash('sha256').update(token).digest('hex'), 'LinkNote', 'LinkName', 'share_links']) {
			expect(text).not.toContain(secret);
		}
	});
});

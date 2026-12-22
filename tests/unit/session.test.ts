import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	accountFor,
	accountForSession,
	createSession,
	deleteSession,
	SESSION_LIFETIME_MS,
	sessionCookieName,
	sessionCookieOptions
} from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

const DAY = 24 * 60 * 60 * 1000;
const start = new Date('2026-12-18T12:00:00.000Z');
const after = (ms: number) => new Date(start.getTime() + ms);

describe('accountFor', () => {
	it('returns the same id for the same (issuer, sub)', () => {
		const { db } = testDb();
		const first = accountFor(db, 'https://id.example.org', 'user-1');
		expect(accountFor(db, 'https://id.example.org', 'user-1')).toEqual(first);
	});

	it('returns a different id for the same sub with another issuer', () => {
		const { db } = testDb();
		const first = accountFor(db, 'https://id.example.org', 'user-1');
		const second = accountFor(db, 'https://other-provider.example.org', 'user-1');
		expect(second).not.toEqual(first);
	});

	it('returns a different id for another sub with the same issuer', () => {
		const { db } = testDb();
		expect(accountFor(db, 'https://id.example.org', 'user-1')).not.toEqual(
			accountFor(db, 'https://id.example.org', 'user-2')
		);
	});

	it('creates the account exactly once', () => {
		const { db } = testDb();
		const before = db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number };
		accountFor(db, 'https://id.example.org', 'user-1');
		accountFor(db, 'https://id.example.org', 'user-1');
		const after = db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number };
		expect(after.n).toBe(before.n + 1);
	});

	it('returns the owner of an existing account', () => {
		const { db, a } = testDb();
		expect(accountFor(db, 'https://id.test', 'account-a')).toEqual(a);
	});
});

describe('Sessions', () => {
	it('returns 32 random bytes as base64url and a new token on every call', () => {
		const { db, a } = testDb();
		const first = createSession(db, a, start);
		const second = createSession(db, a, start);
		expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(Buffer.from(first, 'base64url')).toHaveLength(32);
		expect(second).not.toBe(first);
	});

	it('deletes expired sessions of all accounts when creating a session', () => {
		const { db, a, b } = testDb();
		const hashes = () =>
			(db.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[])
				.map((row) => row.token_hash)
				.sort();
		const hash = (token: string) => createHash('sha256').update(token).digest('hex');

		const first = createSession(db, a, start); // expires after 30 days
		const second = createSession(db, b, after(10 * DAY)); // expires after 40 days
		expect(hashes()).toEqual([hash(first), hash(second)].sort());

		const third = createSession(db, b, after(35 * DAY));
		expect(hashes()).toEqual([hash(second), hash(third)].sort());

		// Exactly at its expiry time a session already counts as expired.
		const fourth = createSession(db, a, after(40 * DAY));
		expect(hashes()).toEqual([hash(third), hash(fourth)].sort());
	});

	it('maps the token to the account', () => {
		const { db, a, b } = testDb();
		const tokenA = createSession(db, a, start);
		const tokenB = createSession(db, b, start);
		expect(accountForSession(db, tokenA, start)).toEqual(a);
		expect(accountForSession(db, tokenB, start)).toEqual(b);
	});

	it('is still valid after 29 days and no longer after 30 days', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		expect(accountForSession(db, token, after(29 * DAY))).toEqual(a);
		expect(accountForSession(db, token, after(30 * DAY - 1))).toEqual(a);
		expect(accountForSession(db, token, after(30 * DAY))).toBeNull();
		expect(accountForSession(db, token, after(31 * DAY))).toBeNull();
	});

	it('has a lifetime of 30 days', () => {
		expect(SESSION_LIFETIME_MS).toBe(30 * DAY);
	});

	it('is no longer valid after deleteSession, other sessions remain', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		const other = createSession(db, a, start);
		deleteSession(db, token);
		expect(accountForSession(db, token, start)).toBeNull();
		expect(accountForSession(db, other, start)).toEqual(a);
	});

	it('deleteSession ignores unknown tokens', () => {
		const { db } = testDb();
		expect(() => deleteSession(db, 'does-not-exist')).not.toThrow();
	});

	it('does not know unknown, empty and altered tokens', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		expect(accountForSession(db, 'does-not-exist', start)).toBeNull();
		expect(accountForSession(db, '', start)).toBeNull();
		expect(accountForSession(db, token + 'A', start)).toBeNull();
		expect(accountForSession(db, token.slice(0, -1), start)).toBeNull();
	});

	it('stores only the SHA-256 of the token, never the plain text', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		const rows = db.prepare('SELECT * FROM sessions').all() as Record<string, unknown>[];
		expect(rows).toHaveLength(1);
		expect(rows[0].token_hash).toBe(createHash('sha256').update(token).digest('hex'));
		expect(rows[0].account_id).toBe(a.accountId);
		expect(rows[0].expires_at).toBe(after(30 * DAY).toISOString());
		expect(JSON.stringify(rows)).not.toContain(token);
	});

	it('disappears together with the account', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		db.prepare('DELETE FROM accounts WHERE id = ?').run(a.accountId);
		expect(accountForSession(db, token, start)).toBeNull();
	});
});

describe('sessionCookieOptions', () => {
	const env = {
		DATA_DIR: '/data',
		BACKUP_DIR: '/backup',
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
		SESSION_SECRET: 'x'.repeat(32)
	};

	it('names the cookie __Host-brb_session with https, otherwise brb_session', () => {
		expect(sessionCookieName(loadConfig({ ...env, ORIGIN: 'https://games.example.org' }))).toBe(
			'__Host-brb_session'
		);
		expect(sessionCookieName(loadConfig({ ...env, ORIGIN: 'http://localhost:5173' }))).toBe(
			'brb_session'
		);
	});

	it('meets the rules for __Host-: Secure, path / and no Domain attribute', () => {
		const options = sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'https://games.example.org' }));
		expect(options.secure).toBe(true);
		expect(options.path).toBe('/');
		expect(options).not.toHaveProperty('domain');
	});

	it('sets HttpOnly, SameSite=Lax, path / and 30 days', () => {
		const options = sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'https://games.example.org' }));
		expect(options).toMatchObject({
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 30 * 24 * 60 * 60
		});
	});

	it('sets Secure with https and otherwise not', () => {
		expect(sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'https://games.example.org' })).secure).toBe(
			true
		);
		expect(sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'http://localhost:5173' })).secure).toBe(
			false
		);
	});
});

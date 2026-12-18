import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	accountFor,
	accountForSession,
	createSession,
	deleteSession,
	SESSION_LIFETIME_MS,
	sessionCookieOptions
} from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

const DAY = 24 * 60 * 60 * 1000;
const start = new Date('2026-12-18T12:00:00.000Z');
const after = (ms: number) => new Date(start.getTime() + ms);

describe('accountFor', () => {
	it('liefert für gleiches (issuer, sub) dieselbe ID', () => {
		const { db } = testDb();
		const first = accountFor(db, 'https://id.example.org', 'nutzer-1');
		expect(accountFor(db, 'https://id.example.org', 'nutzer-1')).toBe(first);
	});

	it('liefert für gleichen sub bei anderem Issuer eine andere ID', () => {
		const { db } = testDb();
		const first = accountFor(db, 'https://id.example.org', 'nutzer-1');
		const second = accountFor(db, 'https://anderer-anbieter.example.org', 'nutzer-1');
		expect(second).not.toBe(first);
	});

	it('liefert für anderen sub beim selben Issuer eine andere ID', () => {
		const { db } = testDb();
		expect(accountFor(db, 'https://id.example.org', 'nutzer-1')).not.toBe(
			accountFor(db, 'https://id.example.org', 'nutzer-2')
		);
	});

	it('legt das Konto genau einmal an', () => {
		const { db } = testDb();
		const before = db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number };
		accountFor(db, 'https://id.example.org', 'nutzer-1');
		accountFor(db, 'https://id.example.org', 'nutzer-1');
		const after = db.prepare('SELECT count(*) AS n FROM accounts').get() as { n: number };
		expect(after.n).toBe(before.n + 1);
	});

	it('liefert die ID eines vorhandenen Kontos', () => {
		const { db, a } = testDb();
		expect(accountFor(db, 'https://id.test', 'konto-a')).toBe(a);
	});
});

describe('Sitzungen', () => {
	it('liefert 32 Zufallsbytes als base64url und bei jedem Aufruf ein neues Token', () => {
		const { db, a } = testDb();
		const first = createSession(db, a, start);
		const second = createSession(db, a, start);
		expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(Buffer.from(first, 'base64url')).toHaveLength(32);
		expect(second).not.toBe(first);
	});

	it('ordnet das Token dem Konto zu', () => {
		const { db, a, b } = testDb();
		const tokenA = createSession(db, a, start);
		const tokenB = createSession(db, b, start);
		expect(accountForSession(db, tokenA, start)).toBe(a);
		expect(accountForSession(db, tokenB, start)).toBe(b);
	});

	it('gilt nach 29 Tagen noch und nach 30 Tagen nicht mehr', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		expect(accountForSession(db, token, after(29 * DAY))).toBe(a);
		expect(accountForSession(db, token, after(30 * DAY - 1))).toBe(a);
		expect(accountForSession(db, token, after(30 * DAY))).toBeNull();
		expect(accountForSession(db, token, after(31 * DAY))).toBeNull();
	});

	it('hat eine Lebensdauer von 30 Tagen', () => {
		expect(SESSION_LIFETIME_MS).toBe(30 * DAY);
	});

	it('gilt nach deleteSession nicht mehr, andere Sitzungen bleiben', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		const other = createSession(db, a, start);
		deleteSession(db, token);
		expect(accountForSession(db, token, start)).toBeNull();
		expect(accountForSession(db, other, start)).toBe(a);
	});

	it('deleteSession ignoriert unbekannte Token', () => {
		const { db } = testDb();
		expect(() => deleteSession(db, 'gibt-es-nicht')).not.toThrow();
	});

	it('kennt unbekannte, leere und veränderte Token nicht', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		expect(accountForSession(db, 'gibt-es-nicht', start)).toBeNull();
		expect(accountForSession(db, '', start)).toBeNull();
		expect(accountForSession(db, token + 'A', start)).toBeNull();
		expect(accountForSession(db, token.slice(0, -1), start)).toBeNull();
	});

	it('speichert nur den SHA-256 des Tokens, nie den Klartext', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		const rows = db.prepare('SELECT * FROM sessions').all() as Record<string, unknown>[];
		expect(rows).toHaveLength(1);
		expect(rows[0].token_hash).toBe(createHash('sha256').update(token).digest('hex'));
		expect(rows[0].account_id).toBe(a);
		expect(rows[0].expires_at).toBe(after(30 * DAY).toISOString());
		expect(JSON.stringify(rows)).not.toContain(token);
	});

	it('verschwindet mit dem Konto', () => {
		const { db, a } = testDb();
		const token = createSession(db, a, start);
		db.prepare('DELETE FROM accounts WHERE id = ?').run(a);
		expect(accountForSession(db, token, start)).toBeNull();
	});
});

describe('sessionCookieOptions', () => {
	const env = {
		DATA_DIR: '/data',
		BACKUP_DIR: '/backup',
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'geheim',
		SESSION_SECRET: 'x'.repeat(32)
	};

	it('setzt HttpOnly, SameSite=Lax, Pfad / und 30 Tage', () => {
		const options = sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'https://spiele.example.org' }));
		expect(options).toMatchObject({
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 30 * 24 * 60 * 60
		});
	});

	it('setzt Secure bei https und sonst nicht', () => {
		expect(sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'https://spiele.example.org' })).secure).toBe(
			true
		);
		expect(sessionCookieOptions(loadConfig({ ...env, ORIGIN: 'http://localhost:5173' })).secure).toBe(
			false
		);
	});
});

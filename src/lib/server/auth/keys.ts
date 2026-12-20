import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '#lib/server/db.js';
// Relative, because tests/e2e loads this module without Vite, where no `#lib` is resolved.
import { todayInBerlin } from '../../games/dates.js';
import { DomainError } from '../domain/errors.js';

/** Who makes a request to MCP or REST. */
export interface Caller {
	accountId: number;
	readOnly: boolean;
}

export interface ApiKey {
	id: number;
	name: string;
	readOnly: boolean;
	createdAt: string;
	lastUsedAt: string | null;
	/** The last calendar day (Europe/Berlin) on which it works; `null` without an end. */
	expiresOn: string | null;
	rotatedAt: string | null;
	/** Until when the secret before the last rotation works; may be in the past. */
	previousUntil: string | null;
}

/** The key was right once, but has expired or been replaced. Only whoever has the secret learns this. */
export class KeyExpiredError extends Error {
	constructor() {
		super('This key has expired or been replaced. Rotate it or create a new one under “My stuff” → “Connect agent”.');
		this.name = 'KeyExpiredError';
	}
}

const PREFIX = 'brb_';
// 32 bytes are 43 characters in base64url.
const FORMAT = /^brb_[A-Za-z0-9_-]{43}$/;
const LAST_USED_INTERVAL_MS = 60 * 1000;
/** How long the old secret may still work after rotating, so that there is time to enter the new one. */
const OVERLAP_MS = 24 * 60 * 60 * 1000;

const newSecret = () => PREFIX + randomBytes(32).toString('base64url');
const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

const hasExpired = (expiresOn: string | null, now: Date) => expiresOn !== null && expiresOn < todayInBerlin(now);

/** Creates a key. `expiresOn` is the last day on which it works. `secret` exists only here; only the hash is stored. */
export function createKey(
	db: Database,
	accountId: number,
	name: string,
	readOnly: boolean,
	expiresOn: string | null = null
): { id: number; secret: string } {
	const secret = newSecret();
	const { lastInsertRowid } = db
		.prepare('INSERT INTO api_keys (account_id, name, key_hash, read_only, expires_on) VALUES (?, ?, ?, ?, ?)')
		.run(accountId, name, hashSecret(secret), readOnly ? 1 : 0, expiresOn);
	return { id: Number(lastInsertRowid), secret };
}

/** The keys of the account, oldest first. */
export function listKeys(db: Database, accountId: number): ApiKey[] {
	const rows = db
		.prepare(
			`SELECT id, name, read_only AS readOnly, created_at AS createdAt, last_used_at AS lastUsedAt,
			 expires_on AS expiresOn, rotated_at AS rotatedAt, previous_until AS previousUntil
			 FROM api_keys WHERE account_id = ? ORDER BY id`
		)
		.all(accountId) as (Omit<ApiKey, 'readOnly'> & { readOnly: number })[];
	return rows.map((row) => ({ ...row, readOnly: row.readOnly === 1 }));
}

/**
 * Gives a key a new secret and a new end; name and rights stay. With `overlap` the old secret works for another
 * 24 hours, unless the key has already expired. Secrets from before that stop at once. `secret` exists only here.
 */
export function rotateKey(
	db: Database,
	accountId: number,
	id: number,
	{ expiresOn, overlap }: { expiresOn: string | null; overlap: boolean },
	now: Date
): { name: string; secret: string; previousUntil: string } {
	const row = db
		.prepare('SELECT name, expires_on AS expiresOn FROM api_keys WHERE id = ? AND account_id = ?')
		.get(id, accountId) as { name: string; expiresOn: string | null } | undefined;
	if (!row) throw new DomainError('not_found', 'This key doesn’t exist.');
	const secret = newSecret();
	const previousUntil = new Date(
		now.getTime() + (overlap && !hasExpired(row.expiresOn, now) ? OVERLAP_MS : 0)
	).toISOString();
	db.prepare(
		`UPDATE api_keys
		 SET previous_hash = key_hash, previous_until = ?, key_hash = ?, expires_on = ?, rotated_at = ?
		 WHERE id = ? AND account_id = ?`
	).run(previousUntil, hashSecret(secret), expiresOn, now.toISOString(), id, accountId);
	return { name: row.name, secret, previousUntil };
}

/** Revokes a key together with the secret before the last rotation. Unknown keys and those of other accounts give `not_found`. */
export function revokeKey(db: Database, accountId: number, id: number): void {
	const { changes } = db
		.prepare('DELETE FROM api_keys WHERE id = ? AND account_id = ?')
		.run(id, accountId);
	if (changes === 0) throw new DomainError('not_found', 'This key doesn’t exist.');
}

/** Does the token look like a key? Only then is it worth searching the database. */
export function isKey(token: string): boolean {
	return FORMAT.test(token);
}

/**
 * The caller for a key, or `null` if it is unknown or revoked. Throws `KeyExpiredError` if it has expired or its
 * secret has been replaced.
 */
export function callerForKey(db: Database, secret: string, now: Date): Caller | null {
	const row = db
		.prepare(
			`SELECT id, account_id, read_only, expires_on, previous_until, key_hash = @hash AS current
			 FROM api_keys WHERE key_hash = @hash OR previous_hash = @hash`
		)
		.get({ hash: hashSecret(secret) }) as
		| {
				id: number;
				account_id: number;
				read_only: number;
				expires_on: string | null;
				previous_until: string | null;
				current: number;
		  }
		| undefined;
	if (!row) return null;
	const over = row.current ? hasExpired(row.expires_on, now) : (row.previous_until ?? '') <= now.toISOString();
	if (over) throw new KeyExpiredError();
	// Write at most once a minute, not on every request.
	db.prepare(
		`UPDATE api_keys SET last_used_at = ?
		 WHERE id = ? AND account_id = ? AND (last_used_at IS NULL OR last_used_at <= ?)`
	).run(
		now.toISOString(),
		row.id,
		row.account_id,
		new Date(now.getTime() - LAST_USED_INTERVAL_MS).toISOString()
	);
	return { accountId: row.account_id, readOnly: row.read_only === 1 };
}

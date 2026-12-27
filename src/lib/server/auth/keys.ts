import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '#lib/server/db.js';
// Relative, because tests/e2e loads this module without Vite, where no `#lib` is resolved.
import { todayInBerlin } from '../../shared/dates.js';
import { dateSchema } from '../../shared/schemas.js';
import { problem } from '../../texts/problem.js';
import { DomainError, parseInput } from '../domain/errors.js';
import { accountOf, ownerOf, type Owner } from '../scope.js';

/** Who makes a request to MCP or REST. */
export interface Caller {
	owner: Owner;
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
}

/** The key was right once, but has expired or been replaced. Only whoever has the secret learns this. */
export class KeyExpiredError extends Error {
	constructor(message = 'This key has expired or been replaced. Rotate it or create a new one under “My stuff” → “Connect agent”.') {
		super(message);
		this.name = 'KeyExpiredError';
	}
}

/** The key is right, but the sign-in service has to confirm its account again. */
export class KeyUnconfirmedError extends KeyExpiredError {
	constructor() {
		super('This key is paused. Sign in to Boardrobe in the browser once, then it works again.');
		this.name = 'KeyUnconfirmedError';
	}
}

const PREFIX = 'brb_';
// 32 bytes are 43 characters in base64url.
const FORMAT = /^brb_[A-Za-z0-9_-]{43}$/;
const LAST_USED_INTERVAL_MS = 60 * 1000;

const newSecret = () => PREFIX + randomBytes(32).toString('base64url');
const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

const hasExpired = (expiresOn: string | null, now: Date) => expiresOn !== null && expiresOn < todayInBerlin(now);

/**
 * Checks the last day of a key: a calendar day, today (Berlin) or later; `null` for no end. Anything else could give a
 * key that never expires, because days are compared as text. `field` names the field for errors.
 */
export function checkLastDay(expiresOn: string | null, now: Date, field = 'expiresOn'): string | null {
	if (expiresOn === null) return null;
	const day = parseInput(dateSchema, expiresOn, field);
	if (day < todayInBerlin(now)) {
		throw new DomainError('invalid', problem('keyDayOver'), field);
	}
	return day;
}

/** Creates a key. `expiresOn` is the last day on which it works, see `checkLastDay`. `secret` exists only here; only the hash is stored. */
export function createKey(
	db: Database,
	owner: Owner,
	name: string,
	readOnly: boolean,
	expiresOn: string | null = null,
	now: Date = new Date()
): { id: number; secret: string } {
	const lastDay = checkLastDay(expiresOn, now);
	const secret = newSecret();
	const { lastInsertRowid } = db
		.prepare('INSERT INTO api_keys (account_id, name, key_hash, read_only, expires_on) VALUES (?, ?, ?, ?, ?)')
		.run(accountOf(owner), name, hashSecret(secret), readOnly ? 1 : 0, lastDay);
	return { id: Number(lastInsertRowid), secret };
}

/** The keys of the account, oldest first. */
export function listKeys(db: Database, owner: Owner): ApiKey[] {
	const rows = db
		.prepare(
			`SELECT id, name, read_only AS readOnly, created_at AS createdAt, last_used_at AS lastUsedAt,
			 expires_on AS expiresOn, rotated_at AS rotatedAt
			 FROM api_keys WHERE account_id = ? ORDER BY id`
		)
		.all(accountOf(owner)) as (Omit<ApiKey, 'readOnly'> & { readOnly: number })[];
	return rows.map((row) => ({ ...row, readOnly: row.readOnly === 1 }));
}

/**
 * Gives a key a new secret and a new end (see `checkLastDay`); name and rights stay. The old secret stops at once. `secret` exists only
 * here.
 */
export function rotateKey(
	db: Database,
	owner: Owner,
	id: number,
	expiresOn: string | null,
	now: Date
): { name: string; secret: string } {
	const row = db
		.prepare('SELECT name FROM api_keys WHERE id = ? AND account_id = ?')
		.get(id, accountOf(owner)) as { name: string } | undefined;
	if (!row) throw new DomainError('not_found', problem('keyMissing'));
	const lastDay = checkLastDay(expiresOn, now);
	const secret = newSecret();
	db.prepare(
		`UPDATE api_keys
		 SET previous_hash = key_hash, key_hash = ?, expires_on = ?, rotated_at = ?
		 WHERE id = ? AND account_id = ?`
	).run(hashSecret(secret), lastDay, now.toISOString(), id, accountOf(owner));
	return { name: row.name, secret };
}

/** Revokes a key together with the secret before the last rotation. Unknown keys and those of other accounts give `not_found`. */
export function revokeKey(db: Database, owner: Owner, id: number): void {
	const { changes } = db
		.prepare('DELETE FROM api_keys WHERE id = ? AND account_id = ?')
		.run(id, accountOf(owner));
	if (changes === 0) throw new DomainError('not_found', problem('keyMissing'));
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
			`SELECT id, account_id, read_only, expires_on, key_hash = @hash AS current
			 FROM api_keys WHERE key_hash = @hash OR previous_hash = @hash`
		)
		.get({ hash: hashSecret(secret) }) as
		| {
				id: number;
				account_id: number;
				read_only: number;
				expires_on: string | null;
				current: number;
		  }
		| undefined;
	if (!row) return null;
	if (!row.current || hasExpired(row.expires_on, now)) throw new KeyExpiredError();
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
	return { owner: ownerOf(row.account_id), readOnly: row.read_only === 1 };
}

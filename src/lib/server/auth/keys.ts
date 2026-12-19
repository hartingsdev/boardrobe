import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '#lib/server/db.js';
// Relative, because tests/e2e loads this module without Vite, where no `#lib` is resolved.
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
}

const PREFIX = 'brb_';
// 32 bytes are 43 characters in base64url.
const FORMAT = /^brb_[A-Za-z0-9_-]{43}$/;
const LAST_USED_INTERVAL_MS = 60 * 1000;

const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Creates a key. `secret` exists only here; only the hash is stored. */
export function createKey(
	db: Database,
	accountId: number,
	name: string,
	readOnly: boolean
): { id: number; secret: string } {
	const secret = PREFIX + randomBytes(32).toString('base64url');
	const { lastInsertRowid } = db
		.prepare('INSERT INTO api_keys (account_id, name, key_hash, read_only) VALUES (?, ?, ?, ?)')
		.run(accountId, name, hashSecret(secret), readOnly ? 1 : 0);
	return { id: Number(lastInsertRowid), secret };
}

/** The keys of the account, oldest first. */
export function listKeys(db: Database, accountId: number): ApiKey[] {
	const rows = db
		.prepare(
			`SELECT id, name, read_only AS readOnly, created_at AS createdAt, last_used_at AS lastUsedAt
			 FROM api_keys WHERE account_id = ? ORDER BY id`
		)
		.all(accountId) as (Omit<ApiKey, 'readOnly'> & { readOnly: number })[];
	return rows.map((row) => ({ ...row, readOnly: row.readOnly === 1 }));
}

/** Revokes a key. Unknown keys and those of other accounts give `not_found`. */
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

/** The caller for a key, or `null` if it is unknown or revoked. */
export function callerForKey(db: Database, secret: string, now: Date): Caller | null {
	const row = db
		.prepare('SELECT id, account_id, read_only FROM api_keys WHERE key_hash = ?')
		.get(hashSecret(secret)) as { id: number; account_id: number; read_only: number } | undefined;
	if (!row) return null;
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

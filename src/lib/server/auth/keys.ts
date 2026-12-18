import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '#lib/server/db.js';
// Relativ, weil tests/e2e dieses Modul ohne Vite lädt und dort kein `#lib` aufgelöst wird.
import { DomainError } from '../domain/errors.js';

/** Wer eine Anfrage an MCP oder REST stellt. */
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

const PREFIX = 'bsp_';
// 32 Bytes in base64url sind 43 Zeichen.
const FORMAT = /^bsp_[A-Za-z0-9_-]{43}$/;
const LAST_USED_INTERVAL_MS = 60 * 1000;

const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Legt einen Schlüssel an. `secret` gibt es nur hier; gespeichert wird nur der Hash. */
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

/** Die Schlüssel des Kontos, der älteste zuerst. */
export function listKeys(db: Database, accountId: number): ApiKey[] {
	const rows = db
		.prepare(
			`SELECT id, name, read_only AS readOnly, created_at AS createdAt, last_used_at AS lastUsedAt
			 FROM api_keys WHERE account_id = ? ORDER BY id`
		)
		.all(accountId) as (Omit<ApiKey, 'readOnly'> & { readOnly: number })[];
	return rows.map((row) => ({ ...row, readOnly: row.readOnly === 1 }));
}

/** Widerruft einen Schlüssel. Unbekannte Schlüssel und die anderer Konten ergeben `not_found`. */
export function revokeKey(db: Database, accountId: number, id: number): void {
	const { changes } = db
		.prepare('DELETE FROM api_keys WHERE id = ? AND account_id = ?')
		.run(id, accountId);
	if (changes === 0) throw new DomainError('not_found', 'Diesen Schlüssel gibt es nicht.');
}

/** Hat das Token die Form eines Schlüssels? Nur dann lohnt die Suche in der Datenbank. */
export function isKey(token: string): boolean {
	return FORMAT.test(token);
}

/** Der Aufrufer zu einem Schlüssel, oder `null`, wenn er unbekannt oder widerrufen ist. */
export function callerForKey(db: Database, secret: string, now: Date): Caller | null {
	const row = db
		.prepare('SELECT id, account_id, read_only FROM api_keys WHERE key_hash = ?')
		.get(hashSecret(secret)) as { id: number; account_id: number; read_only: number } | undefined;
	if (!row) return null;
	// Höchstens einmal je Minute schreiben, nicht bei jeder Anfrage.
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

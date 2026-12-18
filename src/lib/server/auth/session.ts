import { createHash, randomBytes } from 'node:crypto';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Name des Sitzungscookies; sein Wert ist das Token, in der Datenbank steht nur dessen Hash. Bei
 * https trägt es das Präfix `__Host-`: der Browser nimmt es dann nur mit `Secure`, Pfad `/` und ohne
 * `Domain` an, und eine Nachbar-Domain kann es nicht überschreiben.
 */
export function sessionCookieName(config: Config): string {
	return config.origin.protocol === 'https:' ? '__Host-bs_session' : 'bs_session';
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Die ID des Kontos zu `(issuer, sub)`; das Konto wird beim ersten Mal angelegt. */
export function accountFor(db: Database, issuer: string, sub: string): number {
	const row = db
		.prepare(
			`INSERT INTO accounts (issuer, sub) VALUES (?, ?)
			 ON CONFLICT (issuer, sub) DO UPDATE SET issuer = excluded.issuer
			 RETURNING id`
		)
		.get(issuer, sub) as { id: number };
	return row.id;
}

/**
 * Legt eine Sitzung an und liefert das Token. Jede Sitzung bekommt ein neues Token. Abgelaufene
 * Sitzungen aller Konten werden dabei gelöscht.
 */
export function createSession(db: Database, accountId: number, now: Date): string {
	db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString();
	db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(
		hashToken(token),
		accountId,
		expiresAt
	);
	return token;
}

/** Das Konto der Sitzung, oder `null`, wenn das Token unbekannt oder abgelaufen ist. */
export function accountForSession(db: Database, token: string, now: Date): number | null {
	const row = db
		.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
		.get(hashToken(token), now.toISOString()) as { account_id: number } | undefined;
	return row?.account_id ?? null;
}

export function deleteSession(db: Database, token: string): void {
	db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

/** Cookie-Einstellungen für das Sitzungscookie; `Secure` nur, wenn die App über https läuft. */
export function sessionCookieOptions(config: Config) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: config.origin.protocol === 'https:',
		maxAge: SESSION_LIFETIME_MS / 1000
	};
}

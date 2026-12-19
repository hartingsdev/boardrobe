import { createHash, randomBytes } from 'node:crypto';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Name of the session cookie; its value is the token, the database holds only the token's hash. With
 * https it carries the prefix `__Host-`: the browser then accepts it only with `Secure`, path `/` and
 * without `Domain`, and a neighbouring domain cannot overwrite it.
 */
export function sessionCookieName(config: Config): string {
	return config.origin.protocol === 'https:' ? '__Host-brb_session' : 'brb_session';
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The id of the account for `(issuer, sub)`; the account is created the first time. */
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
 * Creates a session and returns the token. Every session gets a new token. Expired sessions of all
 * accounts are deleted along the way.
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

/** The account of the session, or `null` if the token is unknown or expired. */
export function accountForSession(db: Database, token: string, now: Date): number | null {
	const row = db
		.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
		.get(hashToken(token), now.toISOString()) as { account_id: number } | undefined;
	return row?.account_id ?? null;
}

export function deleteSession(db: Database, token: string): void {
	db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

/** Cookie settings for the session cookie; `Secure` only if the app runs over https. */
export function sessionCookieOptions(config: Config) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: config.origin.protocol === 'https:',
		maxAge: SESSION_LIFETIME_MS / 1000
	};
}

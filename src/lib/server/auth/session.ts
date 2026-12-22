import { createHash, randomBytes } from 'node:crypto';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import type { Language } from '#lib/texts/language.js';
// Relative on purpose, see there.
import { addStartCategories } from '../domain/start-categories.js';
import { accountOf, ownerOf, type Owner } from '../scope.js';
import { newestNotes } from '../../texts/en/whats-new.js';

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

/**
 * The owner of the account for `(issuer, sub)`; the account is created the first time, with a list of categories in
 * `language`. The language itself is not stored: until somebody chooses one, the app follows their browser. The notes of
 * the versions so far count as seen.
 */
export function accountFor(db: Database, issuer: string, sub: string, language: Language = 'en'): Owner {
	const find = db.prepare('SELECT id FROM accounts WHERE issuer = ? AND sub = ?').pluck();
	const known = find.get(issuer, sub) as number | undefined;
	if (known !== undefined) return ownerOf(known);
	return db
		.transaction(() => {
			// Look again with the lock in hand: another request may have created the account in the meantime.
			const created = find.get(issuer, sub) as number | undefined;
			if (created !== undefined) return ownerOf(created);
			const owner = ownerOf(
				Number(db.prepare('INSERT INTO accounts (issuer, sub, news_seen) VALUES (?, ?, ?)').run(issuer, sub, newestNotes).lastInsertRowid)
			);
			addStartCategories(db, owner, language);
			return owner;
		})
		.immediate();
}

/**
 * Creates a session and returns the token. Every session gets a new token. Expired sessions of all
 * accounts are deleted along the way.
 */
export function createSession(db: Database, owner: Owner, now: Date): string {
	db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString();
	db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(
		hashToken(token),
		accountOf(owner),
		expiresAt
	);
	return token;
}

/** The owner of the account of the session, or `null` if the token is unknown or expired. */
export function accountForSession(db: Database, token: string, now: Date): Owner | null {
	const row = db
		.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
		.get(hashToken(token), now.toISOString()) as { account_id: number } | undefined;
	return row ? ownerOf(row.account_id) : null;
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

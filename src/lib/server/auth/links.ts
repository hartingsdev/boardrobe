// Links that show the shelf of an account to whoever has them, without an account of their own. Only the pages of the
// owner create and delete them, never REST or MCP: a key must not be able to make data public.
import { randomBytes } from 'node:crypto';
import type { Database } from '#lib/server/db.js';
// Relative, because tests/e2e loads this module without Vite, where no `#lib` is resolved.
import { todayInBerlin } from '../../shared/dates.js';
import { lastDay } from '../../shared/key-life.js';
import { linkInputSchema } from '../../shared/schemas.js';
import { MAX_LINKS } from '../../shared/share-link.js';
import { problem } from '../../texts/problem.js';
import { DomainError, parseInput } from '../domain/errors.js';
import { accountOf, readerOf, type GrantedReader, type Owner } from '../scope.js';

export interface ShareLink {
	id: number;
	/** Whom it is for; only for the owner. */
	note: string | null;
	/** The name visitors see, if the owner gave one. */
	shownName: string | null;
	createdAt: string;
	/** The last calendar day (Europe/Berlin) on which it works; `null` without an end. */
	expiresOn: string | null;
}

/** What a link that works opens. */
export interface SharedShelf {
	reader: GrantedReader;
	shownName: string | null;
}

// 32 random bytes are 43 characters in base64url.
const FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** Whether a link with this last day is over. The two statements below that delete such links follow the same rule. */
const isOver = (expiresOn: string | null, today: string): boolean => expiresOn !== null && expiresOn < today;

/** Deletes the expired links of the account, along the way whenever its links are listed or one is created. */
function deleteExpired(db: Database, owner: Owner, now: Date): void {
	db.prepare('DELETE FROM share_links WHERE account_id = ? AND expires_on < ?').run(accountOf(owner), todayInBerlin(now));
}

/**
 * Deletes the expired links of everybody, also of people who never come back: when the server starts and before each
 * daily backup. A failure is only reported, so that it holds up neither of them; an expired link opens nothing anyway.
 */
export function cleanUpLinks(db: Database, now = new Date(), log: Pick<Console, 'info' | 'error'> = console): void {
	try {
		const { changes } = db.prepare('DELETE FROM share_links WHERE expires_on < ?').run(todayInBerlin(now));
		if (changes > 0) log.info(`Links: ${changes} expired ${changes === 1 ? 'link' : 'links'} deleted.`);
	} catch (problem) {
		const code = (problem as { code?: string })?.code;
		log.error(`Links: deleting expired ones failed: ${(problem as Error)?.name ?? 'Error'}${code ? ` ${code}` : ''}.`);
	}
}

/** Creates a link from what the form sent (see `linkInputSchema`). */
export function createLink(db: Database, owner: Owner, input: unknown, now: Date): { id: number; token: string } {
	const { note, shownName, lifetime } = parseInput(linkInputSchema, input);
	const token = randomBytes(32).toString('base64url');
	const id = db.transaction(() => {
		deleteExpired(db, owner, now);
		const count = db.prepare('SELECT COUNT(*) FROM share_links WHERE account_id = ?').pluck().get(accountOf(owner)) as number;
		if (count >= MAX_LINKS) throw new DomainError('conflict', problem('linksTooMany', MAX_LINKS));
		const { lastInsertRowid } = db.prepare(
			'INSERT INTO share_links (account_id, token, note, shown_name, created_at, expires_on) VALUES (?, ?, ?, ?, ?, ?)'
		).run(accountOf(owner), token, note, shownName, now.toISOString(), lastDay(lifetime, todayInBerlin(now)));
		return Number(lastInsertRowid);
	}).immediate();
	return { id, token };
}

/** The links of the account that work, newest first. */
export function listLinks(db: Database, owner: Owner, now: Date): ShareLink[] {
	deleteExpired(db, owner, now);
	return db
		.prepare(
			`SELECT id, note, shown_name AS shownName, created_at AS createdAt, expires_on AS expiresOn
			 FROM share_links WHERE account_id = ? ORDER BY id DESC`
		)
		.all(accountOf(owner)) as ShareLink[];
}

/**
 * The same links with the secret in their address. Only for the page on which the owner copies them: never for another
 * page, a log, the export, REST or MCP. tests/unit/links.test.ts knows who uses it.
 */
export function listLinksWithToken(db: Database, owner: Owner, now: Date): (ShareLink & { token: string })[] {
	deleteExpired(db, owner, now);
	return db
		.prepare(
			`SELECT id, token, note, shown_name AS shownName, created_at AS createdAt, expires_on AS expiresOn
			 FROM share_links WHERE account_id = ? ORDER BY id DESC`
		)
		.all(accountOf(owner)) as (ShareLink & { token: string })[];
}

/** Deletes a link; it stops working at once. Unknown links and those of other accounts give `not_found`. */
export function deleteLink(db: Database, owner: Owner, id: number): void {
	const { changes } = db.prepare('DELETE FROM share_links WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
	if (changes === 0) throw new DomainError('not_found', problem('linkMissing'));
}

/**
 * The shelf that a link opens, or `null`. It does not say why not: whether a link is wrong, deleted or expired is
 * nobody’s business but the owner’s. This is the only place that lets a reader in, so every page and every picture
 * below a link has to come through here, on each request. It writes nothing, not even to delete an expired link.
 */
export function readerForLink(db: Database, token: string, now: Date): SharedShelf | null {
	if (!FORMAT.test(token)) return null;
	const row = db
		.prepare('SELECT account_id, shown_name AS shownName, expires_on AS expiresOn FROM share_links WHERE token = ?')
		.get(token) as { account_id: number; shownName: string | null; expiresOn: string | null } | undefined;
	if (!row || isOver(row.expiresOn, todayInBerlin(now))) return null;
	return { reader: readerOf(row.account_id), shownName: row.shownName };
}

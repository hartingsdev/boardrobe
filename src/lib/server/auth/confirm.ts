// Sessions last 30 days and keys may have no end, so the sign-in service has to be asked whether the account may still
// be used. With the refresh token of the last sign-in this works with any provider: one that disables an account refuses
// its refresh tokens.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readerForLink, type SharedShelf } from '#lib/server/auth/links.js';
import { refreshAccess } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { accountOf, sharedAccountOf, type Owner } from '../scope.js';

/** How long an answer of the provider counts. */
export const CHECK_INTERVAL_MS = 15 * 60 * 1000;
/** After a request without an answer, the next one waits, so that not every request waits for the provider. */
export const CHECK_RETRY_MS = 60 * 1000;

const keyOf = (config: Config) => createHash('sha256').update(`refresh-token:${config.sessionSecret}`).digest();

function seal(config: Config, token: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', keyOf(config), iv);
	const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url');
}

/** `null` if it cannot be read, for example after `SESSION_SECRET` has changed. */
function open(config: Config, value: string): string | null {
	try {
		const bytes = Buffer.from(value, 'base64url');
		const decipher = createDecipheriv('aes-256-gcm', keyOf(config), bytes.subarray(0, 12), { authTagLength: 16 });
		decipher.setAuthTag(bytes.subarray(12, 28));
		return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
	} catch {
		return null;
	}
}

/**
 * After a sign-in: the account may be used again. Without a refresh token there is nothing to ask with later, and
 * access does not end with the account; the log says so.
 */
export function rememberSignIn(db: Database, config: Config, owner: Owner, refreshToken: string | null, now: Date): void {
	if (refreshToken === null) {
		console.warn('The sign-in service gave no refresh token (scope offline_access): access cannot end with the account.');
	}
	db.prepare('UPDATE accounts SET refresh_token = ?, checked_at = ?, sign_in_needed = 0 WHERE id = ?').run(
		refreshToken === null ? null : seal(config, refreshToken),
		now.toISOString(),
		accountOf(owner)
	);
}

interface State {
	refresh_token: string | null;
	checked_at: string | null;
	sign_in_needed: number;
}

// One request per account at a time: a provider that replaces the refresh token with every use would refuse the second
// one, and that would look like a disabled account.
const running = new WeakMap<Database, Map<number, Promise<boolean>>>();
const unanswered = new WeakMap<Database, Map<number, number>>();

function mapFor<V>(store: WeakMap<Database, Map<number, V>>, db: Database): Map<number, V> {
	let map = store.get(db);
	if (!map) store.set(db, (map = new Map()));
	return map;
}

/** How often the accounts are asked about that nobody is using at the moment, so that their tokens do not expire. */
export const KEEP_ALIVE_MS = 24 * 60 * 60 * 1000;

/**
 * May this account still be used? Asks the provider if its last answer is older than `CHECK_INTERVAL_MS`. A refusal
 * ends all sessions and stops the keys until the next sign-in. If the provider does not answer, access stays.
 */
export function isConfirmed(db: Database, config: Config, owner: Owner, now: Date): Promise<boolean> {
	return confirmed(db, config, accountOf(owner), now);
}

/** The shelf that a link opens, or `null` if the link does not work or the account of its owner may not be used. */
export async function openShelf(db: Database, config: Config, token: string, now: Date): Promise<SharedShelf | null> {
	const shelf = readerForLink(db, token, now);
	return shelf && (await confirmed(db, config, sharedAccountOf(shelf.reader), now)) ? shelf : null;
}

/**
 * Asks about every account that has not been asked about for `KEEP_ALIVE_MS`. A provider lets a refresh token expire
 * that is not used, and then the keys and links of somebody who was merely away would stop.
 */
export async function confirmAll(db: Database, config: Config, now: Date): Promise<void> {
	const before = new Date(now.getTime() - KEEP_ALIVE_MS).toISOString();
	const ids = db
		.prepare('SELECT id FROM accounts WHERE refresh_token IS NOT NULL AND checked_at <= ?')
		.pluck()
		.all(before) as number[];
	// One after the other: nobody is waiting, and the provider need not answer all at once.
	for (const id of ids) await confirmed(db, config, id, now);
}

/** Runs `confirmAll` when the server starts and then every hour; each account is due once a day. */
export function startAccountChecks(db: Database, config: Config): void {
	const run = () =>
		void confirmAll(db, config, new Date()).catch((error: Error) => console.error('Checking the accounts failed:', error.name));
	run();
	setInterval(run, 60 * 60 * 1000).unref();
}

async function confirmed(db: Database, config: Config, id: number, now: Date): Promise<boolean> {
	const state = db.prepare('SELECT refresh_token, checked_at, sign_in_needed FROM accounts WHERE id = ?').get(id) as
		| State
		| undefined;
	if (!state || state.sign_in_needed) return false;
	const { refresh_token: sealed, checked_at: checked } = state;
	if (sealed === null) return true;
	if (checked !== null && now.getTime() - Date.parse(checked) < CHECK_INTERVAL_MS) return true;
	const failed = mapFor(unanswered, db).get(id);
	if (failed !== undefined && now.getTime() - failed < CHECK_RETRY_MS) return true;

	const pending = mapFor(running, db);
	let answer = pending.get(id);
	if (!answer) {
		answer = ask(db, config, id, sealed, now).finally(() => pending.delete(id));
		pending.set(id, answer);
	}
	return answer;
}

async function ask(db: Database, config: Config, id: number, sealed: string, now: Date): Promise<boolean> {
	const token = open(config, sealed);
	const result = token === null ? 'refused' : await refreshAccess(config, token);
	if (result === 'unanswered') {
		mapFor(unanswered, db).set(id, now.getTime());
		return true;
	}
	mapFor(unanswered, db).delete(id);
	// Both statements only if the token is still the one that was asked about: a sign-in in the meantime counts.
	if (result === 'refused') {
		return !db.transaction(() => {
			const { changes } = db
				.prepare('UPDATE accounts SET refresh_token = NULL, sign_in_needed = 1 WHERE id = ? AND refresh_token = ?')
				.run(id, sealed);
			if (changes > 0) db.prepare('DELETE FROM sessions WHERE account_id = ?').run(id);
			return changes > 0;
		})();
	}
	db.prepare('UPDATE accounts SET refresh_token = ?, checked_at = ? WHERE id = ? AND refresh_token = ?').run(
		result.refreshToken === null ? sealed : seal(config, result.refreshToken),
		now.toISOString(),
		id,
		sealed
	);
	return true;
}

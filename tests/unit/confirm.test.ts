import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticateBearer } from '#lib/server/auth/bearer.js';
import { CHECK_INTERVAL_MS, isConfirmed, rememberSignIn } from '#lib/server/auth/confirm.js';
import { createKey, KeyUnconfirmedError } from '#lib/server/auth/keys.js';
import { finishLogin, startLogin } from '#lib/server/auth/oidc.js';
import { accountFor, accountForSession, createSession } from '#lib/server/auth/session.js';
import { loadConfig, type Config } from '#lib/server/config.js';
import { accountOf } from '#lib/server/scope.js';
import { testDb } from '../support/db';
import { loginAtProvider, startOidc, testClient, type TestOidc } from '../support/oidc';
import { app } from '../support/ports';

let oidc: TestOidc;
let config: Config;
const configFor = (issuer: string) =>
	loadConfig({
		ORIGIN: app,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: issuer,
		OIDC_CLIENT_ID: testClient.clientId,
		OIDC_CLIENT_SECRET: testClient.clientSecret,
		SESSION_SECRET: 'x'.repeat(32)
	});
beforeAll(async () => {
	oidc = await startOidc(0, ['anna', 'ben']);
	config = configFor(oidc.issuer);
});
afterAll(() => oidc.stop());
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

const now = new Date();
const later = (steps: number) => new Date(now.getTime() + steps * CHECK_INTERVAL_MS);

/** Signs `user` in as the callback does: an account with a session and a key. */
async function signedIn(user: string) {
	const { db } = testDb();
	const { url, cookie } = await startLogin(config, '/games', { forceLogin: false }, now);
	const identity = await finishLogin(config, await loginAtProvider(url, user), cookie, now);
	expect(identity.refreshToken).toBeTruthy();
	const owner = accountFor(db, identity.issuer, identity.sub);
	rememberSignIn(db, config, owner, identity.refreshToken, now);
	const session = createSession(db, owner, now);
	const { secret } = createKey(db, owner, 'script', false);
	const stored = () => db.prepare('SELECT refresh_token FROM accounts WHERE id = ?').pluck().get(accountOf(owner)) as string | null;
	expect(stored()).not.toContain(identity.refreshToken);
	return { db, owner, session, secret, stored };
}

describe('access ends with the account at the provider', () => {
	it('stays while the provider agrees, also when it is asked again and again', async () => {
		const { db, owner, stored } = await signedIn('anna');
		const first = stored();
		expect(await isConfirmed(db, config, owner, later(1))).toBe(true);
		expect(stored()).not.toBe(first);
		expect(await isConfirmed(db, config, owner, later(2))).toBe(true);
	});

	it('asks once for requests that come together', async () => {
		const { db, owner } = await signedIn('anna');
		const answers = await Promise.all([1, 2, 3].map(() => isConfirmed(db, config, owner, later(1))));
		expect(answers).toEqual([true, true, true]);
		expect(await isConfirmed(db, config, owner, later(2))).toBe(true);
	});

	it('ends sessions and keys once the account is disabled, until the next sign-in', async () => {
		const { db, owner, session, secret } = await signedIn('ben');
		oidc.disable('ben');
		expect(await isConfirmed(db, config, owner, later(0.5))).toBe(true);
		expect(await isConfirmed(db, config, owner, later(1))).toBe(false);
		expect(accountForSession(db, session, later(1))).toBeNull();
		await expect(authenticateBearer(db, config, `Bearer ${secret}`)).rejects.toThrow(KeyUnconfirmedError);
		rememberSignIn(db, config, owner, null, later(1));
		expect(await authenticateBearer(db, config, `Bearer ${secret}`)).toMatchObject({ readOnly: false });
	});

	it('stays while the provider does not answer', async () => {
		const { db, owner } = await signedIn('anna');
		const elsewhere = configFor('http://127.0.0.1:9');
		expect(await isConfirmed(db, elsewhere, owner, later(1))).toBe(true);
	});
});

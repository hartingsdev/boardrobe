import { createHash, createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticateBearer } from '#lib/server/auth/bearer.js';
import { createKey, listKeys, revokeKey } from '#lib/server/auth/keys.js';
import { finishLogin, ProviderError, startLogin } from '#lib/server/auth/oidc.js';
import { accountFor } from '#lib/server/auth/session.js';
import { loadConfig, type Config } from '#lib/server/config.js';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';
import { loginAtProvider, startOidc, testClient, tokensFor, type TestOidc } from '../support/oidc';

function configFor(issuer: string, overrides: Record<string, string> = {}): Config {
	return loadConfig({
		ORIGIN: 'http://127.0.0.1:4173',
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: issuer,
		OIDC_CLIENT_ID: testClient.clientId,
		OIDC_CLIENT_SECRET: testClient.clientSecret,
		SESSION_SECRET: 'secret-only-for-tests-0123456789abcdef',
		...overrides
	});
}

// Port 1 never answers: keys must not need the provider.
const offline = configFor('http://127.0.0.1:1');

let fixture: ReturnType<typeof testDb>;
beforeEach(() => {
	fixture = testDb();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('Keys', () => {
	it('consists of brb_ and 32 random bytes and belongs to its account', async () => {
		const { db, a, b } = fixture;
		const first = createKey(db, a, 'Script', false);
		const second = createKey(db, b, 'Read', true);
		expect(first.secret).toMatch(/^brb_[A-Za-z0-9_-]{43}$/);
		expect(second.secret).not.toBe(first.secret);
		expect(await authenticateBearer(db, offline, `Bearer ${first.secret}`)).toEqual({
			accountId: a,
			readOnly: false
		});
		expect(await authenticateBearer(db, offline, `bearer ${second.secret}`)).toEqual({
			accountId: b,
			readOnly: true
		});
	});

	it('is in the database only as a hash', () => {
		const { db, a } = fixture;
		const { secret } = createKey(db, a, 'Script', false);
		const row = db.prepare('SELECT * FROM api_keys').get() as { key_hash: string };
		expect(row.key_hash).toBe(createHash('sha256').update(secret).digest('hex'));
		expect(JSON.stringify(row)).not.toContain(secret.slice(4));
	});

	it('lists only the keys of the account, without secret and hash', () => {
		const { db, a, b } = fixture;
		const { id } = createKey(db, a, 'Script', true);
		createKey(db, b, 'Other', false);
		expect(listKeys(db, a)).toEqual([
			{ id, name: 'Script', readOnly: true, createdAt: expect.any(String), lastUsedAt: null }
		]);
	});

	it('is no longer valid after being revoked; other accounts cannot revoke it', async () => {
		const { db, a, b } = fixture;
		const { id, secret } = createKey(db, a, 'Script', false);
		expect(() => revokeKey(db, b, id)).toThrow(
			expect.objectContaining({ name: 'DomainError', code: 'not_found' })
		);
		expect(await authenticateBearer(db, offline, `Bearer ${secret}`)).not.toBeNull();
		revokeKey(db, a, id);
		expect(await authenticateBearer(db, offline, `Bearer ${secret}`)).toBeNull();
		expect(listKeys(db, a)).toEqual([]);
	});

	it('gives not_found when revoking an unknown or already revoked key', () => {
		const { db, a } = fixture;
		expect(() => revokeKey(db, a, 9999)).toThrow(
			expect.objectContaining({
				name: 'DomainError',
				code: 'not_found',
				message: 'This key doesn’t exist.'
			})
		);
		const { id } = createKey(db, a, 'Script', false);
		revokeKey(db, a, id);
		expect(() => revokeKey(db, a, id)).toThrow(expect.objectContaining({ code: 'not_found' }));
	});

	it('remembers the last use at most once a minute', async () => {
		const { db, a } = fixture;
		const { secret } = createKey(db, a, 'Script', false);
		const useAt = async (time: string) => {
			vi.useFakeTimers({ now: new Date(time), toFake: ['Date'] });
			await authenticateBearer(db, offline, `Bearer ${secret}`);
			return listKeys(db, a)[0].lastUsedAt;
		};
		expect(await useAt('2026-12-18T12:00:00.000Z')).toBe('2026-12-18T12:00:00.000Z');
		expect(await useAt('2026-12-18T12:00:59.999Z')).toBe('2026-12-18T12:00:00.000Z');
		expect(await useAt('2026-12-18T12:01:00.000Z')).toBe('2026-12-18T12:01:00.000Z');
	});

	it('gives null if it is unknown', async () => {
		const unknown = `Bearer brb_${'A'.repeat(43)}`;
		expect(await authenticateBearer(fixture.db, offline, unknown)).toBeNull();
	});

	it.each([
		[null],
		[''],
		['Bearer'],
		['Bearer '],
		['Bearer brb_'],
		[`Bearer brb_${'A'.repeat(42)}`],
		[`Bearer brb_${'A'.repeat(44)}`],
		[`Bearer brb_${'A'.repeat(42)}!`],
		[`Basic brb_${'A'.repeat(43)}`],
		['Bearer not-a-jwt'],
		['Bearer a.b.c'],
		['Bearer a.b.c d'],
		['Bearer ..'],
		['Bearer bnVsbA.bnVsbA.bnVsbA']
	])('rejects %j without asking database or provider', async (header) => {
		const prepare = vi.spyOn(fixture.db, 'prepare');
		expect(await authenticateBearer(fixture.db, offline, header)).toBeNull();
		expect(prepare).not.toHaveBeenCalled();
	});
});

describe('Access tokens of the test service', () => {
	let oidc: TestOidc;
	let other: TestOidc;
	beforeAll(async () => {
		oidc = await startOidc(0, ['anna', 'ben']);
		other = await startOidc(0, ['anna'], { accessTokenAudience: 'other-service' });
	});
	afterAll(async () => {
		await oidc.stop();
		await other.stop();
	});

	it('give the same account as the web sign-in', async () => {
		const { db } = fixture;
		const config = configFor(oidc.issuer);
		const attempt = await startLogin(config, '/games', { forceLogin: false }, new Date());
		const callback = await loginAtProvider(attempt.url, 'anna');
		const identity = await finishLogin(config, callback, attempt.cookie, new Date());
		const web = accountFor(db, identity.issuer, identity.sub);

		const anna = await tokensFor(oidc.issuer, 'anna');
		expect(await authenticateBearer(db, config, `Bearer ${anna.accessToken}`)).toEqual({
			accountId: web,
			readOnly: false
		});
		const ben = await tokensFor(oidc.issuer, 'ben');
		const caller = await authenticateBearer(db, config, `Bearer ${ben.accessToken}`);
		expect(caller).not.toBeNull();
		expect(caller!.accountId).not.toBe(web);
	});

	it('are valid only for the registered audiences', async () => {
		const { accessToken } = await tokensFor(other.issuer, 'anna');
		const header = `Bearer ${accessToken}`;
		expect(await authenticateBearer(fixture.db, configFor(other.issuer), header)).toBeNull();
		const listed = configFor(other.issuer, { MCP_AUDIENCES: 'x, other-service' });
		expect(await authenticateBearer(fixture.db, listed, header)).not.toBeNull();
	});

	it('cannot be replaced by the ID token if they have an audience of their own', async () => {
		const { accessToken, idToken } = await tokensFor(other.issuer, 'anna');
		const config = configFor(other.issuer, { MCP_AUDIENCES: 'other-service' });
		expect(await authenticateBearer(fixture.db, config, `Bearer ${accessToken}`)).not.toBeNull();
		expect(await authenticateBearer(fixture.db, config, `Bearer ${idToken}`)).toBeNull();
	});

	it('known limit: with the same audience, an ID token without at_hash cannot be recognised', async () => {
		const { idToken } = await tokensFor(oidc.issuer, 'anna');
		const config = configFor(oidc.issuer);
		expect(await authenticateBearer(fixture.db, config, `Bearer ${idToken}`)).not.toBeNull();
	});
});

describe('JWT check', () => {
	let fake: FakeOidc;
	let config: Config;
	beforeEach(async () => {
		fake = await startFakeOidc();
		config = configFor(fake.issuer);
	});
	afterEach(() => fake.stop());

	const seconds = () => Math.floor(Date.now() / 1000);
	const claims = (changes: Record<string, unknown> = {}) => ({
		iss: fake.issuer,
		sub: 'anna',
		aud: testClient.clientId,
		iat: seconds(),
		exp: seconds() + 300,
		...changes
	});
	const check = (token: string) => authenticateBearer(fixture.db, config, `Bearer ${token}`);
	const accounts = () =>
		fixture.db.prepare("SELECT issuer, sub FROM accounts WHERE issuer <> 'https://id.test'").all();

	it('accepts a valid token and keeps the account under the issuer from discovery', async () => {
		expect(await check(fake.idToken(claims()))).toEqual({
			accountId: expect.any(Number),
			readOnly: false
		});
		// Not `config.oidcIssuer.href`: that would end in a slash here.
		expect(accounts()).toEqual([{ issuer: fake.issuer, sub: 'anna' }]);
	});

	it('accepts a token marked as an access token, also with several audiences', async () => {
		const token = fake.idToken(claims({ aud: ['x', testClient.clientId] }), 'listed', {
			typ: 'at+jwt'
		});
		expect(await check(token)).not.toBeNull();
	});

	it('also accepts the address of the MCP access as the audience by default', async () => {
		const token = fake.idToken(claims({ aud: 'http://127.0.0.1:4173/mcp' }), 'listed', {
			typ: 'at+jwt'
		});
		expect(await check(token)).not.toBeNull();
		// With a list of one's own, only that list applies.
		config = configFor(fake.issuer, { MCP_AUDIENCES: testClient.clientId });
		expect(await check(token)).toBeNull();
	});

	it.each<[string, () => Record<string, unknown>]>([
		['wrong issuer', () => ({ iss: 'https://evil.example' })],
		['issuer with an extra slash', () => ({ iss: `${fake.issuer}/` })],
		['without issuer', () => ({ iss: undefined })],
		['wrong audience', () => ({ aud: 'other-service' })],
		['without audience', () => ({ aud: undefined })],
		['expired', () => ({ exp: seconds() - 35 })],
		['without expiry', () => ({ exp: undefined })],
		['not yet valid', () => ({ nbf: seconds() + 60 })],
		['without sub', () => ({ sub: undefined })],
		['with an empty sub', () => ({ sub: '' })],
		['with sub as a number', () => ({ sub: 7 })],
		['ID token with at_hash', () => ({ at_hash: 'abc' })]
	])('rejects: %s', async (_name, changes) => {
		expect(await check(fake.idToken(claims(changes())))).toBeNull();
		expect(accounts()).toEqual([]);
	});

	it('tolerates clocks that differ by up to 30 seconds', async () => {
		expect(await check(fake.idToken(claims({ exp: seconds() - 20 })))).not.toBeNull();
	});

	it('rejects foreign signatures and unknown keys', async () => {
		expect(await check(fake.idToken(claims(), 'unlisted'))).toBeNull();
		expect(await check(fake.idToken(claims(), 'unlisted', { kid: 'unknown' }))).toBeNull();
	});

	it('rejects tokens that are marked as something else', async () => {
		expect(await check(fake.idToken(claims(), 'listed', { typ: 'logout+jwt' }))).toBeNull();
	});

	it('rejects alg none and symmetric algorithms without asking the provider', async () => {
		const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
		const none = `${encode({ alg: 'none' })}.${encode(claims())}.`;
		const input = `${encode({ alg: 'HS256', kid: 'listed' })}.${encode(claims())}`;
		const mac = createHmac('sha256', testClient.clientSecret).update(input).digest('base64url');
		expect(await check(none)).toBeNull();
		expect(await check(`${input}.${mac}`)).toBeNull();
		expect(fake.requests).toEqual([]);
	});

	it('loads the provider’s discovery document and keys only once', async () => {
		await check(fake.idToken(claims()));
		await check(fake.idToken(claims({ sub: 'ben' })));
		expect(fake.requests).toEqual(['/.well-known/openid-configuration', '/jwks']);
	});

	it('reports ProviderError if the JWKS does not load, and recovers afterwards', async () => {
		fake.jwksStatus = 500;
		await expect(check(fake.idToken(claims()))).rejects.toBeInstanceOf(ProviderError);
		fake.jwksStatus = 200;
		expect(await check(fake.idToken(claims()))).not.toBeNull();
	});

	it('reports ProviderError if the provider cannot be reached; keys remain valid', async () => {
		const token = fake.idToken(claims());
		await fake.stop();
		await expect(check(token)).rejects.toBeInstanceOf(ProviderError);
		const { secret } = createKey(fixture.db, fixture.a, 'Script', false);
		expect(await check(secret)).toEqual({ accountId: fixture.a, readOnly: false });
	});
});

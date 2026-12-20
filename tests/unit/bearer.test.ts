import { createHash, createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticateBearer } from '#lib/server/auth/bearer.js';
import { createKey, KeyExpiredError, listKeys, revokeKey, rotateKey } from '#lib/server/auth/keys.js';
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
			{
				id,
				name: 'Script',
				readOnly: true,
				createdAt: expect.any(String),
				lastUsedAt: null,
				expiresOn: null,
				rotatedAt: null,
				previousUntil: null
			}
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

describe('Keys that expire and are rotated', () => {
	/** What a request with this secret gets at this point in time. */
	const at = async (time: string, secret: string) => {
		vi.useFakeTimers({ now: new Date(time), toFake: ['Date'] });
		return authenticateBearer(fixture.db, offline, `Bearer ${secret}`).catch((problem: unknown) => problem);
	};
	const expired = expect.any(KeyExpiredError);

	it.each([
		['winter', '2026-12-20', '2026-12-20T22:59:59.999Z', '2026-12-20T23:00:00.000Z'],
		['summer', '2026-07-01', '2026-07-01T21:59:59.999Z', '2026-07-01T22:00:00.000Z'],
		['the day the clocks go back', '2026-10-25', '2026-10-25T22:59:59.999Z', '2026-10-25T23:00:00.000Z']
	])('works through the whole last day in Berlin: %s', async (_name, lastDay, before, after) => {
		const { db, a } = fixture;
		const { secret } = createKey(db, a, 'Script', true, lastDay);
		expect(await at(before, secret)).toEqual({ accountId: a, readOnly: true });
		expect(await at(after, secret)).toEqual(expired);
		expect(listKeys(db, a)).toMatchObject([{ expiresOn: lastDay, lastUsedAt: before }]);
	});

	it('rotating keeps name and rights, and the old secret works for another 24 hours', async () => {
		const { db, a } = fixture;
		const { id, secret } = createKey(db, a, 'Script', true);
		const now = new Date('2026-12-20T12:00:00.000Z');
		const fresh = rotateKey(db, a, id, { expiresOn: '2027-03-20', overlap: true }, now);
		expect(fresh).toEqual({
			name: 'Script',
			secret: expect.stringMatching(/^brb_[A-Za-z0-9_-]{43}$/),
			previousUntil: '2026-12-21T12:00:00.000Z'
		});
		expect(fresh.secret).not.toBe(secret);
		const caller = { accountId: a, readOnly: true };
		for (const each of [secret, fresh.secret]) expect(await at('2026-12-21T11:59:59.999Z', each)).toEqual(caller);
		expect(await at('2026-12-21T12:00:00.000Z', secret)).toEqual(expired);
		expect(await at('2026-12-21T12:00:00.000Z', fresh.secret)).toEqual(caller);
		expect(listKeys(db, a)).toMatchObject([
			{ id, name: 'Script', readOnly: true, expiresOn: '2027-03-20', rotatedAt: now.toISOString() }
		]);
		expect(JSON.stringify(db.prepare('SELECT * FROM api_keys').all())).not.toMatch(
			new RegExp(`${secret.slice(4)}|${fresh.secret.slice(4)}`)
		);
	});

	it('without an overlap, and for an expired key, the old secret stops at once', async () => {
		const { db, a } = fixture;
		const now = new Date('2026-12-20T12:00:00.000Z');
		const valid = createKey(db, a, 'Valid', false);
		rotateKey(db, a, valid.id, { expiresOn: null, overlap: false }, now);
		expect(await at(now.toISOString(), valid.secret)).toEqual(expired);
		const over = createKey(db, a, 'Over', false, '2026-12-19');
		const fresh = rotateKey(db, a, over.id, { expiresOn: null, overlap: true }, now);
		expect(await at(now.toISOString(), over.secret)).toEqual(expired);
		expect(await at(now.toISOString(), fresh.secret)).toEqual({ accountId: a, readOnly: false });
	});

	it('rotating again ends the oldest secret at once, revoking ends all of them', async () => {
		const { db, a } = fixture;
		const now = new Date('2026-12-20T12:00:00.000Z');
		const { id, secret: first } = createKey(db, a, 'Script', false);
		const choice = { expiresOn: null, overlap: true };
		const { secret: second } = rotateKey(db, a, id, choice, now);
		const { secret: third } = rotateKey(db, a, id, choice, now);
		expect(await at(now.toISOString(), first)).toBeNull();
		for (const secret of [second, third]) expect(await at(now.toISOString(), secret)).toMatchObject({ accountId: a });
		revokeKey(db, a, id);
		for (const secret of [second, third]) expect(await at(now.toISOString(), secret)).toBeNull();
	});

	it('keys of other accounts cannot be rotated', async () => {
		const { db, a, b } = fixture;
		const { id, secret } = createKey(db, a, 'Script', false);
		for (const target of [id, 9999]) {
			expect(() => rotateKey(db, b, target, { expiresOn: null, overlap: false }, new Date())).toThrow(
				expect.objectContaining({ name: 'DomainError', code: 'not_found' })
			);
		}
		expect(await authenticateBearer(db, offline, `Bearer ${secret}`)).not.toBeNull();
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

describe('A separate client for AI programs', () => {
	const claudeId = 'boardrobe-claude';
	let web: FakeOidc;
	let claude: FakeOidc;
	let config: Config;
	const withClaude = (webIssuer: string, overrides: Record<string, string> = {}) =>
		configFor(webIssuer, {
			MCP_OIDC_ISSUER: claude.issuer,
			MCP_OIDC_CLIENT_ID: claudeId,
			...overrides
		});
	beforeEach(async () => {
		web = await startFakeOidc();
		claude = await startFakeOidc();
		config = withClaude(web.issuer);
	});
	afterEach(async () => {
		await web.stop();
		await claude.stop();
	});

	const seconds = () => Math.floor(Date.now() / 1000);
	/** A token signed by `signer`, with any issuer and audience. */
	const tokenOf = (signer: FakeOidc, iss: string, aud: string, sub = 'anna') =>
		signer.idToken({ iss, aud, sub, iat: seconds(), exp: seconds() + 300 });
	const check = (token: string) => authenticateBearer(fixture.db, config, `Bearer ${token}`);
	const accounts = () =>
		fixture.db.prepare("SELECT issuer, sub FROM accounts WHERE issuer <> 'https://id.test'").all();

	it('leads to the same account as the web sign-in, per person', async () => {
		const oidc = await startOidc(0, ['anna']);
		try {
			config = withClaude(oidc.issuer);
			const attempt = await startLogin(config, '/games', { forceLogin: false }, new Date());
			const callback = await loginAtProvider(attempt.url, 'anna');
			const identity = await finishLogin(config, callback, attempt.cookie, new Date());
			const accountId = accountFor(fixture.db, identity.issuer, identity.sub);

			expect(await check(tokenOf(claude, claude.issuer, claudeId))).toEqual({
				accountId,
				readOnly: false
			});
			const ben = await check(tokenOf(claude, claude.issuer, claudeId, 'ben'));
			expect(ben!.accountId).not.toBe(accountId);
			expect(accounts()).toEqual([
				{ issuer: oidc.issuer, sub: 'anna' },
				{ issuer: oidc.issuer, sub: 'ben' }
			]);
		} finally {
			await oidc.stop();
		}
	});

	it('also accepts the address of the MCP access as the audience', async () => {
		const token = tokenOf(claude, claude.issuer, 'http://127.0.0.1:4173/mcp');
		expect(await check(token)).not.toBeNull();
	});

	it('accepts tokens of the web client only while MCP_ACCEPT_WEB_CLIENT is true', async () => {
		const token = tokenOf(web, web.issuer, testClient.clientId);
		expect(await check(token)).toBeNull();
		config = withClaude(web.issuer, { MCP_ACCEPT_WEB_CLIENT: 'false' });
		expect(await check(token)).toBeNull();
		expect(accounts()).toEqual([]);

		config = withClaude(web.issuer, { MCP_ACCEPT_WEB_CLIENT: 'true' });
		const before = await check(token);
		expect(before).not.toBeNull();
		expect(await check(tokenOf(claude, claude.issuer, claudeId))).toEqual(before);
	});

	it.each<[string, () => string]>([
		['a third issuer', () => tokenOf(claude, 'https://evil.example', claudeId)],
		['a foreign audience', () => tokenOf(claude, claude.issuer, 'other-service')],
		['the MCP issuer with the web audience', () => tokenOf(claude, claude.issuer, testClient.clientId)],
		['the web issuer with the MCP audience', () => tokenOf(web, web.issuer, claudeId)],
		['the MCP issuer signed by the web issuer', () => tokenOf(web, claude.issuer, claudeId)],
		['the web issuer signed by the MCP issuer', () => tokenOf(claude, web.issuer, testClient.clientId)]
	])('rejects %s, even while both clients are accepted', async (_name, token) => {
		config = withClaude(web.issuer, { MCP_ACCEPT_WEB_CLIENT: 'true' });
		expect(await check(token())).toBeNull();
		expect(accounts()).toEqual([]);
	});

	it('MCP_AUDIENCES applies to the web client only', async () => {
		config = withClaude(web.issuer, { MCP_AUDIENCES: 'own', MCP_ACCEPT_WEB_CLIENT: 'true' });
		expect(await check(tokenOf(web, web.issuer, 'own'))).not.toBeNull();
		expect(await check(tokenOf(claude, claude.issuer, 'own'))).toBeNull();
		expect(await check(tokenOf(claude, claude.issuer, claudeId))).not.toBeNull();
	});

	it('without the variables, its tokens are worth nothing', async () => {
		config = configFor(web.issuer);
		expect(await check(tokenOf(claude, claude.issuer, claudeId))).toBeNull();
	});

	it('reports ProviderError if its issuer cannot be reached', async () => {
		const token = tokenOf(claude, claude.issuer, claudeId);
		await claude.stop();
		await expect(check(token)).rejects.toBeInstanceOf(ProviderError);
	});
});

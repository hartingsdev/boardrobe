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
		SESSION_SECRET: 'geheimnis-nur-fuer-tests-0123456789abcdef',
		...overrides
	});
}

// Port 1 antwortet nie: Schlüssel dürfen den Anbieter nicht brauchen.
const offline = configFor('http://127.0.0.1:1');

let fixture: ReturnType<typeof testDb>;
beforeEach(() => {
	fixture = testDb();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('Schlüssel', () => {
	it('besteht aus bsp_ und 32 zufälligen Bytes und gehört zu seinem Konto', async () => {
		const { db, a, b } = fixture;
		const first = createKey(db, a, 'Skript', false);
		const second = createKey(db, b, 'Lesen', true);
		expect(first.secret).toMatch(/^bsp_[A-Za-z0-9_-]{43}$/);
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

	it('steht nur als Hash in der Datenbank', () => {
		const { db, a } = fixture;
		const { secret } = createKey(db, a, 'Skript', false);
		const row = db.prepare('SELECT * FROM api_keys').get() as { key_hash: string };
		expect(row.key_hash).toBe(createHash('sha256').update(secret).digest('hex'));
		expect(JSON.stringify(row)).not.toContain(secret.slice(4));
	});

	it('listet nur die Schlüssel des Kontos, ohne Geheimnis und Hash', () => {
		const { db, a, b } = fixture;
		const { id } = createKey(db, a, 'Skript', true);
		createKey(db, b, 'Fremd', false);
		expect(listKeys(db, a)).toEqual([
			{ id, name: 'Skript', readOnly: true, createdAt: expect.any(String), lastUsedAt: null }
		]);
	});

	it('gilt nach dem Widerrufen nicht mehr; fremde Konten können ihn nicht widerrufen', async () => {
		const { db, a, b } = fixture;
		const { id, secret } = createKey(db, a, 'Skript', false);
		expect(() => revokeKey(db, b, id)).toThrow(
			expect.objectContaining({ name: 'DomainError', code: 'not_found' })
		);
		expect(await authenticateBearer(db, offline, `Bearer ${secret}`)).not.toBeNull();
		revokeKey(db, a, id);
		expect(await authenticateBearer(db, offline, `Bearer ${secret}`)).toBeNull();
		expect(listKeys(db, a)).toEqual([]);
	});

	it('ergibt beim Widerrufen eines unbekannten oder schon widerrufenen Schlüssels not_found', () => {
		const { db, a } = fixture;
		expect(() => revokeKey(db, a, 9999)).toThrow(
			expect.objectContaining({
				name: 'DomainError',
				code: 'not_found',
				message: 'Diesen Schlüssel gibt es nicht.'
			})
		);
		const { id } = createKey(db, a, 'Skript', false);
		revokeKey(db, a, id);
		expect(() => revokeKey(db, a, id)).toThrow(expect.objectContaining({ code: 'not_found' }));
	});

	it('merkt sich die letzte Benutzung höchstens einmal je Minute', async () => {
		const { db, a } = fixture;
		const { secret } = createKey(db, a, 'Skript', false);
		const useAt = async (time: string) => {
			vi.useFakeTimers({ now: new Date(time), toFake: ['Date'] });
			await authenticateBearer(db, offline, `Bearer ${secret}`);
			return listKeys(db, a)[0].lastUsedAt;
		};
		expect(await useAt('2026-12-18T12:00:00.000Z')).toBe('2026-12-18T12:00:00.000Z');
		expect(await useAt('2026-12-18T12:00:59.999Z')).toBe('2026-12-18T12:00:00.000Z');
		expect(await useAt('2026-12-18T12:01:00.000Z')).toBe('2026-12-18T12:01:00.000Z');
	});

	it('ergibt null, wenn er unbekannt ist', async () => {
		const unknown = `Bearer bsp_${'A'.repeat(43)}`;
		expect(await authenticateBearer(fixture.db, offline, unknown)).toBeNull();
	});

	it.each([
		[null],
		[''],
		['Bearer'],
		['Bearer '],
		['Bearer bsp_'],
		[`Bearer bsp_${'A'.repeat(42)}`],
		[`Bearer bsp_${'A'.repeat(44)}`],
		[`Bearer bsp_${'A'.repeat(42)}!`],
		[`Basic bsp_${'A'.repeat(43)}`],
		['Bearer kein-jwt'],
		['Bearer a.b.c'],
		['Bearer a.b.c d'],
		['Bearer ..'],
		['Bearer bnVsbA.bnVsbA.bnVsbA']
	])('lehnt %j ab, ohne Datenbank oder Anbieter zu fragen', async (header) => {
		const prepare = vi.spyOn(fixture.db, 'prepare');
		expect(await authenticateBearer(fixture.db, offline, header)).toBeNull();
		expect(prepare).not.toHaveBeenCalled();
	});
});

describe('Zugriffstokens des Testdienstes', () => {
	let oidc: TestOidc;
	let other: TestOidc;
	beforeAll(async () => {
		oidc = await startOidc(0, ['anna', 'ben']);
		other = await startOidc(0, ['anna'], { accessTokenAudience: 'anderer-dienst' });
	});
	afterAll(async () => {
		await oidc.stop();
		await other.stop();
	});

	it('ergeben dasselbe Konto wie der Web-Login', async () => {
		const { db } = fixture;
		const config = configFor(oidc.issuer);
		const attempt = await startLogin(config, '/spiele', { forceLogin: false }, new Date());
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

	it('gelten nur für die eingetragenen Empfänger', async () => {
		const { accessToken } = await tokensFor(other.issuer, 'anna');
		const header = `Bearer ${accessToken}`;
		expect(await authenticateBearer(fixture.db, configFor(other.issuer), header)).toBeNull();
		const listed = configFor(other.issuer, { MCP_AUDIENCES: 'x, anderer-dienst' });
		expect(await authenticateBearer(fixture.db, listed, header)).not.toBeNull();
	});

	it('lassen sich nicht durch das ID-Token ersetzen, wenn sie einen eigenen Empfänger haben', async () => {
		const { accessToken, idToken } = await tokensFor(other.issuer, 'anna');
		const config = configFor(other.issuer, { MCP_AUDIENCES: 'anderer-dienst' });
		expect(await authenticateBearer(fixture.db, config, `Bearer ${accessToken}`)).not.toBeNull();
		expect(await authenticateBearer(fixture.db, config, `Bearer ${idToken}`)).toBeNull();
	});

	it('bekannte Grenze: bei gleichem Empfänger ist ein ID-Token ohne at_hash nicht erkennbar', async () => {
		const { idToken } = await tokensFor(oidc.issuer, 'anna');
		const config = configFor(oidc.issuer);
		expect(await authenticateBearer(fixture.db, config, `Bearer ${idToken}`)).not.toBeNull();
	});
});

describe('JWT-Prüfung', () => {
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

	it('nimmt ein gültiges Token an und führt das Konto unter dem Aussteller der Discovery', async () => {
		expect(await check(fake.idToken(claims()))).toEqual({
			accountId: expect.any(Number),
			readOnly: false
		});
		// Nicht `config.oidcIssuer.href`: das hätte hier einen Schrägstrich am Ende.
		expect(accounts()).toEqual([{ issuer: fake.issuer, sub: 'anna' }]);
	});

	it('nimmt ein als Zugriffstoken gekennzeichnetes Token an, auch mit mehreren Empfängern', async () => {
		const token = fake.idToken(claims({ aud: ['x', testClient.clientId] }), 'listed', {
			typ: 'at+jwt'
		});
		expect(await check(token)).not.toBeNull();
	});

	it('nimmt standardmäßig auch die Adresse des MCP-Zugangs als Empfänger an', async () => {
		const token = fake.idToken(claims({ aud: 'http://127.0.0.1:4173/mcp' }), 'listed', {
			typ: 'at+jwt'
		});
		expect(await check(token)).not.toBeNull();
		// Mit eigener Liste gilt nur diese.
		config = configFor(fake.issuer, { MCP_AUDIENCES: testClient.clientId });
		expect(await check(token)).toBeNull();
	});

	it.each<[string, () => Record<string, unknown>]>([
		['falscher Aussteller', () => ({ iss: 'https://evil.example' })],
		['Aussteller mit zusätzlichem Schrägstrich', () => ({ iss: `${fake.issuer}/` })],
		['ohne Aussteller', () => ({ iss: undefined })],
		['falscher Empfänger', () => ({ aud: 'anderer-dienst' })],
		['ohne Empfänger', () => ({ aud: undefined })],
		['abgelaufen', () => ({ exp: seconds() - 35 })],
		['ohne Ablauf', () => ({ exp: undefined })],
		['noch nicht gültig', () => ({ nbf: seconds() + 60 })],
		['ohne sub', () => ({ sub: undefined })],
		['mit leerem sub', () => ({ sub: '' })],
		['mit sub als Zahl', () => ({ sub: 7 })],
		['ID-Token mit at_hash', () => ({ at_hash: 'abc' })]
	])('lehnt ab: %s', async (_name, changes) => {
		expect(await check(fake.idToken(claims(changes())))).toBeNull();
		expect(accounts()).toEqual([]);
	});

	it('duldet bis zu 30 Sekunden Abweichung der Uhren', async () => {
		expect(await check(fake.idToken(claims({ exp: seconds() - 20 })))).not.toBeNull();
	});

	it('lehnt fremde Signaturen und unbekannte Schlüssel ab', async () => {
		expect(await check(fake.idToken(claims(), 'unlisted'))).toBeNull();
		expect(await check(fake.idToken(claims(), 'unlisted', { kid: 'unbekannt' }))).toBeNull();
	});

	it('lehnt Tokens ab, die als etwas anderes gekennzeichnet sind', async () => {
		expect(await check(fake.idToken(claims(), 'listed', { typ: 'logout+jwt' }))).toBeNull();
	});

	it('lehnt alg none und symmetrische Verfahren ab, ohne den Anbieter zu fragen', async () => {
		const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
		const none = `${encode({ alg: 'none' })}.${encode(claims())}.`;
		const input = `${encode({ alg: 'HS256', kid: 'listed' })}.${encode(claims())}`;
		const mac = createHmac('sha256', testClient.clientSecret).update(input).digest('base64url');
		expect(await check(none)).toBeNull();
		expect(await check(`${input}.${mac}`)).toBeNull();
		expect(fake.requests).toEqual([]);
	});

	it('lädt Discovery-Dokument und Schlüssel des Anbieters nur einmal', async () => {
		await check(fake.idToken(claims()));
		await check(fake.idToken(claims({ sub: 'ben' })));
		expect(fake.requests).toEqual(['/.well-known/openid-configuration', '/jwks']);
	});

	it('meldet ProviderError, wenn das JWKS nicht lädt, und erholt sich danach', async () => {
		fake.jwksStatus = 500;
		await expect(check(fake.idToken(claims()))).rejects.toBeInstanceOf(ProviderError);
		fake.jwksStatus = 200;
		expect(await check(fake.idToken(claims()))).not.toBeNull();
	});

	it('meldet ProviderError, wenn der Anbieter nicht erreichbar ist; Schlüssel gelten weiter', async () => {
		const token = fake.idToken(claims());
		await fake.stop();
		await expect(check(token)).rejects.toBeInstanceOf(ProviderError);
		const { secret } = createKey(fixture.db, fixture.a, 'Skript', false);
		expect(await check(secret)).toEqual({ accountId: fixture.a, readOnly: false });
	});
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, type Config } from '#lib/server/config.js';
import {
	finishLogin,
	getOidcConfiguration,
	LoginError,
	openLoginAttempt,
	ProviderError,
	redirectUri,
	safeNext,
	sealLoginAttempt,
	startLogin
} from '#lib/server/auth/oidc.js';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';
import { loginAtProvider, startOidc, testClient } from '../support/oidc';

const now = new Date('2026-12-18T12:00:00.000Z');
const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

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

describe('safeNext', () => {
	it('lässt Pfade mit genau einem führenden Schrägstrich durch', () => {
		expect(safeNext('/spiele')).toBe('/spiele');
		expect(safeNext('/spiele/12?tab=partien')).toBe('/spiele/12?tab=partien');
		expect(safeNext('/')).toBe('/');
		expect(safeNext('/spiele?next=//evil.example')).toBe('/spiele?next=//evil.example');
	});

	it.each([
		['https://evil.example'],
		['http://evil.example/spiele'],
		['//evil.example'],
		['//evil.example/spiele'],
		['/\\evil.example'],
		['\\\\evil.example'],
		['/\t/evil.example'],
		['/\n/evil.example'],
		['/\r/evil.example'],
		['spiele'],
		['javascript:alert(1)'],
		[''],
		['  /spiele'],
		['/auth/login?next=/spiele'],
		['/auth/callback'],
		// Nach dem Normalisieren würde daraus `//evil.example`, eine Adresse auf einem fremden Host.
		['/.//evil.example'],
		['/%2e//evil.example'],
		['/x/..//evil.example'],
		['/.\\/evil.example'],
		// `new URL` wirft hier.
		['/\\[']
	])('fällt bei %j auf /spiele zurück', (next) => {
		expect(safeNext(next)).toBe('/spiele');
	});

	it('fällt ohne Angabe auf /spiele zurück', () => {
		expect(safeNext(null)).toBe('/spiele');
	});
});

describe('Zwischenzustand der Anmeldung', () => {
	const config = configFor('http://127.0.0.1:1');
	const attempt = {
		state: 's',
		nonce: 'n',
		verifier: 'v',
		next: '/spiele',
		expires: now.getTime() + 10 * 60_000
	};

	it('übersteht den Weg über das Cookie', () => {
		expect(openLoginAttempt(config, sealLoginAttempt(config, attempt), now)).toEqual(attempt);
	});

	it('gilt 10 Minuten', () => {
		const cookie = sealLoginAttempt(config, attempt);
		expect(openLoginAttempt(config, cookie, minutes(9.99))).not.toBeNull();
		expect(openLoginAttempt(config, cookie, minutes(10))).toBeNull();
	});

	it('verwirft veränderte, fremd signierte und kaputte Cookies', () => {
		const cookie = sealLoginAttempt(config, attempt);
		const [payload, signature] = cookie.split('.');
		const other = { ...attempt, next: '/spiele?x' };
		const forgedPayload = Buffer.from(JSON.stringify(other)).toString('base64url');
		expect(openLoginAttempt(config, `${forgedPayload}.${signature}`, now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.${signature.slice(0, -2)}AA`, now)).toBeNull();
		const foreign = configFor('http://127.0.0.1:1', { SESSION_SECRET: 'y'.repeat(40) });
		expect(openLoginAttempt(foreign, cookie, now)).toBeNull();
		expect(openLoginAttempt(config, undefined, now)).toBeNull();
		expect(openLoginAttempt(config, '', now)).toBeNull();
		expect(openLoginAttempt(config, 'kein-cookie', now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.`, now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.${signature}.x`, now)).toBeNull();
	});
});

describe('Anmeldung gegen den Testdienst', () => {
	let oidc: Awaited<ReturnType<typeof startOidc>>;
	let config: Config;

	beforeAll(async () => {
		oidc = await startOidc(0, ['anna', 'ben']);
		config = configFor(oidc.issuer);
	});
	afterAll(() => oidc.stop());

	/** Beginnt eine Anmeldung und lässt `user` sie beim Anbieter abschließen. */
	async function attemptLogin(user: string, next = '/spiele') {
		const attempt = await startLogin(config, next, { forceLogin: false }, now);
		const callback = await loginAtProvider(attempt.url, user);
		return { ...attempt, callback };
	}

	it('baut eine Anfrage mit Code-Ablauf, PKCE (S256), state, nonce und Scope openid', async () => {
		const { url } = await startLogin(config, '/spiele', { forceLogin: false }, now);
		expect(url.origin).toBe(new URL(oidc.issuer).origin);
		expect(url.searchParams.get('response_type')).toBe('code');
		expect(url.searchParams.get('client_id')).toBe(testClient.clientId);
		expect(url.searchParams.get('redirect_uri')).toBe(redirectUri(config).href);
		expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4173/auth/callback');
		expect(url.searchParams.get('scope')).toBe('openid');
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
		expect(url.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
		expect(url.searchParams.has('prompt')).toBe(false);
	});

	it('verwendet bei jeder Anmeldung neue Zufallswerte', async () => {
		const first = await startLogin(config, '/spiele', { forceLogin: false }, now);
		const second = await startLogin(config, '/spiele', { forceLogin: false }, now);
		for (const name of ['state', 'nonce', 'code_challenge']) {
			expect(first.url.searchParams.get(name)).not.toBe(second.url.searchParams.get(name));
		}
		expect(first.cookie).not.toBe(second.cookie);
	});

	it('verlangt mit forceLogin eine erneute Anmeldung beim Anbieter', async () => {
		const { url } = await startLogin(config, '/spiele', { forceLogin: true }, now);
		expect(url.searchParams.get('prompt')).toBe('login');
	});

	it('liefert Aussteller, sub und Ziel nach erfolgreicher Anmeldung', async () => {
		const { cookie, callback } = await attemptLogin('anna', '/spiele?x=1');
		const result = await finishLogin(config, callback, cookie, minutes(1));
		expect(result).toEqual({ issuer: oidc.issuer, sub: 'anna', next: '/spiele?x=1' });
	});

	it('prüft das Ziel aus dem Cookie noch einmal', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, { ...attempt, next: '//evil.example' });
		const result = await finishLogin(config, callback, forged, now);
		expect(result.next).toBe('/spiele');
	});

	it('unterscheidet die Nutzer des Anbieters', async () => {
		const ben = await attemptLogin('ben');
		expect((await finishLogin(config, ben.callback, ben.cookie, now)).sub).toBe('ben');
	});

	it('lehnt einen falschen state ab, ohne den Code zu verbrauchen', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const tampered = new URL(callback);
		tampered.searchParams.set('state', 'falsch');
		await expect(finishLogin(config, tampered, cookie, now)).rejects.toBeInstanceOf(LoginError);
		const withoutState = new URL(callback);
		withoutState.searchParams.delete('state');
		await expect(finishLogin(config, withoutState, cookie, now)).rejects.toBeInstanceOf(LoginError);
		// Der Code wurde nicht eingelöst: mit richtigem state klappt es noch.
		await expect(finishLogin(config, callback, cookie, now)).resolves.toMatchObject({
			sub: 'anna'
		});
	});

	it('lehnt ab, wenn das Cookie fehlt, abgelaufen ist oder nicht zum Cookie gehört', async () => {
		const first = await attemptLogin('anna');
		const second = await attemptLogin('anna');
		await expect(finishLogin(config, first.callback, undefined, now)).rejects.toBeInstanceOf(
			LoginError
		);
		await expect(finishLogin(config, first.callback, first.cookie, minutes(11))).rejects.toBeInstanceOf(
			LoginError
		);
		// Antwort aus einer anderen Anmeldung (anderer state) mit fremdem Cookie
		await expect(finishLogin(config, first.callback, second.cookie, now)).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('lehnt eine nonce ab, die nicht zur Anfrage passt', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, { ...attempt, nonce: 'eine-andere-nonce-0123456789' });
		await expect(finishLogin(config, callback, forged, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('lehnt einen falschen PKCE-Verifier ab', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, {
			...attempt,
			verifier: 'ein-anderer-verifier-0123456789-0123456789-abcdefgh'
		});
		await expect(finishLogin(config, callback, forged, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('löst einen Code nur einmal ein', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		await finishLogin(config, callback, cookie, now);
		await expect(finishLogin(config, callback, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('lehnt eine Fehlerantwort des Anbieters ab', async () => {
		const { cookie } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const denied = new URL('/auth/callback', config.origin);
		denied.searchParams.set('error', 'access_denied');
		denied.searchParams.set('state', attempt.state);
		await expect(finishLogin(config, denied, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('lehnt eine Antwort ohne Code ab', async () => {
		const { cookie } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const empty = new URL('/auth/callback', config.origin);
		empty.searchParams.set('state', attempt.state);
		await expect(finishLogin(config, empty, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('meldet einen falschen Client-Schlüssel als Problem beim Anbieter, nicht als Fehler der Person', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const wrongSecret = configFor(oidc.issuer, { OIDC_CLIENT_SECRET: 'falsches-geheimnis' });
		await expect(finishLogin(wrongSecret, callback, cookie, now)).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it('nennt weder Codes noch Tokens in den Fehlermeldungen', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const code = callback.searchParams.get('code')!;
		await finishLogin(config, callback, cookie, now);
		const error = await finishLogin(config, callback, cookie, now).catch((e: Error) => e);
		expect((error as Error).message).not.toContain(code);
		expect((error as Error).message).not.toContain(cookie);
	});
});

describe('Bindung an den konfigurierten Aussteller', () => {
	let fake: Server;
	let fakeIssuer: string;

	beforeAll(async () => {
		fake = createServer((request, response) => {
			response.setHeader('content-type', 'application/json');
			if (request.url === '/.well-known/openid-configuration') {
				const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
				response.end(
					JSON.stringify({
						// Das Dokument behauptet einen anderen Aussteller als den, unter dem es liegt.
						issuer: 'https://evil.example',
						authorization_endpoint: `${base}/auth`,
						token_endpoint: `${base}/token`,
						jwks_uri: `${base}/jwks`,
						response_types_supported: ['code'],
						subject_types_supported: ['public'],
						id_token_signing_alg_values_supported: ['RS256']
					})
				);
			} else {
				response.statusCode = 404;
				response.end('{}');
			}
		});
		await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
		fakeIssuer = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
	});
	afterAll(() => new Promise<void>((resolve) => fake.close(() => resolve())));

	it('lehnt ein Discovery-Dokument mit anderem Aussteller ab', async () => {
		await expect(getOidcConfiguration(configFor(fakeIssuer))).rejects.toThrow(/ATTRIBUTE_COMPARISON/);
	});

	it('beginnt dann keine Anmeldung', async () => {
		await expect(
			startLogin(configFor(fakeIssuer), '/spiele', { forceLogin: false }, now)
		).rejects.toBeInstanceOf(ProviderError);
	});

	it('spricht mit einem Aussteller über http nur bei localhost oder 127.0.0.1', async () => {
		// loadConfig lässt so einen Aussteller schon nicht zu; hier die zweite Sperre in der Anmeldung.
		const config = { ...configFor(fakeIssuer), oidcIssuer: new URL('http://id.example.org') };
		// Die Bibliothek verweigert die Anfrage, bevor etwas das Netz erreicht.
		await expect(getOidcConfiguration(config)).rejects.toThrow(/HTTP_REQUEST_FORBIDDEN/);
	});
});

describe('Anbieter fällt zwischen Anmeldung und Rückkehr aus', () => {
	it('meldet einen gestoppten Anbieter als ProviderError, nicht als LoginError', async () => {
		const oidc = await startOidc(0, ['anna']);
		const config = configFor(oidc.issuer);
		const attempt = await startLogin(config, '/spiele', { forceLogin: false }, new Date());
		const callback = await loginAtProvider(attempt.url, 'anna');
		await oidc.stop();
		const error = await finishLogin(config, callback, attempt.cookie, new Date()).catch(
			(e: Error) => e
		);
		expect(error).toBeInstanceOf(ProviderError);
		expect(error).not.toBeInstanceOf(LoginError);
	});
});

describe('Antworten des Token-Endpunkts', () => {
	let fake: FakeOidc;
	let config: Config;
	let cookie: string;
	let callback: URL;
	let nonce: string;

	beforeAll(async () => {
		fake = await startFakeOidc();
		config = configFor(fake.issuer);
		// Kurze Frist, damit der Test mit der nie beantworteten Anfrage nicht 10 Sekunden dauert.
		(await getOidcConfiguration(config)).timeout = 0.3;
	});
	afterAll(() => fake.stop());

	beforeEach(async () => {
		const attempt = await startLogin(config, '/spiele', { forceLogin: false }, new Date());
		cookie = attempt.cookie;
		const opened = openLoginAttempt(config, cookie, new Date())!;
		nonce = opened.nonce;
		callback = new URL('/auth/callback', config.origin);
		callback.searchParams.set('code', 'irgendein-code');
		callback.searchParams.set('state', opened.state);
	});

	const reply = (status: number, body: string, contentType = 'application/json') => ({
		status,
		body,
		contentType
	});
	const idToken = (key?: 'listed' | 'unlisted') =>
		fake.idToken(
			{
				iss: fake.issuer,
				sub: 'zora',
				aud: testClient.clientId,
				nonce,
				iat: Math.floor(Date.now() / 1000),
				exp: Math.floor(Date.now() / 1000) + 300
			},
			key
		);
	const tokenResponse = (key?: 'listed' | 'unlisted') =>
		reply(
			200,
			JSON.stringify({ access_token: 'a', token_type: 'Bearer', id_token: idToken(key) })
		);

	it('nimmt ein ID-Token mit passender Signatur an (Gegenprobe für die Fehlerfälle)', async () => {
		fake.token = () => tokenResponse('listed');
		await expect(finishLogin(config, callback, cookie, new Date())).resolves.toEqual({
			issuer: fake.issuer,
			sub: 'zora',
			next: '/spiele'
		});
	});

	it('prüft die Signatur des ID-Tokens gegen das JWKS des Anbieters', async () => {
		fake.token = () => tokenResponse('unlisted');
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('meldet ein JWKS, das nicht lädt, als ProviderError', async () => {
		fake.token = () => tokenResponse('listed');
		fake.jwksStatus = 500;
		// Eine frische Konfiguration, denn die Bibliothek merkt sich ein einmal geladenes JWKS.
		const fresh = configFor(fake.issuer);
		try {
			await expect(finishLogin(fresh, callback, cookie, new Date())).rejects.toBeInstanceOf(
				ProviderError
			);
		} finally {
			fake.jwksStatus = 200;
		}
	});

	it.each([
		['500 mit OAuth-Fehler', reply(500, '{"error":"server_error"}')],
		['503 mit HTML', reply(503, '<h1>Wartung</h1>', 'text/html')],
		['502 ohne Inhalt', reply(502, '', 'text/plain')],
		['401 invalid_client', reply(401, '{"error":"invalid_client"}')],
		['400 unauthorized_client', reply(400, '{"error":"unauthorized_client"}')],
		['400 temporarily_unavailable', reply(400, '{"error":"temporarily_unavailable"}')],
		['200 mit HTML statt JSON', reply(200, '<h1>Anmelden</h1>', 'text/html')]
	])('meldet %s als ProviderError', async (_name, answer) => {
		fake.token = () => answer;
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it('meldet eine Anfrage ohne Antwort nach Ablauf der Frist als ProviderError', async () => {
		fake.token = () => 'hang';
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it.each([
		['400 invalid_grant', reply(400, '{"error":"invalid_grant"}')],
		['400 invalid_request', reply(400, '{"error":"invalid_request"}')]
	])('meldet %s als LoginError', async (_name, answer) => {
		fake.token = () => answer;
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('nennt in keiner Fehlermeldung Antworten des Anbieters', async () => {
		fake.token = () => reply(500, '{"error":"server_error","error_description":"GEHEIM-123"}');
		const error = await finishLogin(config, callback, cookie, new Date()).catch((e: Error) => e);
		expect((error as Error).message).not.toContain('GEHEIM-123');
	});
});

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
import { app } from '../support/ports';

const now = new Date('2026-12-18T12:00:00.000Z');
const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

function configFor(issuer: string, overrides: Record<string, string> = {}): Config {
	return loadConfig({
		ORIGIN: app,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: issuer,
		OIDC_CLIENT_ID: testClient.clientId,
		OIDC_CLIENT_SECRET: testClient.clientSecret,
		SESSION_SECRET: 'secret-only-for-tests-0123456789abcdef',
		...overrides
	});
}

describe('safeNext', () => {
	it('lets paths with exactly one leading slash through', () => {
		expect(safeNext('/games')).toBe('/games');
		expect(safeNext('/games/12?tab=plays')).toBe('/games/12?tab=plays');
		expect(safeNext('/')).toBe('/');
		expect(safeNext('/games?next=//evil.example')).toBe('/games?next=//evil.example');
	});

	it.each([
		['https://evil.example'],
		['http://evil.example/games'],
		['//evil.example'],
		['//evil.example/games'],
		['/\\evil.example'],
		['\\\\evil.example'],
		['/\t/evil.example'],
		['/\n/evil.example'],
		['/\r/evil.example'],
		['games'],
		['javascript:alert(1)'],
		[''],
		['  /games'],
		['/auth/login?next=/games'],
		['/auth/callback'],
		// Normalising would turn this into `//evil.example`, an address on another host.
		['/.//evil.example'],
		['/%2e//evil.example'],
		['/x/..//evil.example'],
		['/.\\/evil.example'],
		// `new URL` throws here.
		['/\\[']
	])('falls back to /games for %j', (next) => {
		expect(safeNext(next)).toBe('/games');
	});

	it('falls back to /games if nothing is given', () => {
		expect(safeNext(null)).toBe('/games');
	});
});

describe('Login state', () => {
	const config = configFor('http://127.0.0.1:1');
	const attempt = {
		state: 's',
		nonce: 'n',
		verifier: 'v',
		next: '/games',
		expires: now.getTime() + 10 * 60_000
	};

	it('survives the way through the cookie', () => {
		expect(openLoginAttempt(config, sealLoginAttempt(config, attempt), now)).toEqual(attempt);
	});

	it('is valid for 10 minutes', () => {
		const cookie = sealLoginAttempt(config, attempt);
		expect(openLoginAttempt(config, cookie, minutes(9.99))).not.toBeNull();
		expect(openLoginAttempt(config, cookie, minutes(10))).toBeNull();
	});

	it('discards altered, foreign-signed and broken cookies', () => {
		const cookie = sealLoginAttempt(config, attempt);
		const [payload, signature] = cookie.split('.');
		const other = { ...attempt, next: '/games?x' };
		const forgedPayload = Buffer.from(JSON.stringify(other)).toString('base64url');
		expect(openLoginAttempt(config, `${forgedPayload}.${signature}`, now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.${signature.slice(0, -2)}AA`, now)).toBeNull();
		const foreign = configFor('http://127.0.0.1:1', { SESSION_SECRET: 'y'.repeat(40) });
		expect(openLoginAttempt(foreign, cookie, now)).toBeNull();
		expect(openLoginAttempt(config, undefined, now)).toBeNull();
		expect(openLoginAttempt(config, '', now)).toBeNull();
		expect(openLoginAttempt(config, 'not-a-cookie', now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.`, now)).toBeNull();
		expect(openLoginAttempt(config, `${payload}.${signature}.x`, now)).toBeNull();
	});
});

describe('Signing in against the test service', () => {
	let oidc: Awaited<ReturnType<typeof startOidc>>;
	let config: Config;

	beforeAll(async () => {
		oidc = await startOidc(0, ['anna', 'ben']);
		config = configFor(oidc.issuer);
	});
	afterAll(() => oidc.stop());

	/** Begins a sign-in and lets `user` complete it at the provider. */
	async function attemptLogin(user: string, next = '/games') {
		const attempt = await startLogin(config, next, { forceLogin: false }, now);
		const callback = await loginAtProvider(attempt.url, user);
		return { ...attempt, callback };
	}

	it('builds a request with code flow, PKCE (S256), state, nonce and scope openid offline_access', async () => {
		const { url } = await startLogin(config, '/games', { forceLogin: false }, now);
		expect(url.origin).toBe(new URL(oidc.issuer).origin);
		expect(url.searchParams.get('response_type')).toBe('code');
		expect(url.searchParams.get('client_id')).toBe(testClient.clientId);
		expect(url.searchParams.get('redirect_uri')).toBe(redirectUri(config).href);
		expect(url.searchParams.get('redirect_uri')).toBe(`${app}/auth/callback`);
		expect(url.searchParams.get('scope')).toBe('openid offline_access');
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
		expect(url.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
		expect(url.searchParams.has('prompt')).toBe(false);
	});

	it('uses new random values for every sign-in', async () => {
		const first = await startLogin(config, '/games', { forceLogin: false }, now);
		const second = await startLogin(config, '/games', { forceLogin: false }, now);
		for (const name of ['state', 'nonce', 'code_challenge']) {
			expect(first.url.searchParams.get(name)).not.toBe(second.url.searchParams.get(name));
		}
		expect(first.cookie).not.toBe(second.cookie);
	});

	it('demands a fresh login at the provider with forceLogin', async () => {
		const { url } = await startLogin(config, '/games', { forceLogin: true }, now);
		expect(url.searchParams.get('prompt')).toBe('login');
	});

	it('returns issuer, sub and destination after a successful sign-in', async () => {
		const { cookie, callback } = await attemptLogin('anna', '/games?x=1');
		const result = await finishLogin(config, callback, cookie, minutes(1));
		expect(result).toEqual({ issuer: oidc.issuer, sub: 'anna', next: '/games?x=1', refreshToken: expect.any(String) });
	});

	it('checks the destination from the cookie once more', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, { ...attempt, next: '//evil.example' });
		const result = await finishLogin(config, callback, forged, now);
		expect(result.next).toBe('/games');
	});

	it('tells the users of the provider apart', async () => {
		const ben = await attemptLogin('ben');
		expect((await finishLogin(config, ben.callback, ben.cookie, now)).sub).toBe('ben');
	});

	it('rejects a wrong state without using up the code', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const tampered = new URL(callback);
		tampered.searchParams.set('state', 'wrong');
		await expect(finishLogin(config, tampered, cookie, now)).rejects.toBeInstanceOf(LoginError);
		const withoutState = new URL(callback);
		withoutState.searchParams.delete('state');
		await expect(finishLogin(config, withoutState, cookie, now)).rejects.toBeInstanceOf(LoginError);
		// The code was not redeemed: with the right state it still works.
		await expect(finishLogin(config, callback, cookie, now)).resolves.toMatchObject({
			sub: 'anna'
		});
	});

	it('rejects if the cookie is missing, has expired or does not belong to the answer', async () => {
		const first = await attemptLogin('anna');
		const second = await attemptLogin('anna');
		await expect(finishLogin(config, first.callback, undefined, now)).rejects.toBeInstanceOf(
			LoginError
		);
		await expect(finishLogin(config, first.callback, first.cookie, minutes(11))).rejects.toBeInstanceOf(
			LoginError
		);
		// Answer from another sign-in (different state) with a foreign cookie
		await expect(finishLogin(config, first.callback, second.cookie, now)).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('rejects a nonce that does not match the request', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, { ...attempt, nonce: 'a-different-nonce-0123456789' });
		await expect(finishLogin(config, callback, forged, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('rejects a wrong PKCE verifier', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const forged = sealLoginAttempt(config, {
			...attempt,
			verifier: 'a-different-verifier-0123456789-0123456789-abcdefgh'
		});
		await expect(finishLogin(config, callback, forged, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('redeems a code only once', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		await finishLogin(config, callback, cookie, now);
		await expect(finishLogin(config, callback, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('rejects an error answer of the provider', async () => {
		const { cookie } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const denied = new URL('/auth/callback', config.origin);
		denied.searchParams.set('error', 'access_denied');
		denied.searchParams.set('state', attempt.state);
		await expect(finishLogin(config, denied, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('rejects an answer without a code', async () => {
		const { cookie } = await attemptLogin('anna');
		const attempt = openLoginAttempt(config, cookie, now)!;
		const empty = new URL('/auth/callback', config.origin);
		empty.searchParams.set('state', attempt.state);
		await expect(finishLogin(config, empty, cookie, now)).rejects.toBeInstanceOf(LoginError);
	});

	it('reports a wrong client secret as a problem with the provider, not as a mistake of the person', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const wrongSecret = configFor(oidc.issuer, { OIDC_CLIENT_SECRET: 'wrong-secret' });
		await expect(finishLogin(wrongSecret, callback, cookie, now)).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it('names neither codes nor tokens in the error messages', async () => {
		const { cookie, callback } = await attemptLogin('anna');
		const code = callback.searchParams.get('code')!;
		await finishLogin(config, callback, cookie, now);
		const error = await finishLogin(config, callback, cookie, now).catch((e: Error) => e);
		expect((error as Error).message).not.toContain(code);
		expect((error as Error).message).not.toContain(cookie);
	});
});

describe('Binding to the configured issuer', () => {
	let fake: Server;
	let fakeIssuer: string;

	beforeAll(async () => {
		fake = createServer((request, response) => {
			response.setHeader('content-type', 'application/json');
			if (request.url === '/.well-known/openid-configuration') {
				const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
				response.end(
					JSON.stringify({
						// The document claims an issuer other than the one under which it is found.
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

	it('rejects a discovery document with a different issuer', async () => {
		await expect(getOidcConfiguration(configFor(fakeIssuer))).rejects.toThrow(/ATTRIBUTE_COMPARISON/);
	});

	it('then begins no sign-in', async () => {
		await expect(
			startLogin(configFor(fakeIssuer), '/games', { forceLogin: false }, now)
		).rejects.toBeInstanceOf(ProviderError);
	});

	it('talks to an issuer over http only on localhost or 127.0.0.1', async () => {
		// loadConfig does not even allow such an issuer; here the second barrier in the sign-in.
		const config = { ...configFor(fakeIssuer), oidcIssuer: new URL('http://id.example.org') };
		// The library refuses the request before anything reaches the network.
		await expect(getOidcConfiguration(config)).rejects.toThrow(/HTTP_REQUEST_FORBIDDEN/);
	});
});

describe('Provider fails between sign-in and return', () => {
	it('reports a stopped provider as a ProviderError, not as a LoginError', async () => {
		const oidc = await startOidc(0, ['anna']);
		const config = configFor(oidc.issuer);
		const attempt = await startLogin(config, '/games', { forceLogin: false }, new Date());
		const callback = await loginAtProvider(attempt.url, 'anna');
		await oidc.stop();
		const error = await finishLogin(config, callback, attempt.cookie, new Date()).catch(
			(e: Error) => e
		);
		expect(error).toBeInstanceOf(ProviderError);
		expect(error).not.toBeInstanceOf(LoginError);
	});
});

describe('Answers of the token endpoint', () => {
	let fake: FakeOidc;
	let config: Config;
	let cookie: string;
	let callback: URL;
	let nonce: string;

	beforeAll(async () => {
		fake = await startFakeOidc();
		config = configFor(fake.issuer);
		// Short deadline, so that the test with the request that is never answered does not take 10 seconds.
		(await getOidcConfiguration(config)).timeout = 0.3;
	});
	afterAll(() => fake.stop());

	beforeEach(async () => {
		const attempt = await startLogin(config, '/games', { forceLogin: false }, new Date());
		cookie = attempt.cookie;
		const opened = openLoginAttempt(config, cookie, new Date())!;
		nonce = opened.nonce;
		callback = new URL('/auth/callback', config.origin);
		callback.searchParams.set('code', 'some-code');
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

	it('accepts an ID token with a matching signature (cross-check for the error cases)', async () => {
		fake.token = () => tokenResponse('listed');
		await expect(finishLogin(config, callback, cookie, new Date())).resolves.toEqual({
			issuer: fake.issuer,
			sub: 'zora',
			next: '/games',
			refreshToken: null
		});
	});

	it('checks the signature of the ID token against the JWKS of the provider', async () => {
		fake.token = () => tokenResponse('unlisted');
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('reports a JWKS that does not load as a ProviderError', async () => {
		fake.token = () => tokenResponse('listed');
		fake.jwksStatus = 500;
		// A fresh configuration, because the library remembers a JWKS once it has been loaded.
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
		['500 with an OAuth error', reply(500, '{"error":"server_error"}')],
		['503 with HTML', reply(503, '<h1>Maintenance</h1>', 'text/html')],
		['502 without content', reply(502, '', 'text/plain')],
		['401 invalid_client', reply(401, '{"error":"invalid_client"}')],
		['400 unauthorized_client', reply(400, '{"error":"unauthorized_client"}')],
		['400 temporarily_unavailable', reply(400, '{"error":"temporarily_unavailable"}')],
		['200 with HTML instead of JSON', reply(200, '<h1>Sign in</h1>', 'text/html')]
	])('reports %s as a ProviderError', async (_name, answer) => {
		fake.token = () => answer;
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it('reports a request without an answer as a ProviderError after the deadline', async () => {
		fake.token = () => 'hang';
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			ProviderError
		);
	});

	it.each([
		['400 invalid_grant', reply(400, '{"error":"invalid_grant"}')],
		['400 invalid_request', reply(400, '{"error":"invalid_request"}')]
	])('reports %s as a LoginError', async (_name, answer) => {
		fake.token = () => answer;
		await expect(finishLogin(config, callback, cookie, new Date())).rejects.toBeInstanceOf(
			LoginError
		);
	});

	it('repeats answers of the provider in no error message', async () => {
		fake.token = () => reply(500, '{"error":"server_error","error_description":"SECRET-123"}');
		const error = await finishLogin(config, callback, cookie, new Date()).catch((e: Error) => e);
		expect((error as Error).message).not.toContain('SECRET-123');
	});
});

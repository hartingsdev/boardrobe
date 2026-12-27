import { createHmac, timingSafeEqual } from 'node:crypto';
import * as client from 'openid-client';
import { allowsInsecureRequests, type Config, type McpClient } from '#lib/server/config.js';

/**
 * Start of the names of the cookies with the signed login state. Every sign-in in progress has its own,
 * named after its `state`: when someone signs in in two tabs at once, neither takes the other's away.
 */
const LOGIN_COOKIE = 'brb_login';
/** Cookie that, after signing out, forces a fresh login at the provider for the next sign-in. */
export const RELOGIN_COOKIE = 'brb_relogin';
export const LOGIN_ATTEMPT_LIFETIME_S = 10 * 60;
/** A browser keeps this many sign-ins in progress, and their cookies may have this many characters in total. */
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_LOGIN_COOKIES_LENGTH = 6000;

const DEFAULT_NEXT = '/games';
const DISCOVERY_LIFETIME_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_S = 10;

/** The sign-in failed or expired; the message is meant for logs, not for users. */
export class LoginError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'LoginError';
	}
}

/** The provider cannot be reached or does not deliver a suitable discovery document. */
export class ProviderError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'ProviderError';
	}
}

/** The redirect address that has to be registered with the provider. */
export function redirectUri(config: Config): URL {
	return new URL('/auth/callback', config.origin);
}

/**
 * Where to go after the sign-in. Only paths of this app are allowed: exactly one leading slash, no
 * address of another host. Anything else gives the start page of the app. Paths under `/auth` are
 * excluded because they would immediately begin another sign-in.
 */
export function safeNext(next: string | null): string {
	if (next === null || !next.startsWith('/') || next.startsWith('//')) return DEFAULT_NEXT;
	// The URL parser reads `\` like `/` and removes tabs and line breaks, just like a browser. That way
	// `/\evil.example` or `/<tab>/evil.example` is also recognised as another host.
	const base = 'http://app.invalid';
	let url: URL;
	try {
		url = new URL(next, base);
	} catch {
		return DEFAULT_NEXT;
	}
	if (url.origin !== base) return DEFAULT_NEXT;
	if (url.pathname === '/auth' || url.pathname.startsWith('/auth/')) return DEFAULT_NEXT;
	// `/.//evil.example` and its relatives become `//evil.example` when normalised, and to the browser
	// that is an address on another host.
	if (url.pathname.startsWith('//')) return DEFAULT_NEXT;
	return url.pathname + url.search;
}

// --- Login state in the signed cookie -------------------------------------------------------

export interface LoginAttempt {
	state: string;
	nonce: string;
	/** PKCE code_verifier */
	verifier: string;
	next: string;
	/** Expiry time in milliseconds since 1970 */
	expires: number;
}

const sign = (config: Config, payload: string) =>
	createHmac('sha256', config.sessionSecret).update(`login-attempt\n${payload}`).digest();

function sameBytes(a: Buffer, b: Buffer): boolean {
	return a.length === b.length && timingSafeEqual(a, b);
}

export function sealLoginAttempt(config: Config, attempt: LoginAttempt): string {
	const payload = Buffer.from(JSON.stringify(attempt)).toString('base64url');
	return `${payload}.${sign(config, payload).toString('base64url')}`;
}

/** The login state from the cookie, or `null` if it is missing, altered or expired. */
export function openLoginAttempt(
	config: Config,
	cookie: string | undefined,
	now: Date
): LoginAttempt | null {
	const parts = cookie?.split('.');
	if (parts?.length !== 2) return null;
	const [payload, signature] = parts;
	if (!sameBytes(Buffer.from(signature, 'base64url'), sign(config, payload))) return null;
	try {
		const attempt = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LoginAttempt;
		const texts = [attempt.state, attempt.nonce, attempt.verifier, attempt.next];
		if (!texts.every((text) => typeof text === 'string' && text !== '')) return null;
		if (typeof attempt.expires !== 'number' || attempt.expires <= now.getTime()) return null;
		return attempt;
	} catch {
		return null;
	}
}

/** Name of the cookie for a `state`, or `null` if the app can never have issued this value. */
export function loginCookieName(state: string | null): string | null {
	return state !== null && /^[\w-]{1,128}$/.test(state) ? `${LOGIN_COOKIE}_${state}` : null;
}

/**
 * The names of the cookies that give way when `added` joins them: expired and unreadable ones always, of
 * the rest the oldest, until number and length fit. Otherwise only their expiry would clear away
 * abandoned sign-ins, and server and proxy reject a header that is too long.
 */
export function surplusLoginCookies(
	config: Config,
	cookies: { name: string; value: string }[],
	added: { name: string; value: string },
	now: Date
): string[] {
	const length = ({ name, value }: { name: string; value: string }) => name.length + value.length + 3;
	const attempts = cookies
		.filter(({ name }) => name !== added.name && /^brb_login(_[\w-]+)?$/.test(name))
		.map((cookie) => ({ cookie, attempt: openLoginAttempt(config, cookie.value, now) }))
		.sort((a, b) => (b.attempt?.expires ?? 0) - (a.attempt?.expires ?? 0));
	let count = 1;
	let total = length(added);
	return attempts
		.filter(({ cookie, attempt }) => {
			count += 1;
			total += length(cookie);
			const known = attempt !== null && cookie.name === loginCookieName(attempt.state);
			return !known || count > MAX_LOGIN_ATTEMPTS || total > MAX_LOGIN_COOKIES_LENGTH;
		})
		.map(({ cookie }) => cookie.name);
}

// --- Provider ------------------------------------------------------------------------------

/**
 * After a failed discovery, requests that anybody can send (tokens nobody has checked yet, the public description of
 * `/mcp`) do not ask the provider again for this long. Otherwise each of them would cause a request to it. Short,
 * because it is also how long access tokens stay without effect once the provider is back.
 */
export const DISCOVERY_PAUSE_MS = 15_000;

/** Who needs the settings: a person who signs in, or a request that anybody can send. */
type Caller = 'sign-in' | 'anybody';

interface Attempt {
	/** When it began; after a failure, when it failed. */
	at: number;
	by: Caller;
	state: 'open' | 'done' | 'failed';
	configuration: Promise<client.Configuration>;
}
/** The latest attempt per client. There are at most two clients, whatever the requests contain. */
const attempts = new WeakMap<object, Attempt>();

/** Can this caller use the attempt, or does it need a new one? */
function isUsable({ at, by, state }: Attempt, caller: Caller, now: number): boolean {
	if (state === 'done') return now - at < DISCOVERY_LIFETIME_MS;
	// A sign-in never suffers from the others: it neither accepts a failure nor waits for an attempt of theirs.
	if (caller === 'sign-in') return state === 'open' && by === 'sign-in';
	return state === 'open' || (now >= at && now - at < DISCOVERY_PAUSE_MS);
}

/**
 * The provider's settings from its discovery document. `OIDC_ISSUER` determines where it is, and the
 * document has to name the same issuer, otherwise it is rejected. The result is cached for an hour. A failure counts
 * only for `anybody`, for `DISCOVERY_PAUSE_MS`; a sign-in always tries again.
 */
export function getOidcConfiguration(config: Config, caller: Caller = 'sign-in'): Promise<client.Configuration> {
	return discover(
		config,
		config.oidcIssuer,
		config.oidcClientId,
		// Every provider has to support client_secret_basic (RFC 6749, 2.3.1).
		client.ClientSecretBasic(config.oidcClientSecret),
		caller
	);
}

/**
 * The same for the separate client of the AI programs. The app never signs in through it, it only checks
 * its access tokens; that is why it knows no secret for it, and why the caller is always `anybody`.
 */
export function getMcpOidcConfiguration(mcpClient: McpClient): Promise<client.Configuration> {
	return discover(mcpClient, mcpClient.issuer, mcpClient.clientId, client.None(), 'anybody');
}

/** `owner` is the object the result is cached for. */
function discover(
	owner: object,
	issuer: URL,
	clientId: string,
	authentication: client.ClientAuth,
	caller: Caller
): Promise<client.Configuration> {
	const last = attempts.get(owner);
	if (last && isUsable(last, caller, Date.now())) return last.configuration;

	const configuration = client
		.discovery(
			issuer,
			clientId,
			undefined,
			authentication,
			{
				timeout: REQUEST_TIMEOUT_S,
				execute: [
					...(allowsInsecureRequests(issuer) ? [client.allowInsecureRequests] : []),
					// Check the signature of the ID token against the provider's JWKS. Without this the TLS
					// channel to the token endpoint is enough (OIDC Core 3.1.3.7); we want both.
					client.enableNonRepudiationChecks
				]
			}
		)
		.then(
			(found) => {
				attempt.state = 'done';
				return found;
			},
			(error: unknown) => {
				attempt.state = 'failed';
				attempt.at = Date.now();
				throw new ProviderError(`Discovery failed: ${describe(error)}`);
			}
		);
	const attempt: Attempt = { at: Date.now(), by: caller, state: 'open', configuration };
	attempts.set(owner, attempt);
	return configuration;
}

// Answers of the token endpoint and error codes of the library where it is not the person who did
// something wrong, but the provider does not answer, is too slow or broken, or the app is set up wrongly
// there (a wrong client secret, for example: invalid_client).
const PROVIDER_ERRORS = new Set([
	'invalid_client',
	'unauthorized_client',
	'unsupported_grant_type',
	'server_error',
	'temporarily_unavailable'
]);
const PROVIDER_CODES = new Set([
	'OAUTH_TIMEOUT',
	'OAUTH_ABORT',
	'OAUTH_HTTP_REQUEST_FORBIDDEN',
	'OAUTH_REQUEST_PROTOCOL_FORBIDDEN',
	'OAUTH_RESPONSE_IS_NOT_CONFORM',
	'OAUTH_RESPONSE_IS_NOT_JSON',
	'OAUTH_PARSE_ERROR'
]);

/** Is an error from `authorizationCodeGrant` the provider's fault, not the person's? */
function isProviderProblem(error: unknown): boolean {
	if (error instanceof client.ResponseBodyError) {
		return error.status >= 500 || PROVIDER_ERRORS.has(error.error);
	}
	if (error instanceof client.AuthorizationResponseError) return false;
	if (error instanceof client.ClientError) {
		return error.code === undefined || PROVIDER_CODES.has(error.code);
	}
	// TypeError “fetch failed” (no connection) and everything unexpected.
	return true;
}

/** Errors of the library without their details: those can contain answers of the provider. */
function describe(error: unknown): string {
	if (error instanceof Error) {
		const code = (error as { code?: unknown }).code;
		return typeof code === 'string' ? `${error.name} (${code})` : error.name;
	}
	return 'unknown error';
}

// --- Flow ----------------------------------------------------------------------------------

/**
 * Begins a sign-in: authorization code with PKCE (S256), `state` and `nonce`, scope `openid`.
 * `url` is the address at the provider, `cookie` the signed login state, which is valid for 10 minutes,
 * `cookieName` the name for it.
 * With `forceLogin` the provider demands a fresh login even if it still knows the person.
 */
export async function startLogin(
	config: Config,
	next: string,
	options: { forceLogin: boolean },
	now: Date
): Promise<{ url: URL; cookieName: string; cookie: string }> {
	const oidc = await getOidcConfiguration(config);
	const attempt: LoginAttempt = {
		state: client.randomState(),
		nonce: client.randomNonce(),
		verifier: client.randomPKCECodeVerifier(),
		next,
		expires: now.getTime() + LOGIN_ATTEMPT_LIFETIME_S * 1000
	};
	const parameters: Record<string, string> = {
		redirect_uri: redirectUri(config).href,
		// offline_access: a refresh token, to ask later whether the account may still be used (confirm.ts).
		scope: 'openid offline_access',
		code_challenge: await client.calculatePKCECodeChallenge(attempt.verifier),
		code_challenge_method: 'S256',
		state: attempt.state,
		nonce: attempt.nonce
	};
	if (options.forceLogin) parameters.prompt = 'login';
	return {
		url: client.buildAuthorizationUrl(oidc, parameters),
		cookieName: `${LOGIN_COOKIE}_${attempt.state}`,
		cookie: sealLoginAttempt(config, attempt)
	};
}

/**
 * Completes a sign-in. `callback` is the address with which the provider redirects back, `cookie` the
 * login state from `startLogin`. Checked are `state`, `nonce`, PKCE, issuer and signature of the ID
 * token. The result names issuer and `sub` from the ID token.
 * Throws `LoginError` for everything the person can fix by signing in again, and `ProviderError` if the
 * provider cannot be reached.
 */
export async function finishLogin(
	config: Config,
	callback: URL,
	cookie: string | undefined,
	now: Date
): Promise<{ issuer: string; sub: string; next: string; refreshToken: string | null }> {
	const attempt = openLoginAttempt(config, cookie, now);
	if (!attempt) throw new LoginError('Login state is missing, invalid or expired');

	const params = callback.searchParams;
	const state = params.get('state');
	if (state === null || !sameBytes(Buffer.from(state), Buffer.from(attempt.state))) {
		throw new LoginError('state does not match');
	}
	if (params.has('error')) throw new LoginError('Provider reports an error');
	if (!params.has('code')) throw new LoginError('code is missing');

	const oidc = await getOidcConfiguration(config);
	// The library needs the redirect address; host and path come from the configuration, not from the
	// request.
	const current = redirectUri(config);
	current.search = callback.search;

	let claims;
	let refreshToken;
	try {
		const tokens = await client.authorizationCodeGrant(oidc, current, {
			pkceCodeVerifier: attempt.verifier,
			expectedState: attempt.state,
			expectedNonce: attempt.nonce,
			idTokenExpected: true
		});
		claims = tokens.claims();
		refreshToken = tokens.refresh_token ?? null;
	} catch (error) {
		if (isProviderProblem(error)) {
			throw new ProviderError(`Provider gives no usable answer: ${describe(error)}`);
		}
		throw new LoginError(`Provider did not confirm the sign-in: ${describe(error)}`);
	}
	if (!claims || typeof claims.sub !== 'string' || claims.sub === '' || typeof claims.iss !== 'string') {
		throw new LoginError('ID token without issuer or sub');
	}
	return { issuer: claims.iss, sub: claims.sub, next: safeNext(attempt.next), refreshToken };
}

/**
 * Asks the provider with a refresh token. `refused`: it says that this token is no longer valid. Everything else that
 * goes wrong is `unanswered`: nothing is known about the account then.
 */
export async function refreshAccess(
	config: Config,
	refreshToken: string
): Promise<{ refreshToken: string | null } | 'refused' | 'unanswered'> {
	try {
		const tokens = await client.refreshTokenGrant(await getOidcConfiguration(config, 'anybody'), refreshToken);
		return { refreshToken: tokens.refresh_token ?? null };
	} catch (error) {
		if (error instanceof client.ResponseBodyError && error.error === 'invalid_grant') return 'refused';
		console.error('The sign-in service could not be asked about an account:', describe(error));
		return 'unanswered';
	}
}

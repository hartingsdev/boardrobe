import { createHmac, timingSafeEqual } from 'node:crypto';
import * as client from 'openid-client';
import { allowsInsecureRequests, type Config } from '#lib/server/config.js';

/**
 * Anfang der Cookies mit dem signierten Zwischenzustand. Jede laufende Anmeldung hat ihr eigenes, benannt
 * nach ihrem `state`: Meldet man sich in zwei Tabs zugleich an, nimmt keiner dem anderen seines weg.
 */
const LOGIN_COOKIE = 'bs_login';
/** Cookie, das nach dem Abmelden die nächste Anmeldung beim Anbieter erzwingt. */
export const RELOGIN_COOKIE = 'bs_relogin';
export const LOGIN_ATTEMPT_LIFETIME_S = 10 * 60;
/** So viele laufende Anmeldungen behält ein Browser, und so viele Zeichen dürfen ihre Cookies zusammen haben. */
const MAX_LOGIN_ATTEMPTS = 10;
const MAX_LOGIN_COOKIES_LENGTH = 6000;

const DEFAULT_NEXT = '/spiele';
const DISCOVERY_LIFETIME_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_S = 10;

/** Die Anmeldung ist gescheitert oder abgelaufen; die Meldung ist für Logs gedacht, nicht für Nutzer. */
export class LoginError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'LoginError';
	}
}

/** Der Anbieter ist nicht erreichbar oder liefert kein passendes Discovery-Dokument. */
export class ProviderError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'ProviderError';
	}
}

/** Die Redirect-Adresse, die beim Anbieter eingetragen sein muss. */
export function redirectUri(config: Config): URL {
	return new URL('/auth/callback', config.origin);
}

/**
 * Das Ziel nach der Anmeldung. Nur Pfade der eigenen App sind erlaubt: genau ein führender
 * Schrägstrich, keine Adresse eines anderen Hosts. Alles andere ergibt die Startseite der App.
 * Pfade unter `/auth` sind ausgeschlossen, weil sie sofort wieder eine Anmeldung beginnen würden.
 */
export function safeNext(next: string | null): string {
	if (next === null || !next.startsWith('/') || next.startsWith('//')) return DEFAULT_NEXT;
	// Der URL-Parser liest `\` wie `/` und entfernt Tabulatoren und Zeilenumbrüche, genau wie ein
	// Browser. So fällt auch `/\evil.example` oder `/<Tab>/evil.example` als fremder Host auf.
	const base = 'http://app.invalid';
	let url: URL;
	try {
		url = new URL(next, base);
	} catch {
		return DEFAULT_NEXT;
	}
	if (url.origin !== base) return DEFAULT_NEXT;
	if (url.pathname === '/auth' || url.pathname.startsWith('/auth/')) return DEFAULT_NEXT;
	// `/.//evil.example` und Verwandte werden beim Normalisieren zu `//evil.example`, und das ist
	// für den Browser eine Adresse auf einem anderen Host.
	if (url.pathname.startsWith('//')) return DEFAULT_NEXT;
	return url.pathname + url.search;
}

// --- Zwischenzustand im signierten Cookie ---------------------------------------------------

export interface LoginAttempt {
	state: string;
	nonce: string;
	/** PKCE code_verifier */
	verifier: string;
	next: string;
	/** Ablaufzeit in Millisekunden seit 1970 */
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

/** Der Zwischenzustand aus dem Cookie, oder `null`, wenn er fehlt, verändert oder abgelaufen ist. */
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

/** Name des Cookies zu einem `state`, oder `null`, wenn die App diesen Wert nie vergeben haben kann. */
export function loginCookieName(state: string | null): string | null {
	return state !== null && /^[\w-]{1,128}$/.test(state) ? `${LOGIN_COOKIE}_${state}` : null;
}

/**
 * Die Namen der Cookies, die weichen, wenn `added` hinzukommt: abgelaufene und unlesbare immer, von den
 * übrigen die ältesten, bis Anzahl und Länge passen. Abgebrochene Anmeldungen räumt sonst erst der Ablauf
 * weg, und eine zu lange Kopfzeile lehnen Server und Proxy ab.
 */
export function surplusLoginCookies(
	config: Config,
	cookies: { name: string; value: string }[],
	added: { name: string; value: string },
	now: Date
): string[] {
	const length = ({ name, value }: { name: string; value: string }) => name.length + value.length + 3;
	const attempts = cookies
		.filter(({ name }) => name !== added.name && /^bs_login(_[\w-]+)?$/.test(name))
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

// --- Anbieter ------------------------------------------------------------------------------

const discovered = new WeakMap<Config, { at: number; configuration: Promise<client.Configuration> }>();

/**
 * Die Einstellungen des Anbieters aus dessen Discovery-Dokument. `OIDC_ISSUER` bestimmt, wo es
 * liegt, und das Dokument muss denselben Aussteller nennen, sonst wird es abgelehnt. Das Ergebnis
 * wird eine Stunde zwischengespeichert; Fehlschläge nicht.
 */
export function getOidcConfiguration(config: Config, now = Date.now()): Promise<client.Configuration> {
	const cached = discovered.get(config);
	if (cached && now - cached.at < DISCOVERY_LIFETIME_MS) return cached.configuration;

	const configuration = client
		.discovery(
			config.oidcIssuer,
			config.oidcClientId,
			config.oidcClientSecret,
			// Jeder Anbieter muss client_secret_basic unterstützen (RFC 6749, 2.3.1).
			client.ClientSecretBasic(config.oidcClientSecret),
			{
				timeout: REQUEST_TIMEOUT_S,
				execute: [
					...(allowsInsecureRequests(config.oidcIssuer) ? [client.allowInsecureRequests] : []),
					// Die Signatur des ID-Tokens gegen das JWKS des Anbieters prüfen. Ohne das genügt der
					// TLS-Kanal zum Token-Endpunkt (OIDC Core 3.1.3.7); wir wollen beides.
					client.enableNonRepudiationChecks
				]
			}
		)
		.catch((error: unknown) => {
			if (discovered.get(config)?.configuration === configuration) discovered.delete(config);
			throw new ProviderError(`Discovery fehlgeschlagen: ${describe(error)}`);
		});
	discovered.set(config, { at: now, configuration });
	return configuration;
}

// Antworten des Token-Endpunkts und Fehlercodes der Bibliothek, bei denen nicht die Person etwas
// falsch gemacht hat, sondern der Anbieter nicht antwortet, zu langsam oder kaputt ist oder die App
// bei ihm falsch eingerichtet ist (etwa ein falscher Client-Schlüssel: invalid_client).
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

/** Ist ein Fehler aus `authorizationCodeGrant` Sache des Anbieters, nicht der Person? */
function isProviderProblem(error: unknown): boolean {
	if (error instanceof client.ResponseBodyError) {
		return error.status >= 500 || PROVIDER_ERRORS.has(error.error);
	}
	if (error instanceof client.AuthorizationResponseError) return false;
	if (error instanceof client.ClientError) {
		return error.code === undefined || PROVIDER_CODES.has(error.code);
	}
	// TypeError „fetch failed“ (keine Verbindung) und alles Unerwartete.
	return true;
}

/** Fehler der Bibliothek ohne ihre Details: die können Antworten des Anbieters enthalten. */
function describe(error: unknown): string {
	if (error instanceof Error) {
		const code = (error as { code?: unknown }).code;
		return typeof code === 'string' ? `${error.name} (${code})` : error.name;
	}
	return 'unbekannter Fehler';
}

// --- Ablauf --------------------------------------------------------------------------------

/**
 * Beginnt eine Anmeldung: Authorization Code mit PKCE (S256), `state` und `nonce`, Scope `openid`.
 * `url` ist die Adresse beim Anbieter, `cookie` der signierte Zwischenzustand, der 10 Minuten gilt,
 * `cookieName` der Name dafür.
 * Mit `forceLogin` verlangt der Anbieter eine neue Anmeldung, auch wenn er die Person noch kennt.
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
		scope: 'openid',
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
 * Schließt eine Anmeldung ab. `callback` ist die Adresse, mit der der Anbieter zurückleitet,
 * `cookie` der Zwischenzustand aus `startLogin`. Geprüft werden `state`, `nonce`, PKCE, Aussteller
 * und Signatur des ID-Tokens. Das Ergebnis nennt Aussteller und `sub` aus dem ID-Token.
 * Wirft `LoginError` für alles, was die Person durch eine neue Anmeldung beheben kann, und
 * `ProviderError`, wenn der Anbieter nicht erreichbar ist.
 */
export async function finishLogin(
	config: Config,
	callback: URL,
	cookie: string | undefined,
	now: Date
): Promise<{ issuer: string; sub: string; next: string }> {
	const attempt = openLoginAttempt(config, cookie, now);
	if (!attempt) throw new LoginError('Zwischenzustand fehlt, ist ungültig oder abgelaufen');

	const params = callback.searchParams;
	const state = params.get('state');
	if (state === null || !sameBytes(Buffer.from(state), Buffer.from(attempt.state))) {
		throw new LoginError('state passt nicht');
	}
	if (params.has('error')) throw new LoginError('Anbieter meldet einen Fehler');
	if (!params.has('code')) throw new LoginError('code fehlt');

	const oidc = await getOidcConfiguration(config);
	// Die Bibliothek braucht die Redirect-Adresse; Host und Pfad stammen aus der Konfiguration,
	// nicht aus der Anfrage.
	const current = redirectUri(config);
	current.search = callback.search;

	let claims;
	try {
		const tokens = await client.authorizationCodeGrant(oidc, current, {
			pkceCodeVerifier: attempt.verifier,
			expectedState: attempt.state,
			expectedNonce: attempt.nonce,
			idTokenExpected: true
		});
		claims = tokens.claims();
	} catch (error) {
		if (isProviderProblem(error)) {
			throw new ProviderError(`Anbieter antwortet nicht brauchbar: ${describe(error)}`);
		}
		throw new LoginError(`Anbieter hat die Anmeldung nicht bestätigt: ${describe(error)}`);
	}
	if (!claims || typeof claims.sub !== 'string' || claims.sub === '' || typeof claims.iss !== 'string') {
		throw new LoginError('ID-Token ohne Aussteller oder sub');
	}
	return { issuer: claims.iss, sub: claims.sub, next: safeNext(attempt.next) };
}

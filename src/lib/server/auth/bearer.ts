import {
	createRemoteJWKSet,
	decodeProtectedHeader,
	errors,
	jwtVerify,
	type JWTPayload,
	type JWTVerifyGetKey
} from 'jose';
import type { Configuration } from 'openid-client';
import { callerForKey, isKey, type Caller } from '#lib/server/auth/keys.js';
import { getOidcConfiguration, ProviderError } from '#lib/server/auth/oidc.js';
import { accountFor } from '#lib/server/auth/session.js';
import { allowsInsecureRequests, type Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

export type { Caller };

// Nur asymmetrische Verfahren: `none` und HMAC könnte auch jemand ohne den Schlüssel des Anbieters
// erzeugen.
const ALGORITHMS = [
	'RS256',
	'RS384',
	'RS512',
	'PS256',
	'PS384',
	'PS512',
	'ES256',
	'ES384',
	'ES512',
	'EdDSA',
	'Ed25519'
];
const CLOCK_TOLERANCE_S = 30;

/**
 * Das Konto zu einem `Authorization`-Header mit persönlichem Schlüssel oder Zugriffstoken (JWT) des
 * OIDC-Anbieters. `null` heißt: kein oder kein gültiges Token. Wirft `ProviderError`, wenn sich ein
 * JWT nicht prüfen lässt, weil der Anbieter nicht erreichbar ist; Schlüssel brauchen ihn nicht.
 */
export async function authenticateBearer(
	db: Database,
	config: Config,
	header: string | null
): Promise<Caller | null> {
	const token = /^Bearer +(\S+)$/i.exec(header?.trim() ?? '')?.[1];
	if (!token) return null;
	if (isKey(token)) return callerForKey(db, token, new Date());

	const type = jwtType(token);
	if (type === null) return null;
	const claims = await verifyJwt(config, token);
	if (!claims || isIdToken(type, claims)) return null;
	// Aussteller wie beim Web-Login: genau der Text aus dem Token, der dem Discovery-Dokument gleicht.
	return { accountId: accountFor(db, claims.iss, claims.sub), readOnly: false };
}

/**
 * Die Art des Tokens laut Kopf (`typ`), oder `null`, wenn es kein JWT mit erlaubtem Verfahren ist
 * oder sich als etwas anderes als ein Zugriffstoken ausweist. Braucht den Anbieter nicht.
 */
function jwtType(token: string): 'at+jwt' | 'jwt' | null {
	if (token.split('.').length !== 3) return null;
	try {
		const { alg, typ } = decodeProtectedHeader(token);
		if (typeof alg !== 'string' || !ALGORITHMS.includes(alg)) return null;
		const type = (typ ?? 'JWT').toLowerCase().replace(/^application\//, '');
		return type === 'at+jwt' || type === 'jwt' ? type : null;
	} catch {
		return null;
	}
}

/**
 * Ist es ein ID-Token? `at_hash` ist die Prüfsumme des zugehörigen Zugriffstokens, ein
 * Zugriffstoken kann seine eigene nicht enthalten. Mehr unterscheidet die beiden nicht verlässlich,
 * wenn der Anbieter Zugriffstokens nicht als `at+jwt` (RFC 9068) kennzeichnet.
 */
function isIdToken(type: 'at+jwt' | 'jwt', claims: JWTPayload): boolean {
	return type !== 'at+jwt' && claims.at_hash !== undefined;
}

/** Prüft Signatur, Aussteller, Empfänger und Zeiten. `null`, wenn das Token nicht gilt. */
async function verifyJwt(
	config: Config,
	token: string
): Promise<(JWTPayload & { iss: string; sub: string }) | null> {
	const oidc = await getOidcConfiguration(config);
	const { issuer } = oidc.serverMetadata();
	try {
		const { payload } = await jwtVerify(token, keysOf(config, oidc), {
			algorithms: ALGORITHMS,
			issuer,
			audience: config.mcpAudiences,
			clockTolerance: CLOCK_TOLERANCE_S,
			requiredClaims: ['exp', 'sub']
		});
		if (typeof payload.sub !== 'string' || payload.sub === '') return null;
		return { ...payload, iss: issuer, sub: payload.sub };
	} catch (error) {
		if (error instanceof errors.JOSEError) return null;
		throw error;
	}
}

const keySets = new WeakMap<Configuration, JWTVerifyGetKey>();

/**
 * Die Signaturschlüssel des Anbieters aus dem JWKS. jose speichert sie zwischen und lädt sie bei
 * unbekannter `kid` neu. Lädt das JWKS nicht, ist das ein `ProviderError` und kein ungültiges Token.
 */
function keysOf(config: Config, oidc: Configuration): JWTVerifyGetKey {
	const cached = keySets.get(oidc);
	if (cached) return cached;

	const uri = oidc.serverMetadata().jwks_uri;
	if (!uri) throw new ProviderError('Discovery-Dokument ohne jwks_uri');
	const url = new URL(uri);
	if (url.protocol !== 'https:' && !allowsInsecureRequests(config.oidcIssuer)) {
		throw new ProviderError('jwks_uri muss https verwenden');
	}
	const remote = createRemoteJWKSet(url);
	const keys: JWTVerifyGetKey = async (header, jws) => {
		try {
			return await remote(header, jws);
		} catch (error) {
			if (
				error instanceof errors.JWKSNoMatchingKey ||
				error instanceof errors.JWKSMultipleMatchingKeys
			) {
				throw error;
			}
			throw new ProviderError(`JWKS nicht ladbar: ${(error as Error).name}`);
		}
	};
	keySets.set(oidc, keys);
	return keys;
}

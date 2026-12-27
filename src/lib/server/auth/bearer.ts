import {
	createRemoteJWKSet,
	decodeJwt,
	decodeProtectedHeader,
	errors,
	jwtVerify,
	type JWTPayload,
	type JWTVerifyGetKey
} from 'jose';
import type { Configuration } from 'openid-client';
import { isConfirmed } from '#lib/server/auth/confirm.js';
import { callerForKey, isKey, KeyUnconfirmedError, type Caller } from '#lib/server/auth/keys.js';
import { getMcpOidcConfiguration, getOidcConfiguration, ProviderError } from '#lib/server/auth/oidc.js';
import { accountFor } from '#lib/server/auth/session.js';
import { allowsInsecureRequests, type Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

export type { Caller };

// Asymmetric algorithms only: `none` and HMAC could also be produced by someone without the provider's
// key.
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
 * The account for an `Authorization` header with a personal key or an access token (JWT) of the OIDC
 * provider. `null` means: no token or no valid one. Throws `ProviderError` if a JWT cannot be checked
 * because the provider cannot be reached; keys do not need it. Throws `KeyExpiredError` for a key that was valid once.
 */
export async function authenticateBearer(
	db: Database,
	config: Config,
	header: string | null
): Promise<Caller | null> {
	const token = /^Bearer +(\S+)$/i.exec(header?.trim() ?? '')?.[1];
	if (!token) return null;
	if (isKey(token)) {
		const now = new Date();
		const caller = callerForKey(db, token, now);
		if (caller && !(await isConfirmed(db, config, caller.owner, now))) throw new KeyUnconfirmedError();
		return caller;
	}

	const type = jwtType(token);
	if (type === null) return null;
	const claims = await verifyJwt(config, token);
	if (!claims || isIdToken(type, claims)) return null;
	return { owner: accountFor(db, claims.accountIssuer, claims.sub), readOnly: false };
}

/**
 * The kind of token according to its header (`typ`), or `null` if it is not a JWT with an allowed
 * algorithm or declares itself to be something other than an access token. Does not need the provider.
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
 * Is it an ID token? `at_hash` is the checksum of the access token that goes with it; an access token
 * cannot contain its own. Nothing else tells the two apart reliably if the provider does not mark access
 * tokens as `at+jwt` (RFC 9068).
 */
function isIdToken(type: 'at+jwt' | 'jwt', claims: JWTPayload): boolean {
	return type !== 'at+jwt' && claims.at_hash !== undefined;
}

interface Source {
	oidc: Configuration;
	/** The issuer that has to be in the token, as the discovery document writes it. */
	issuer: string;
	/** The address the issuer was configured with. */
	address: URL;
	audiences: string[];
}

/**
 * Where the token claims to come from, `null` if from nowhere allowed. The claim is not checked yet; it
 * only decides whose keys and audiences apply, so that those of two issuers never mix.
 */
async function sourceOf(config: Config, token: string): Promise<Source | null> {
	let claimed: string | undefined;
	try {
		claimed = decodeJwt(token).iss;
	} catch {
		return null;
	}
	const { mcpClient } = config;
	if (mcpClient) {
		const oidc = await getMcpOidcConfiguration(mcpClient);
		const { issuer } = oidc.serverMetadata();
		if (claimed === issuer) {
			return { oidc, issuer, address: mcpClient.issuer, audiences: mcpClient.audiences };
		}
	}
	if (config.acceptsWebClientTokens) {
		const oidc = await getOidcConfiguration(config, 'anybody');
		const { issuer } = oidc.serverMetadata();
		if (claimed === issuer) {
			return { oidc, issuer, address: config.oidcIssuer, audiences: config.mcpAudiences };
		}
	}
	return null;
}

/** Checks signature, issuer, audience and times. `null` if the token is not valid. */
async function verifyJwt(
	config: Config,
	token: string
): Promise<(JWTPayload & { sub: string; accountIssuer: string }) | null> {
	const source = await sourceOf(config, token);
	if (!source) return null;
	const { oidc, issuer, address, audiences } = source;
	try {
		const { payload } = await jwtVerify(token, keysOf(address, oidc), {
			algorithms: ALGORITHMS,
			issuer,
			audience: audiences,
			clockTolerance: CLOCK_TOLERANCE_S,
			requiredClaims: ['exp', 'sub']
		});
		if (typeof payload.sub !== 'string' || payload.sub === '') return null;
		// Accounts always belong to the issuer of the web sign-in, spelled as in its discovery document. The
		// operator vouches with `MCP_OIDC_ISSUER` that `sub` means the same person at both issuers.
		const accountIssuer = (await getOidcConfiguration(config, 'anybody')).serverMetadata().issuer;
		return { ...payload, sub: payload.sub, accountIssuer };
	} catch (error) {
		if (error instanceof errors.JOSEError) return null;
		throw error;
	}
}

const keySets = new WeakMap<Configuration, JWTVerifyGetKey>();

/**
 * The provider's signing keys from the JWKS. jose caches them and reloads them for an unknown `kid`.
 * If the JWKS cannot be loaded, that is a `ProviderError` and not an invalid token.
 */
function keysOf(issuer: URL, oidc: Configuration): JWTVerifyGetKey {
	const cached = keySets.get(oidc);
	if (cached) return cached;

	const uri = oidc.serverMetadata().jwks_uri;
	if (!uri) throw new ProviderError('Discovery document without jwks_uri');
	const url = new URL(uri);
	if (url.protocol !== 'https:' && !allowsInsecureRequests(issuer)) {
		throw new ProviderError('jwks_uri must use https');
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
			throw new ProviderError(`JWKS cannot be loaded: ${(error as Error).name}`);
		}
	};
	keySets.set(oidc, keys);
	return keys;
}

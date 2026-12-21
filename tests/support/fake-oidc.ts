// Fake provider for error cases that the test service in oidc.ts cannot produce: a token endpoint with any
// answer or with none, ID tokens with someone else's signature, a JWKS that does not load. Only discovery,
// token endpoint and JWKS; there is no login page. Runs on 127.0.0.1.
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeReply {
	status: number;
	contentType?: string;
	body: string;
}

export interface FakeOidc {
	issuer: string;
	/** Answer of the token endpoint; `'hang'` never answers the request. */
	token: (request: IncomingMessage) => FakeReply | 'hang';
	/** Status of the answer of the discovery endpoint; `'hang'` never answers the request. */
	discovery: number | 'hang';
	/** Status of the answer of the JWKS endpoint; 200 returns the public key. */
	jwksStatus: number;
	/**
	 * An RS256 ID token. `listed` is signed with the key that the JWKS names, `unlisted` with a different one
	 * but carrying the same `kid`. `header` adds or replaces header fields.
	 */
	idToken(
		claims: Record<string, unknown>,
		key?: 'listed' | 'unlisted',
		header?: Record<string, unknown>
	): string;
	/** The paths of all requests so far. */
	requests: string[];
	/** Breaks off everything that still waits for an answer. */
	dropConnections(): Promise<void>;
	stop(): Promise<void>;
}

const keyPair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function signJwt(
	claims: Record<string, unknown>,
	privateKey: KeyObject,
	header: Record<string, unknown>
): string {
	const signingInput = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'listed', ...header })}.${encode(claims)}`;
	const signature = sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
	return `${signingInput}.${signature.toString('base64url')}`;
}

export async function startFakeOidc(): Promise<FakeOidc> {
	const listed = keyPair();
	const unlisted = keyPair();
	const server = createServer((request, response) => {
		const reply = (status: number, body: unknown, contentType = 'application/json') => {
			response.writeHead(status, { 'content-type': contentType });
			response.end(typeof body === 'string' ? body : JSON.stringify(body));
		};
		fake.requests.push(request.url ?? '');
		if (request.url === '/.well-known/openid-configuration') {
			if (fake.discovery === 'hang') return;
			if (fake.discovery !== 200) return reply(fake.discovery, { error: 'server_error' });
			reply(200, {
				issuer: fake.issuer,
				authorization_endpoint: `${fake.issuer}/auth`,
				token_endpoint: `${fake.issuer}/token`,
				jwks_uri: `${fake.issuer}/jwks`,
				response_types_supported: ['code'],
				subject_types_supported: ['public'],
				id_token_signing_alg_values_supported: ['RS256'],
				token_endpoint_auth_methods_supported: ['client_secret_basic']
			});
		} else if (request.url === '/jwks') {
			if (fake.jwksStatus !== 200) return reply(fake.jwksStatus, { error: 'server_error' });
			const jwk = listed.publicKey.export({ format: 'jwk' });
			reply(200, { keys: [{ ...jwk, kid: 'listed', use: 'sig', alg: 'RS256' }] });
		} else if (request.url === '/token' && request.method === 'POST') {
			const answer = fake.token(request);
			if (answer === 'hang') return;
			reply(answer.status, answer.body, answer.contentType);
		} else {
			reply(404, { error: 'not_found' });
		}
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', resolve);
	});

	const fake: FakeOidc = {
		issuer: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		token: () => ({ status: 500, body: '{"error":"server_error"}' }),
		discovery: 200,
		jwksStatus: 200,
		idToken: (claims, key = 'listed', header = {}) =>
			signJwt(claims, (key === 'listed' ? listed : unlisted).privateKey, header),
		requests: [],
		dropConnections: async () => server.closeAllConnections(),
		stop: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			})
	};
	return fake;
}

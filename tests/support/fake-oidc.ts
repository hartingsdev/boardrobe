// Falscher Anbieter für Fehlerfälle, die der Testdienst in oidc.ts nicht erzeugen kann: Token-Endpunkt
// mit beliebiger Antwort oder ohne Antwort, ID-Tokens mit fremder Signatur, JWKS, das nicht lädt.
// Nur Discovery, Token-Endpunkt und JWKS; eine Anmeldeseite gibt es nicht. Läuft auf 127.0.0.1.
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
	/** Antwort des Token-Endpunkts; `'hang'` beantwortet die Anfrage nie. */
	token: (request: IncomingMessage) => FakeReply | 'hang';
	/** Status der Antwort des JWKS-Endpunkts, 200 liefert den öffentlichen Schlüssel. */
	jwksStatus: number;
	/**
	 * Ein RS256-ID-Token. `listed` ist mit dem Schlüssel signiert, den das JWKS nennt, `unlisted`
	 * mit einem anderen, trägt aber dieselbe `kid`. `header` ergänzt oder ersetzt Kopffelder.
	 */
	idToken(
		claims: Record<string, unknown>,
		key?: 'listed' | 'unlisted',
		header?: Record<string, unknown>
	): string;
	/** Die Pfade aller bisherigen Anfragen. */
	requests: string[];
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
		jwksStatus: 200,
		idToken: (claims, key = 'listed', header = {}) =>
			signJwt(claims, (key === 'listed' ? listed : unlisted).privateKey, header),
		requests: [],
		stop: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			})
	};
	return fake;
}

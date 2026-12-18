// Testdienst: ein kleiner OpenID-Connect-Anbieter auf Basis von `oidc-provider`.
// Wird von den Tests und von `npm run dev:oidc` benutzt. Läuft mit Node ohne Build, darum keine
// `#lib`-Importe und kein TypeScript, das Node nicht selbst entfernen kann.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import Provider from 'oidc-provider';
import * as client from 'openid-client';

/** Der Client, den der Testdienst kennt. Die Browsertests setzen dieselben Werte in die App. */
export const testClient = {
	clientId: 'brettspiele-test',
	clientSecret: 'test-geheimnis',
	redirectUris: ['http://127.0.0.1:4173/auth/callback']
};

export interface TestOidcOptions {
	clientId?: string;
	clientSecret?: string;
	redirectUris?: string[];
	/** Empfänger (`aud`) der Zugriffstokens, Standard: die Client-ID. */
	accessTokenAudience?: string;
}

export interface TestOidc {
	issuer: string;
	stop(): Promise<void>;
}

const escapeHtml = (text: string) =>
	text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function createProvider(
	issuer: string,
	clientId: string,
	clientSecret: string,
	redirectUris: string[],
	accessTokenAudience: string
): Provider {
	// Der Anbieter warnt beim Anlegen, dass Speicher und Schlüssel nur für Entwicklung taugen.
	// Genau das ist hier gewollt; die Warnungen würden nur die Ausgabe der Tests füllen.
	const warn = console.warn;
	console.warn = () => {};
	try {
		return new Provider(issuer, {
			clients: [
				{
					client_id: clientId,
					client_secret: clientSecret,
					redirect_uris: redirectUris,
					response_types: ['code'],
					grant_types: ['authorization_code'],
					token_endpoint_auth_method: 'client_secret_basic'
				}
			],
			features: {
				devInteractions: { enabled: false },
				// Ohne Ressource wären die Zugriffstokens nicht lesbar (kein JWT).
				resourceIndicators: {
					enabled: true,
					defaultResource: () => `${issuer}/api`,
					useGrantedResource: () => true,
					getResourceServerInfo: () => ({
						scope: 'openid',
						audience: accessTokenAudience,
						accessTokenFormat: 'jwt',
						jwt: { sign: { alg: 'RS256' } }
					})
				}
			},
			pkce: { required: () => true },
			cookies: { keys: ['nur-fuer-tests-nicht-geheim'] },
			findAccount: async (_ctx: unknown, id: string) => ({
				accountId: id,
				claims: async () => ({ sub: id })
			}),
			interactions: {
				url: (_ctx: unknown, interaction: { uid: string }) => `/interaction/${interaction.uid}`
			},
			// Ohne Zustimmungsseite: die Anmeldung gilt zugleich als Zustimmung.
			loadExistingGrant: async (ctx: { oidc: any }) => {
				const existing =
					ctx.oidc.result?.consent?.grantId ||
					ctx.oidc.session.grantIdFor(ctx.oidc.client.clientId);
				if (existing) return ctx.oidc.provider.Grant.find(existing);
				const grant = new ctx.oidc.provider.Grant({
					clientId: ctx.oidc.client.clientId,
					accountId: ctx.oidc.session.accountId
				});
				grant.addOIDCScope('openid');
				for (const resource of Object.keys(ctx.oidc.resourceServers ?? {})) {
					grant.addResourceScope(resource, 'openid');
				}
				await grant.save();
				return grant;
			}
		});
	} finally {
		console.warn = warn;
	}
}

/**
 * Startet den Testdienst auf `127.0.0.1:port` (0 = freier Port). `users` sind die Namen, die auf der
 * Anmeldeseite zur Wahl stehen; der Name ist zugleich der `sub`. Der Anbieter verlangt PKCE und
 * stellt Zugriffstokens (JWT) und ID-Tokens mit RS256 aus.
 */
export async function startOidc(
	port: number,
	users: string[],
	options: TestOidcOptions = {}
): Promise<TestOidc> {
	const clientId = options.clientId ?? testClient.clientId;
	const clientSecret = options.clientSecret ?? testClient.clientSecret;
	const redirectUris = options.redirectUris ?? testClient.redirectUris;

	// Der Anbieter muss seine Adresse schon beim Anlegen kennen, also zuerst den Port klären.
	const server = createServer((request, response) => {
		handle(request, response).catch((error: Error) => {
			console.error('Testdienst:', error.message);
			if (!response.headersSent) response.writeHead(500);
			response.end();
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, '127.0.0.1', resolve);
	});
	const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	const provider = createProvider(
		issuer,
		clientId,
		clientSecret,
		redirectUris,
		options.accessTokenAudience ?? clientId
	);
	const providerHandler = provider.callback();

	async function handle(request: IncomingMessage, response: ServerResponse) {
		const url = new URL(request.url ?? '/', issuer);
		const interaction = url.pathname.match(/^\/interaction\/([^/]+)(\/login)?$/);
		if (!interaction) return providerHandler(request, response);

		const details = await provider.interactionDetails(request, response);
		if (request.method === 'POST' && interaction[2]) {
			const user = (await readForm(request)).get('user') ?? '';
			if (!users.includes(user)) {
				response.writeHead(400).end('Unbekannter Nutzer');
				return;
			}
			await provider.interactionFinished(
				request,
				response,
				{ login: { accountId: user } },
				{ mergeWithLastSubmission: false }
			);
			return;
		}
		const buttons = users
			.map(
				(user) =>
					`<form method="post" action="/interaction/${escapeHtml(details.uid)}/login">` +
					`<button name="user" value="${escapeHtml(user)}">${escapeHtml(user)}</button></form>`
			)
			.join('');
		response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
		response.end(
			`<!doctype html><html lang="de"><meta charset="utf-8"><title>Testanmeldung</title>` +
				`<h1>Testanmeldung</h1>${buttons}</html>`
		);
	}

	return {
		issuer,
		stop: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			})
	};
}

/**
 * Meldet `user` beim Testdienst an, ohne Browser: folgt der Anfrage der App bis zur Weiterleitung
 * auf die Redirect-Adresse und liefert diese Adresse (mit `code` und `state`) zurück, ohne sie
 * aufzurufen.
 */
export async function loginAtProvider(authorizationUrl: URL, user: string): Promise<URL> {
	const jar = new Map<string, string>();
	const send = async (url: URL, init: RequestInit = {}) => {
		const headers = new Headers(init.headers);
		if (jar.size > 0) {
			headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '));
		}
		const response = await fetch(url, { ...init, headers, redirect: 'manual' });
		for (const line of response.headers.getSetCookie()) {
			const [pair] = line.split(';');
			const at = pair.indexOf('=');
			const name = pair.slice(0, at);
			const value = pair.slice(at + 1);
			if (value === '') jar.delete(name);
			else jar.set(name, value);
		}
		return response;
	};
	const next = (response: Response, from: URL) => new URL(response.headers.get('location')!, from);

	// 1. Anfrage der App → Weiterleitung auf die Anmeldeseite
	let response = await send(authorizationUrl);
	let url = next(response, authorizationUrl);
	// 2. Anmeldeseite lesen (wie ein Browser) und das Formular für `user` absenden
	const page = await send(url);
	const html = await page.text();
	const action = html.match(new RegExp(`action="([^"]+)"><button name="user" value="${user}"`))?.[1];
	if (!action) throw new Error(`Nutzer ${user} steht auf der Testanmeldung nicht zur Wahl`);
	const loginUrl = new URL(action, url);
	response = await send(loginUrl, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ user })
	});
	// 3. Weiter, bis die Redirect-Adresse der App kommt
	let current = loginUrl;
	for (let hops = 0; hops < 10; hops++) {
		url = next(response, current);
		if (url.origin !== authorizationUrl.origin) return url;
		current = url;
		response = await send(url);
	}
	throw new Error('Zu viele Weiterleitungen beim Testdienst');
}

/** Meldet `user` beim Testdienst an, wie ein KI-Programm es täte, und liefert dessen Tokens. */
export async function tokensFor(
	issuer: string,
	user: string
): Promise<{ accessToken: string; idToken: string }> {
	const oidc = await client.discovery(
		new URL(issuer),
		testClient.clientId,
		testClient.clientSecret,
		client.ClientSecretBasic(testClient.clientSecret),
		{ execute: [client.allowInsecureRequests] }
	);
	const verifier = client.randomPKCECodeVerifier();
	const url = client.buildAuthorizationUrl(oidc, {
		redirect_uri: testClient.redirectUris[0],
		scope: 'openid',
		code_challenge: await client.calculatePKCECodeChallenge(verifier),
		code_challenge_method: 'S256'
	});
	const callback = await loginAtProvider(url, user);
	const tokens = await client.authorizationCodeGrant(oidc, callback, {
		pkceCodeVerifier: verifier,
		idTokenExpected: true
	});
	return { accessToken: tokens.access_token, idToken: tokens.id_token! };
}

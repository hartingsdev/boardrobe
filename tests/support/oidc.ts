// Test service: a small OpenID Connect provider based on `oidc-provider`.
// Used by the tests and by `npm run dev:oidc`. Runs with Node without a build, hence no `#lib` imports and
// no TypeScript that Node cannot strip by itself.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import Provider from 'oidc-provider';
import * as client from 'openid-client';
import { app } from './ports.ts';

/** The client the test service knows. The browser tests put the same values into the app. */
export const testClient = {
	clientId: 'boardrobe-test',
	clientSecret: 'test-secret',
	redirectUris: [`${app}/auth/callback`]
};

/** The separate client for agents, as in docs/operations.md: public and only for Claude. */
export const testAgentClient = {
	clientId: 'boardrobe-agent',
	redirectUris: ['https://claude.ai/api/mcp/auth_callback']
};

export interface TestOidcOptions {
	clientId?: string;
	/** `null`: a public client without a secret. */
	clientSecret?: string | null;
	redirectUris?: string[];
	/** Audience (`aud`) of the access tokens, default: the client id. */
	accessTokenAudience?: string;
}

export interface TestOidc {
	issuer: string;
	/** From now on the account of `user` is disabled here. */
	disable(user: string): void;
	enable(user: string): void;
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
	clientSecret: string | null,
	redirectUris: string[],
	accessTokenAudience: string,
	disabled: Set<string>
): Provider {
	// On creation the provider warns that storage and keys are fit only for development. That is exactly
	// what is wanted here; the warnings would only fill the output of the tests.
	const warn = console.warn;
	console.warn = () => {};
	try {
		return new Provider(issuer, {
			clients: [
				{
					client_id: clientId,
					...(clientSecret === null ? {} : { client_secret: clientSecret }),
					redirect_uris: redirectUris,
					response_types: ['code'],
					grant_types: ['authorization_code', 'refresh_token'],
					token_endpoint_auth_method: clientSecret === null ? 'none' : 'client_secret_basic'
				}
			],
			features: {
				devInteractions: { enabled: false },
				// Without a resource the access tokens would not be readable (no JWT).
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
			// Like the providers in use: a refresh token that outlasts the session at the provider, refused for a disabled account.
			issueRefreshToken: async () => true,
			expiresWithSession: async () => false,
			cookies: { keys: ['for-tests-only-not-secret'] },
			findAccount: async (_ctx: unknown, id: string) =>
				disabled.has(id) ? undefined : { accountId: id, claims: async () => ({ sub: id }) },
			interactions: {
				url: (_ctx: unknown, interaction: { uid: string }) => `/interaction/${interaction.uid}`
			},
			// Without a consent page: signing in also counts as consent.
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
 * Starts the test service on `127.0.0.1:port` (0 = free port). `users` are the names to choose from on the
 * login page; the name is also the `sub`. The provider demands PKCE and issues access tokens (JWT) and ID
 * tokens with RS256.
 */
export async function startOidc(
	port: number,
	users: string[],
	options: TestOidcOptions = {}
): Promise<TestOidc> {
	const clientId = options.clientId ?? testClient.clientId;
	const clientSecret = options.clientSecret === undefined ? testClient.clientSecret : options.clientSecret;
	const redirectUris = options.redirectUris ?? testClient.redirectUris;

	// The provider has to know its address when it is created, so settle the port first.
	const server = createServer((request, response) => {
		handle(request, response).catch((error: Error) => {
			console.error('Test service:', error.message);
			if (!response.headersSent) response.writeHead(500);
			response.end();
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, '127.0.0.1', resolve);
	});
	const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	const disabled = new Set<string>();
	const provider = createProvider(
		issuer,
		clientId,
		clientSecret,
		redirectUris,
		options.accessTokenAudience ?? clientId,
		disabled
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
				response.writeHead(400).end('Unknown user');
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
			`<!doctype html><html lang="en"><meta charset="utf-8"><title>Test sign-in</title>` +
				`<h1>Test sign-in</h1>${buttons}</html>`
		);
	}

	return {
		issuer,
		disable: (user) => void disabled.add(user),
		enable: (user) => void disabled.delete(user),
		stop: () =>
			new Promise<void>((resolve) => {
				server.close(() => resolve());
				server.closeAllConnections();
			})
	};
}

/**
 * A second service with the separate client for agents, on a port of its own, because the app tells the two clients
 * apart by their issuer.
 */
export const startAgentOidc = (port: number, users: string[]): Promise<TestOidc> =>
	startOidc(port, users, { ...testAgentClient, clientSecret: null });

/**
 * Signs `user` in at the test service without a browser: follows the app's request up to the redirect to
 * the redirect address and returns that address (with `code` and `state`) without calling it.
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

	// 1. Request of the app → redirect to the login page
	let response = await send(authorizationUrl);
	let url = next(response, authorizationUrl);
	// 2. Read the login page (like a browser) and submit the form for `user`
	const page = await send(url);
	const html = await page.text();
	const action = html.match(new RegExp(`action="([^"]+)"><button name="user" value="${user}"`))?.[1];
	if (!action) throw new Error(`User ${user} is not among the choices of the test sign-in`);
	const loginUrl = new URL(action, url);
	response = await send(loginUrl, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ user })
	});
	// 3. Go on until the redirect address of the app comes up
	let current = loginUrl;
	for (let hops = 0; hops < 10; hops++) {
		url = next(response, current);
		if (url.origin !== authorizationUrl.origin) return url;
		current = url;
		response = await send(url);
	}
	throw new Error('Too many redirects at the test service');
}

/** Signs `user` in at the test service as an AI program would, and returns the tokens. */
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

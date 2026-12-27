import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createSession } from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { chooseLanguage } from '#lib/server/domain/account.js';
import { testDb } from '../support/db';

const configFor = (origin: string) =>
	loadConfig({
		ORIGIN: origin,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
		SESSION_SECRET: 'x'.repeat(32)
	});

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));
vi.mock('#lib/server/backup-schedule.js', () => ({ startBackups: vi.fn() }));
vi.mock('#lib/server/auth/confirm.js', async (original) => ({ ...(await original<object>()), startAccountChecks: vi.fn() }));
vi.mock('#lib/server/images.js', () => ({ cleanUpImages: vi.fn() }));
vi.mock('#lib/server/auth/links.js', () => ({ cleanUpLinks: vi.fn() }));
// `building` is true during the build, `dev` in the development server; here each test can switch them.
const environment = vi.hoisted(() => ({ building: false, dev: false }));
vi.mock('$app/env', () => ({
	get building() {
		return environment.building;
	},
	get dev() {
		return environment.dev;
	}
}));

import { cleanUpLinks } from '#lib/server/auth/links.js';
import { startBackups } from '#lib/server/backup-schedule.js';
import { startAccountChecks } from '#lib/server/auth/confirm.js';
import { cleanUpImages } from '#lib/server/images.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Owner } from '#lib/server/scope.js';
import { handle, handleError, init } from '../../src/hooks.server';

function call(options: {
	routeId: string | null;
	url?: string;
	method?: string;
	/** Value of the session cookie */
	cookie?: string;
	/** Name under which the cookie arrives; default brb_session */
	cookieName?: string;
	headers?: Record<string, string>;
	body?: string | Uint8Array;
	/** What `resolve` does; default: answer “ok”. */
	resolve?: (event: RequestEvent) => Promise<Response>;
}) {
	const url = new URL(options.url ?? 'http://127.0.0.1:4173/games');
	const locals: { owner?: Owner | null } = {};
	const event = {
		url,
		locals,
		route: { id: options.routeId },
		request: new Request(url, {
			method: options.method ?? 'GET',
			headers: options.headers,
			body: options.body as BodyInit | undefined
		}),
		cookies: {
			get: (name: string) => (name === (options.cookieName ?? 'brb_session') ? options.cookie : undefined)
		}
	} as unknown as RequestEvent;
	const resolve = vi.fn(options.resolve ?? (async () => new Response('ok')));
	return { response: handle({ event, resolve }) as Promise<Response>, locals, resolve };
}

describe('handle', () => {
	let fixture: ReturnType<typeof testDb>;

	beforeEach(() => {
		fixture = testDb();
		vi.mocked(getRuntime).mockReturnValue({
			db: fixture.db,
			config: configFor('http://127.0.0.1:4173')
		} as ReturnType<typeof getRuntime>);
	});

	it('redirects pages under (app) without a session to the sign-in and remembers the destination', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/games',
			url: 'http://127.0.0.1:4173/games?view=shelf'
		});
		const result = await response;
		expect(result.status).toBe(303);
		expect(result.headers.get('location')).toBe(
			'/auth/login?next=' + encodeURIComponent('/games?view=shelf')
		);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('also redirects to the sign-in for an unknown or expired token', async () => {
		const stale = createSession(fixture.db, fixture.a, new Date('2020-01-01T00:00:00Z'));
		for (const cookie of ['does-not-exist', stale]) {
			const { response, resolve, locals } = call({ routeId: '/(app)/games', cookie });
			expect((await response).status).toBe(303);
			expect(locals.owner).toBeNull();
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it('remembers no destination for requests that write', async () => {
		const { response } = call({ routeId: '/(app)/games', method: 'POST' });
		expect((await response).headers.get('location')).toBe('/auth/login');
	});

	it('tells a form that submits in the background that nobody is signed in', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/games',
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = await response;
		expect(result.status).toBe(401);
		expect(await result.json()).toEqual({
			type: 'error',
			status: 401,
			error: { status: 401, message: 'Please sign in.' }
		});
		expect(resolve).not.toHaveBeenCalled();
	});

	it('lets pages under (app) through with a valid session and sets locals.owner', async () => {
		const token = createSession(fixture.db, fixture.b, new Date());
		const { response, resolve, locals } = call({ routeId: '/(app)/games', cookie: token });
		expect((await response).status).toBe(200);
		expect(locals.owner).toEqual(fixture.b);
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('lets nothing under (app) be cached, not even a redirect', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const header = { 'x-sveltekit-action': 'true' };
		for (const options of [{ cookie: token }, {}, { method: 'POST', headers: header }]) {
			const result = await call({ routeId: '/(app)/more/access', ...options }).response;
			expect(result.headers.get('cache-control')).toBe('private, no-store');
		}
		const outside = await call({ routeId: '/healthz', cookie: token }).response;
		expect(outside.headers.get('cache-control')).toBeNull();
	});

	it('leaves the picture of a game its own cache, and nothing else under (app)', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const immutable = 'private, max-age=31536000, immutable';
		const own = async () => new Response('picture', { headers: { 'cache-control': immutable } });

		const image = await call({ routeId: '/(app)/games/[id]/image', cookie: token, resolve: own }).response;
		expect(image.headers.get('cache-control')).toBe(immutable);

		// Every other page keeps nothing of what it sets itself.
		const page = await call({ routeId: '/(app)/games/[id]', cookie: token, resolve: own }).response;
		expect(page.headers.get('cache-control')).toBe('private, no-store');

		// The picture, too: without a setting of its own, for an error page and without a session, no-store applies.
		const plain = await call({ routeId: '/(app)/games/[id]/image', cookie: token }).response;
		expect(plain.headers.get('cache-control')).toBe('private, no-store');
		const signedOut = await call({ routeId: '/(app)/games/[id]/image', resolve: own }).response;
		expect(signedOut.status).toBe(303);
		expect(signedOut.headers.get('cache-control')).toBe('private, no-store');
	});

	it('also tells an upload in the background that nobody is signed in, instead of redirecting it', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/games/[id]/image',
			method: 'POST',
			headers: { accept: 'application/json', 'content-type': 'application/octet-stream' },
			body: 'picture'
		});
		const result = await response;
		expect(result.status).toBe(401);
		expect(await result.json()).toMatchObject({ status: 401 });
		expect(resolve).not.toHaveBeenCalled();
		// Reading is still redirected and remembers the destination.
		const read = await call({ routeId: '/(app)/games/[id]/image', headers: { accept: 'application/json' } }).response;
		expect(read.status).toBe(303);
	});

	describe('Size of the body', () => {
		const big = new Uint8Array(600 * 1024).fill(97);
		const reading = async (event: RequestEvent) => new Response((await event.request.arrayBuffer()).byteLength.toString());
		const signedIn = () => createSession(fixture.db, fixture.a, new Date());
		const post = (routeId: string | null, body: Uint8Array, headers: Record<string, string> = {}) =>
			call({ routeId, method: 'POST', body, headers, cookie: signedIn(), resolve: reading }).response;

		it('allows only 512 KB except for the picture', async () => {
			for (const routeId of ['/api/v1/games', '/mcp', '/(app)/games/new', '/auth/login', null]) {
				const small = await post(routeId, big.subarray(0, 512 * 1024));
				expect(await small.text(), String(routeId)).toBe(String(512 * 1024));
				await expect(post(routeId, big), String(routeId)).rejects.toMatchObject({ status: 413 });
			}
		});

		it('also rejects a body announced as too large without reading it', async () => {
			await expect(
				post('/api/v1/games', big, { 'content-length': String(big.length) })
			).rejects.toMatchObject({ status: 413 });
		});

		it('lets the picture through up to the limit of the server; the route checks the picture itself', async () => {
			const eleven = new Uint8Array(11 * 1024 * 1024).fill(1);
			const response = await post('/(app)/games/[id]/image', eleven, { 'content-type': 'application/octet-stream' });
			expect(await response.text()).toBe(String(eleven.length));
		});
	});

	it.each([
		['/auth/login'],
		['/auth/callback'],
		['/auth/logout'],
		['/healthz'],
		['/api/v1/games'],
		['/mcp'],
		['/.well-known/oauth-protected-resource/[...path]'],
		['/'],
		[null]
	])('does not protect %s itself, but sets locals.owner = null without a session', async (routeId) => {
		const { response, resolve, locals } = call({ routeId });
		expect((await response).status).toBe(200);
		expect(locals.owner).toBeNull();
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('sets locals.owner on pages outside (app), too', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const { response, locals } = call({ routeId: '/api/v1/games', cookie: token });
		await response;
		expect(locals.owner).toEqual(fixture.a);
	});

	it('reads the cookie __Host-brb_session with https and does not accept brb_session', async () => {
		vi.mocked(getRuntime).mockReturnValue({
			db: fixture.db,
			config: configFor('https://games.example.org')
		} as ReturnType<typeof getRuntime>);
		const token = createSession(fixture.db, fixture.a, new Date());

		const secure = call({ routeId: '/(app)/games', cookie: token, cookieName: '__Host-brb_session' });
		expect((await secure.response).status).toBe(200);
		expect(secure.locals.owner).toEqual(fixture.a);

		const plain = call({ routeId: '/(app)/games', cookie: token, cookieName: 'brb_session' });
		expect((await plain.response).status).toBe(303);
		expect(plain.locals.owner).toBeNull();
	});

	it('redirects to the sign-in with a faulty configuration instead of crashing itself', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Invalid configuration');
		});
		const { response, locals } = call({ routeId: '/(app)/games' });
		expect((await response).status).toBe(303);
		expect(locals.owner).toBeNull();
	});

	it('does not ask the database if there is no cookie', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Invalid configuration');
		});
		const { response, locals } = call({ routeId: '/healthz' });
		expect((await response).status).toBe(200);
		expect(locals.owner).toBeNull();
	});
});

describe('what is open without a session', () => {
	/** Every route outside `(app)`, with who controls the access to it. A new one is open to everybody: think twice. */
	const OPEN: Record<string, string> = {
		'/': 'only leads on to the list of games',
		'/.well-known/oauth-protected-resource/[...path]': 'says where to sign in',
		'/auth/callback': 'the sign-in itself',
		'/auth/login': 'the sign-in itself',
		'/auth/logout': 'the sign-in itself',
		'/healthz': 'says whether the app is running',
		'/mcp': 'asks for a key or a token itself',
		'/s/[...token]': 'the link to a shelf is checked by the page',
		'/s/[token]/pictures/[image]': 'the link to a shelf is checked for each picture'
	};

	it('is exactly this; REST asks for a key itself, everything else is under (app)', () => {
		const root = new URL('../../src/routes', import.meta.url);
		const routes = readdirSync(root, { recursive: true, encoding: 'utf8' })
			.map((file) => `/${file}`.match(/^(.*)\/\+(?:page|server)(?:\.server)?\.(?:svelte|ts|js)$/)?.[1])
			.filter((route) => route !== undefined)
			.map((route) => route || '/');
		expect(routes.length).toBeGreaterThan(30);
		const open = [...new Set(routes)].filter((route) => !/^\/(?:\(app\)|api\/v1)(?:\/|$)/.test(route));
		expect(open.sort()).toEqual(Object.keys(OPEN).sort());
	});
});

describe('below a link to a shelf', () => {
	let fixture: ReturnType<typeof testDb>;
	beforeEach(() => {
		fixture = testDb();
		vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config: configFor('http://127.0.0.1:4173') } as ReturnType<typeof getRuntime>);
	});
	const url = 'http://127.0.0.1:4173/s/some-token';
	const routes = ['/s/[...token]', '/s/[token]/pictures/[image]'];

	it('every answer stays out of caches and search engines, and the address out of other sites', async () => {
		for (const routeId of routes) {
			for (const status of [200, 404, 500]) {
				const resolve = async () => new Response('x', { status, headers: { 'cache-control': 'public, max-age=9' } });
				const { headers } = await call({ routeId, url, resolve }).response;
				expect(headers.get('cache-control')).toBe('private, no-store');
				expect(headers.get('referrer-policy')).toBe('no-referrer');
				expect(headers.get('x-robots-tag')).toBe('noindex, nofollow');
				expect(headers.get('vary')).toBe('Accept-Language');
			}
		}
		// Only there.
		for (const [routeId, path] of [['/healthz', '/healthz'], ['/(app)/stats', '/stats'], [null, '/something']] as const) {
			const { headers } = await call({ routeId, url: `http://127.0.0.1:4173${path}` }).response;
			expect(headers.get('x-robots-tag'), path).toBeNull();
			expect(headers.get('referrer-policy'), path).toBeNull();
		}
	});

	it('nobody is signed in, whatever cookie comes along, and the language is the one of the browser', async () => {
		chooseLanguage(fixture.db, fixture.a, 'de');
		const cookie = createSession(fixture.db, fixture.a, new Date());
		for (const routeId of routes) {
			const { response, locals, resolve } = call({ routeId, url, cookie, headers: { 'accept-language': 'en' } });
			await response;
			expect(locals.owner).toBeNull();
			expect((locals as { language?: string }).language).toBe('en');
			expect(resolve).toHaveBeenCalledOnce();
		}
	});

	it('the same address in another spelling is under the same protection', async () => {
		const cookie = createSession(fixture.db, fixture.a, new Date());
		for (const routeId of routes) {
			const { response, locals } = call({ routeId, url: 'http://127.0.0.1:4173/%73/some-token', cookie });
			expect((await response).headers.get('x-robots-tag')).toBe('noindex, nofollow');
			expect(locals.owner).toBeNull();
		}
	});
});

describe('the language of a request', () => {
	let fixture: ReturnType<typeof testDb>;
	beforeEach(() => {
		fixture = testDb();
		vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config: configFor('http://127.0.0.1:4173') } as ReturnType<typeof getRuntime>);
	});
	const languageAt = async (options: Parameters<typeof call>[0]) => {
		const { response, locals } = call(options);
		await response;
		return (locals as { language?: string }).language;
	};
	const german = { 'accept-language': 'de-DE,de;q=0.9,en;q=0.8' };

	it('is the one chosen for the account, otherwise the one of the browser', async () => {
		const cookie = createSession(fixture.db, fixture.a, new Date());
		const routeId = '/(app)/games';
		expect(await languageAt({ routeId, cookie, headers: german })).toBe('de');
		expect(await languageAt({ routeId, cookie })).toBe('en');
		chooseLanguage(fixture.db, fixture.a, 'en');
		expect(await languageAt({ routeId, cookie, headers: german })).toBe('en');
		chooseLanguage(fixture.db, fixture.a, 'de');
		expect(await languageAt({ routeId, cookie })).toBe('de');
		// Also outside (app), and not for somebody else or without a valid session.
		expect(await languageAt({ routeId: null, cookie })).toBe('de');
		expect(await languageAt({ routeId, cookie: createSession(fixture.db, fixture.b, new Date()) })).toBe('en');
		expect(await languageAt({ routeId: null, cookie: 'unknown' })).toBe('en');
		chooseLanguage(fixture.db, fixture.a, null);
		expect(await languageAt({ routeId, cookie, headers: german })).toBe('de');
	});

	it('is always English for REST and MCP, whatever browser or account want', async () => {
		chooseLanguage(fixture.db, fixture.a, 'de');
		const cookie = createSession(fixture.db, fixture.a, new Date());
		for (const [routeId, path] of [['/api/v1/games', '/api/v1/games'], [null, '/api/v1/nothing'], [null, '/api'], ['/mcp', '/mcp']] as const) {
			const url = `http://127.0.0.1:4173${path}`;
			expect(await languageAt({ routeId, url, cookie, headers: german }), path).toBe('en');
			const { locals, response } = call({ routeId, url, cookie, headers: german });
			await response;
			const event = { locals, request: new Request(url), route: { id: routeId } } as unknown as RequestEvent;
			expect(await handleError({ kind: 'framework', error: { status: 404, message: 'Not Found' }, event })).toEqual({
				message: 'Perhaps it was deleted, or there is a typo in the address.'
			});
		}
		// Only these two, not whatever starts alike.
		expect(await languageAt({ routeId: null, url: 'http://127.0.0.1:4173/apiary', headers: german })).toBe('de');
	});

	it('is named to caches where it decides what a page outside (app) says', async () => {
		for (const routeId of ['/auth/login', '/auth/callback', null]) {
			expect((await call({ routeId }).response).headers.get('vary'), String(routeId)).toBe('Accept-Language, Cookie');
		}
		for (const routeId of ['/healthz', '/api/v1/games', '/mcp', '/(app)/games']) {
			expect((await call({ routeId }).response).headers.get('vary'), routeId).toBeNull();
		}
	});

	it('leaves the whole error page in English when reading the session fails', async () => {
		vi.mocked(getRuntime).mockReturnValue({
			db: { prepare: () => { throw new Error('locked'); } },
			config: configFor('http://127.0.0.1:4173')
		} as unknown as ReturnType<typeof getRuntime>);
		const { response, locals, resolve } = call({ routeId: '/(app)/games', cookie: 'x', headers: german });
		await expect(response).rejects.toThrow('locked');
		expect(locals.owner).toBeNull();
		// SvelteKit puts this message into src/error.html, which stays English.
		const event = { locals, request: new Request('http://127.0.0.1:4173/games'), route: { id: null } } as unknown as RequestEvent;
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await handleError({ kind: 'unknown', error: new Error('locked'), event })).toEqual({ message: 'Try again in a few minutes.' });
		log.mockRestore();
		expect(resolve).not.toHaveBeenCalled();
	});

	describe('on the fixed error page', () => {
		const file = readFileSync(new URL('../../src/error.html', import.meta.url), 'utf8');
		const page = (message: string) => file.replaceAll('%sveltekit.status%', '502').replace('%sveltekit.error.message%', message);
		const failed = (message: string) => async () => new Response(page(message), { status: 502, headers: { 'content-type': 'text/html' } });

		it('is German for Germans, with nothing English left', async () => {
			const { response } = call({ routeId: '/auth/login', headers: german, resolve: failed('Versuch es später noch einmal.') });
			const result = await response;
			expect(result.status).toBe(502);
			const html = await result.text();
			expect(html).toContain('<html lang="de"');
			expect(html).toContain('<title>Fehler 502 – Boardrobe</title>');
			expect(html).toContain('<h1>Das hat nicht geklappt</h1>');
			expect(html).toContain('<p>Versuch es später noch einmal.</p>');
			expect(html).toContain('>Noch einmal versuchen</a>');
			expect(html.slice(html.indexOf('</svg>'))).not.toMatch(/That|Try|Error/);
		});

		it('stays as it is in English, and so does every other answer', async () => {
			const english = await call({ routeId: '/auth/login', resolve: failed('Try again.') }).response;
			expect(await english.text()).toBe(page('Try again.'));
			const other = '<html lang="de"><h1>That didn’t work</h1></html>';
			const resolve = async () => new Response(other, { status: 404, headers: { 'content-type': 'text/html' } });
			expect(await (await call({ routeId: null, headers: german, resolve }).response).text()).toBe(other);
		});
	});
});

describe('handleError', () => {
	const event = {
		locals: {},
		request: new Request('http://127.0.0.1:4173/games/1?secret=yes'),
		route: { id: '/(app)/games/[id]' }
	} as unknown as RequestEvent;

	it('replaces the messages of SvelteKit', async () => {
		const report = (status: number) =>
			handleError({ kind: 'framework', error: { status, message: 'Not Found' }, event });
		expect(await report(404)).toEqual({
			message: 'Perhaps it was deleted, or there is a typo in the address.'
		});
		expect(await report(405)).toEqual({ message: 'The app doesn’t understand this request.' });
	});

	it('leaves our own messages as they are', async () => {
		const error = { status: 404, message: 'This game doesn’t exist.' };
		expect(await handleError({ kind: 'app', error, event })).toBeUndefined();
	});

	it('logs unexpected errors with route and place in the code, but without contents', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const error = new TypeError('Note: Anna’s birthday\nsecond line');
			expect(await handleError({ kind: 'unknown', error, event })).toEqual({
				message: 'Try again in a few minutes.'
			});
			const text = log.mock.calls.flat().join(' ');
			expect(text).toContain('GET /(app)/games/[id] 500 TypeError');
			expect(text).toContain('hooks.test.ts');
			expect(text).not.toMatch(/Anna|second|secret/);
		} finally {
			log.mockRestore();
		}
	});
});

describe('init', () => {
	const started = () => ({ db: { pragma: () => 7 } }) as unknown as ReturnType<typeof getRuntime>;
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.mocked(console.log).mockRestore();
	});
	beforeEach(() => {
		vi.stubEnv('BODY_SIZE_LIMIT', '11M');
		// The line about the version, see below.
		vi.spyOn(console, 'log').mockImplementation(() => {});
		environment.building = false;
		environment.dev = false;
		vi.mocked(getRuntime).mockReset();
		vi.mocked(startBackups).mockReset();
		vi.mocked(cleanUpImages).mockReset();
		vi.mocked(cleanUpLinks).mockReset();
	});

	it('starts the daily backup at start-up with configuration and database', async () => {
		const runtime = started();
		vi.mocked(getRuntime).mockReturnValue(runtime);
		await init();
		expect(startBackups).toHaveBeenCalledExactlyOnceWith(runtime);
	});

	it('clears away orphaned pictures at start-up, not in the development server and not during the build', async () => {
		const runtime = started();
		vi.mocked(getRuntime).mockReturnValue(runtime);
		await init();
		expect(cleanUpImages).toHaveBeenCalledExactlyOnceWith(runtime);

		vi.mocked(cleanUpImages).mockReset();
		environment.dev = true;
		await init();
		environment.dev = false;
		environment.building = true;
		await init();
		expect(cleanUpImages).not.toHaveBeenCalled();
	});

	it('deletes expired links at start-up, before a backup could contain them; not during the build', async () => {
		const runtime = started();
		vi.mocked(getRuntime).mockReturnValue(runtime);
		await init();
		expect(cleanUpLinks).toHaveBeenCalledExactlyOnceWith(runtime.db);
		expect(cleanUpLinks).toHaveBeenCalledBefore(vi.mocked(startBackups));

		vi.mocked(cleanUpLinks).mockReset();
		environment.building = true;
		await init();
		expect(cleanUpLinks).not.toHaveBeenCalled();
	});

	it('starts asking about the accounts', async () => {
		const runtime = started();
		vi.mocked(getRuntime).mockReturnValue(runtime);
		await init();
		expect(startAccountChecks).toHaveBeenLastCalledWith(runtime.db, runtime.config);
	});

	it('reports at start-up if BODY_SIZE_LIMIT is missing or too small for pictures, and otherwise stays silent', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			vi.mocked(getRuntime).mockReturnValue(started());
			await init();
			expect(log).not.toHaveBeenCalled();

			vi.stubEnv('BODY_SIZE_LIMIT', '');
			await init();
			expect(log.mock.calls.flat().join(' ')).toContain('BODY_SIZE_LIMIT is missing');

			log.mockClear();
			vi.stubEnv('BODY_SIZE_LIMIT', '512K');
			await init();
			expect(log.mock.calls.flat().join(' ')).toContain('BODY_SIZE_LIMIT is too small');

			// The development server does not know the adapter’s limit.
			log.mockClear();
			environment.dev = true;
			await init();
			expect(log).not.toHaveBeenCalled();
		} finally {
			log.mockRestore();
		}
	});

	it('does not back up in the development server, which reloads its modules on every change', async () => {
		environment.dev = true;
		vi.mocked(getRuntime).mockReturnValue(started());
		await init();
		expect(startBackups).not.toHaveBeenCalled();
	});

	it('says at start-up which version is running on which database, not in the development server', async () => {
		vi.mocked(getRuntime).mockReturnValue(started());
		await init();
		expect(console.log).toHaveBeenCalledExactlyOnceWith('Boardrobe development, database version 7');
		environment.dev = true;
		await init();
		expect(console.log).toHaveBeenCalledOnce();
	});

	it('opens configuration and database at start-up', async () => {
		vi.mocked(getRuntime).mockReturnValue(started());
		await init();
		expect(getRuntime).toHaveBeenCalledOnce();
	});

	it('makes the start fail if the configuration is faulty', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Invalid configuration: SESSION_SECRET is missing');
		});
		await expect(init()).rejects.toThrow('Invalid configuration: SESSION_SECRET is missing');
		expect(startBackups).not.toHaveBeenCalled();
	});

	it('makes the start fail if a migration fails', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Migration 0002_x: no such table');
		});
		await expect(init()).rejects.toThrow(/Migration 0002_x/);
	});

	it('touches neither configuration nor database during the build', async () => {
		environment.building = true;
		await init();
		expect(getRuntime).not.toHaveBeenCalled();
		expect(startBackups).not.toHaveBeenCalled();
	});
});

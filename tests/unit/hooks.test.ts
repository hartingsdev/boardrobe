import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createSession } from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

const configFor = (origin: string) =>
	loadConfig({
		ORIGIN: origin,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: 'https://id.example.org/',
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'geheim',
		SESSION_SECRET: 'x'.repeat(32)
	});

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));
vi.mock('#lib/server/backup-schedule.js', () => ({ startBackups: vi.fn() }));
vi.mock('#lib/server/images.js', () => ({ cleanUpImages: vi.fn() }));
// `building` ist beim Bauen wahr, `dev` im Entwicklungsserver; hier lassen sie sich je Test umschalten.
const environment = vi.hoisted(() => ({ building: false, dev: false }));
vi.mock('$app/env', () => ({
	get building() {
		return environment.building;
	},
	get dev() {
		return environment.dev;
	}
}));

import { startBackups } from '#lib/server/backup-schedule.js';
import { cleanUpImages } from '#lib/server/images.js';
import { getRuntime } from '#lib/server/runtime.js';
import { handle, handleError, init } from '../../src/hooks.server';

function call(options: {
	routeId: string | null;
	url?: string;
	method?: string;
	/** Wert des Sitzungscookies */
	cookie?: string;
	/** Name, unter dem das Cookie kommt; Standard bs_session */
	cookieName?: string;
	headers?: Record<string, string>;
	body?: string | Uint8Array;
	/** Was `resolve` tut; Standard: „ok“ antworten. */
	resolve?: (event: RequestEvent) => Promise<Response>;
}) {
	const url = new URL(options.url ?? 'http://127.0.0.1:4173/spiele');
	const locals: { accountId?: number | null } = {};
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
			get: (name: string) => (name === (options.cookieName ?? 'bs_session') ? options.cookie : undefined)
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

	it('leitet Seiten unter (app) ohne Sitzung zur Anmeldung und merkt sich das Ziel', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/spiele',
			url: 'http://127.0.0.1:4173/spiele?ansicht=regal'
		});
		const result = await response;
		expect(result.status).toBe(303);
		expect(result.headers.get('location')).toBe(
			'/auth/login?next=' + encodeURIComponent('/spiele?ansicht=regal')
		);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('leitet bei unbekanntem oder abgelaufenem Token ebenfalls zur Anmeldung', async () => {
		const stale = createSession(fixture.db, fixture.a, new Date('2020-01-01T00:00:00Z'));
		for (const cookie of ['gibt-es-nicht', stale]) {
			const { response, resolve, locals } = call({ routeId: '/(app)/spiele', cookie });
			expect((await response).status).toBe(303);
			expect(locals.accountId).toBeNull();
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it('merkt sich bei Anfragen mit Schreibzugriff kein Ziel', async () => {
		const { response } = call({ routeId: '/(app)/spiele', method: 'POST' });
		expect((await response).headers.get('location')).toBe('/auth/login');
	});

	it('sagt einem Formular, das im Hintergrund sendet, dass niemand angemeldet ist', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/spiele',
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = await response;
		expect(result.status).toBe(401);
		expect(await result.json()).toEqual({
			type: 'error',
			status: 401,
			error: { status: 401, message: 'Bitte melde dich an.' }
		});
		expect(resolve).not.toHaveBeenCalled();
	});

	it('lässt Seiten unter (app) mit gültiger Sitzung durch und setzt locals.accountId', async () => {
		const token = createSession(fixture.db, fixture.b, new Date());
		const { response, resolve, locals } = call({ routeId: '/(app)/spiele', cookie: token });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBe(fixture.b);
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('lässt nichts unter (app) zwischenspeichern, auch keine Weiterleitung', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const header = { 'x-sveltekit-action': 'true' };
		for (const options of [{ cookie: token }, {}, { method: 'POST', headers: header }]) {
			const result = await call({ routeId: '/(app)/mehr/zugaenge', ...options }).response;
			expect(result.headers.get('cache-control')).toBe('private, no-store');
		}
		const outside = await call({ routeId: '/healthz', cookie: token }).response;
		expect(outside.headers.get('cache-control')).toBeNull();
	});

	it('lässt dem Bild eines Spiels seinen eigenen Zwischenspeicher, sonst nichts unter (app)', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const immutable = 'private, max-age=31536000, immutable';
		const own = async () => new Response('bild', { headers: { 'cache-control': immutable } });

		const image = await call({ routeId: '/(app)/spiele/[id]/bild', cookie: token, resolve: own }).response;
		expect(image.headers.get('cache-control')).toBe(immutable);

		// Jede andere Seite behält nichts von dem, was sie selbst setzt.
		const page = await call({ routeId: '/(app)/spiele/[id]', cookie: token, resolve: own }).response;
		expect(page.headers.get('cache-control')).toBe('private, no-store');

		// Auch das Bild: ohne eigene Angabe, bei einer Fehlerseite und ohne Sitzung gilt no-store.
		const plain = await call({ routeId: '/(app)/spiele/[id]/bild', cookie: token }).response;
		expect(plain.headers.get('cache-control')).toBe('private, no-store');
		const signedOut = await call({ routeId: '/(app)/spiele/[id]/bild', resolve: own }).response;
		expect(signedOut.status).toBe(303);
		expect(signedOut.headers.get('cache-control')).toBe('private, no-store');
	});

	it('sagt auch einem Upload im Hintergrund, dass niemand angemeldet ist, statt ihn umzuleiten', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/spiele/[id]/bild',
			method: 'POST',
			headers: { accept: 'application/json', 'content-type': 'application/octet-stream' },
			body: 'bild'
		});
		const result = await response;
		expect(result.status).toBe(401);
		expect(await result.json()).toMatchObject({ status: 401 });
		expect(resolve).not.toHaveBeenCalled();
		// Lesen wird weiter umgeleitet und merkt sich das Ziel.
		const read = await call({ routeId: '/(app)/spiele/[id]/bild', headers: { accept: 'application/json' } }).response;
		expect(read.status).toBe(303);
	});

	describe('Größe des Bodys', () => {
		const big = new Uint8Array(600 * 1024).fill(97);
		const reading = async (event: RequestEvent) => new Response((await event.request.arrayBuffer()).byteLength.toString());
		const signedIn = () => createSession(fixture.db, fixture.a, new Date());
		const post = (routeId: string | null, body: Uint8Array, headers: Record<string, string> = {}) =>
			call({ routeId, method: 'POST', body, headers, cookie: signedIn(), resolve: reading }).response;

		it('lässt außer beim Bild nur 512 KB zu', async () => {
			for (const routeId of ['/api/v1/games', '/mcp', '/(app)/spiele/neu', '/auth/login', null]) {
				const small = await post(routeId, big.subarray(0, 512 * 1024));
				expect(await small.text(), String(routeId)).toBe(String(512 * 1024));
				await expect(post(routeId, big), String(routeId)).rejects.toMatchObject({ status: 413 });
			}
		});

		it('lehnt auch ein angekündigtes zu großes Body ab, ohne es zu lesen', async () => {
			await expect(
				post('/api/v1/games', big, { 'content-length': String(big.length) })
			).rejects.toMatchObject({ status: 413 });
		});

		it('lässt das Bild bis zur Grenze des Servers durch; das Bild selbst prüft die Route', async () => {
			const eleven = new Uint8Array(11 * 1024 * 1024).fill(1);
			const response = await post('/(app)/spiele/[id]/bild', eleven, { 'content-type': 'application/octet-stream' });
			expect(await response.text()).toBe(String(eleven.length));
		});
	});

	it.each([
		['/auth/login'],
		['/auth/callback'],
		['/auth/logout'],
		['/healthz'],
		['/api/v1/spiele'],
		['/mcp'],
		['/.well-known/oauth-protected-resource/[...path]'],
		['/'],
		[null]
	])('schützt %s nicht selbst, setzt aber locals.accountId = null ohne Sitzung', async (routeId) => {
		const { response, resolve, locals } = call({ routeId });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBeNull();
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('setzt locals.accountId auch auf Seiten außerhalb von (app)', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const { response, locals } = call({ routeId: '/api/v1/spiele', cookie: token });
		await response;
		expect(locals.accountId).toBe(fixture.a);
	});

	it('liest bei https das Cookie __Host-bs_session und nimmt bs_session nicht an', async () => {
		vi.mocked(getRuntime).mockReturnValue({
			db: fixture.db,
			config: configFor('https://spiele.example.org')
		} as ReturnType<typeof getRuntime>);
		const token = createSession(fixture.db, fixture.a, new Date());

		const secure = call({ routeId: '/(app)/spiele', cookie: token, cookieName: '__Host-bs_session' });
		expect((await secure.response).status).toBe(200);
		expect(secure.locals.accountId).toBe(fixture.a);

		const plain = call({ routeId: '/(app)/spiele', cookie: token, cookieName: 'bs_session' });
		expect((await plain.response).status).toBe(303);
		expect(plain.locals.accountId).toBeNull();
	});

	it('leitet bei fehlerhafter Konfiguration zur Anmeldung, statt selbst abzustürzen', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Konfiguration fehlerhaft');
		});
		const { response, locals } = call({ routeId: '/(app)/spiele' });
		expect((await response).status).toBe(303);
		expect(locals.accountId).toBeNull();
	});

	it('fragt die Datenbank nicht, wenn kein Cookie da ist', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Konfiguration fehlerhaft');
		});
		const { response, locals } = call({ routeId: '/healthz' });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBeNull();
	});
});

describe('handleError', () => {
	const event = {
		request: new Request('http://127.0.0.1:4173/spiele/1?geheim=ja'),
		route: { id: '/(app)/spiele/[id]' }
	} as unknown as RequestEvent;

	it('übersetzt die Meldungen von SvelteKit', async () => {
		const report = (status: number) =>
			handleError({ kind: 'framework', error: { status, message: 'Not Found' }, event });
		expect(await report(404)).toEqual({
			message: 'Vielleicht wurde sie gelöscht, oder in der Adresse steckt ein Tippfehler.'
		});
		expect(await report(405)).toEqual({ message: 'Diese Anfrage versteht die App nicht.' });
	});

	it('lässt eigene Meldungen stehen', async () => {
		const error = { status: 404, message: 'Dieses Spiel gibt es nicht.' };
		expect(await handleError({ kind: 'app', error, event })).toBeUndefined();
	});

	it('protokolliert unerwartete Fehler mit Route und Fundstelle, aber ohne Inhalte', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const error = new TypeError('Notiz: Annas Geburtstag\nzweite Zeile');
			expect(await handleError({ kind: 'unknown', error, event })).toEqual({
				message: 'Versuch es in ein paar Minuten noch einmal.'
			});
			const text = log.mock.calls.flat().join(' ');
			expect(text).toContain('GET /(app)/spiele/[id] 500 TypeError');
			expect(text).toContain('hooks.test.ts');
			expect(text).not.toMatch(/Annas|zweite|geheim/);
		} finally {
			log.mockRestore();
		}
	});
});

describe('init', () => {
	afterEach(() => vi.unstubAllEnvs());
	beforeEach(() => {
		vi.stubEnv('BODY_SIZE_LIMIT', '11M');
		environment.building = false;
		environment.dev = false;
		vi.mocked(getRuntime).mockReset();
		vi.mocked(startBackups).mockReset();
		vi.mocked(cleanUpImages).mockReset();
	});

	it('startet beim Start die tägliche Sicherung mit Konfiguration und Datenbank', async () => {
		const runtime = {} as ReturnType<typeof getRuntime>;
		vi.mocked(getRuntime).mockReturnValue(runtime);
		await init();
		expect(startBackups).toHaveBeenCalledExactlyOnceWith(runtime);
	});

	it('räumt beim Start verwaiste Bilder auf, nicht im Entwicklungsserver und nicht beim Bauen', async () => {
		const runtime = {} as ReturnType<typeof getRuntime>;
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

	it('meldet beim Start, wenn BODY_SIZE_LIMIT fehlt oder für Bilder zu klein ist, und schweigt sonst', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			vi.mocked(getRuntime).mockReturnValue({} as ReturnType<typeof getRuntime>);
			await init();
			expect(log).not.toHaveBeenCalled();

			vi.stubEnv('BODY_SIZE_LIMIT', '');
			await init();
			expect(log.mock.calls.flat().join(' ')).toContain('BODY_SIZE_LIMIT fehlt');

			log.mockClear();
			vi.stubEnv('BODY_SIZE_LIMIT', '512K');
			await init();
			expect(log.mock.calls.flat().join(' ')).toContain('BODY_SIZE_LIMIT ist zu klein');

			// Der Entwicklungsserver kennt das Limit des Adapters nicht.
			log.mockClear();
			environment.dev = true;
			await init();
			expect(log).not.toHaveBeenCalled();
		} finally {
			log.mockRestore();
		}
	});

	it('sichert nicht im Entwicklungsserver, der seine Module bei jeder Änderung neu lädt', async () => {
		environment.dev = true;
		vi.mocked(getRuntime).mockReturnValue({} as ReturnType<typeof getRuntime>);
		await init();
		expect(startBackups).not.toHaveBeenCalled();
	});

	it('öffnet beim Start Konfiguration und Datenbank', async () => {
		vi.mocked(getRuntime).mockReturnValue({} as ReturnType<typeof getRuntime>);
		await init();
		expect(getRuntime).toHaveBeenCalledOnce();
	});

	it('lässt den Start scheitern, wenn die Konfiguration fehlerhaft ist', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Konfiguration fehlerhaft: SESSION_SECRET fehlt');
		});
		await expect(init()).rejects.toThrow('Konfiguration fehlerhaft: SESSION_SECRET fehlt');
		expect(startBackups).not.toHaveBeenCalled();
	});

	it('lässt den Start scheitern, wenn eine Migration fehlschlägt', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Migration 0002_x: no such table');
		});
		await expect(init()).rejects.toThrow(/Migration 0002_x/);
	});

	it('rührt beim Bauen weder Konfiguration noch Datenbank an', async () => {
		environment.building = true;
		await init();
		expect(getRuntime).not.toHaveBeenCalled();
		expect(startBackups).not.toHaveBeenCalled();
	});
});

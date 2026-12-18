import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { api, methodNotAllowed, parseQuery, restId } from '#lib/server/api.js';
import { getRuntime } from '#lib/server/runtime.js';

const origin = 'https://spiele.example.org';
const ROUTE = '/api/v1/games/[id]';

let fixture: ReturnType<typeof testDb>;
let fake: FakeOidc;
let key: string;
let readOnlyKey: string;
let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
	fixture = testDb();
	fake = await startFakeOidc();
	key = createKey(fixture.db, fixture.a, 'Test', false).secret;
	readOnlyKey = createKey(fixture.db, fixture.a, 'Lesen', true).secret;
	const config = loadConfig({
		ORIGIN: origin,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: fake.issuer,
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'geheim',
		SESSION_SECRET: 'x'.repeat(32)
	});
	vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config });
	info = vi.spyOn(console, 'info').mockImplementation(() => {});
	error = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
	vi.restoreAllMocks();
	await fake.stop();
});

type Handler = ReturnType<typeof api>;

/** Ruft einen Handler wie SvelteKit auf; `locals` trägt eine Sitzung, die nichts bewirken darf. */
function call(
	handler: (event: never) => Promise<Response> | Response,
	init: { method?: string; headers?: Record<string, string>; body?: string; params?: Record<string, string>; search?: string } = {}
): Promise<Response> | Response {
	const method = init.method ?? 'GET';
	const request = new Request(`${origin}/api/v1/games/7${init.search ?? ''}`, {
		method,
		headers: init.headers,
		body: method === 'GET' || method === 'HEAD' ? undefined : init.body
	});
	const event = {
		request,
		params: init.params ?? { id: '7' },
		url: new URL(request.url),
		route: { id: ROUTE },
		locals: { accountId: fixture.a }
	};
	return (handler as (event: unknown) => Promise<Response> | Response)(event);
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const errorOf = async (response: Response) => (await response.json()).error;

describe('api: Zugang', () => {
	const read = api({}, ({ accountId }) => ({ accountId }));

	it('verlangt ein Token und antwortet im Fehlerformat', async () => {
		const response = await call(read);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer');
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(await errorOf(response)).toEqual({
			code: 'unauthorized',
			message: 'Der Zugang fehlt oder ist ungültig.'
		});
	});

	it('nennt bei einem ungültigen Token den Grund', async () => {
		const response = await call(read, { headers: bearer('falsch') });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
	});

	it('lässt ein Sitzungscookie und locals.accountId nicht genügen', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		expect((await call(read, { headers: { cookie: `__Host-bs_session=${token}` } })).status).toBe(401);
		expect((await call(read, { headers: bearer(token) })).status).toBe(401);
	});

	it('gibt dem Handler das Konto des Schlüssels', async () => {
		const response = await call(read, { headers: bearer(key) });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ accountId: fixture.a });
	});

	it('lässt einen Nur-lesen-Schlüssel lesen, aber nicht schreiben', async () => {
		const run = vi.fn(() => ({ ok: true }));
		const write = api({ write: true }, run);
		const response = await call(write, { method: 'POST', headers: bearer(readOnlyKey), body: '{}' });
		expect(response.status).toBe(403);
		expect(await errorOf(response)).toMatchObject({ code: 'read_only' });
		expect(run).not.toHaveBeenCalled();
		expect((await call(read, { headers: bearer(readOnlyKey) })).status).toBe(200);
	});

	it('prüft den Zugang vor dem Body: ohne Token bleibt es bei 401', async () => {
		const write = api({ write: true, body: 'required' }, () => ({}));
		expect((await call(write, { method: 'POST', body: '{kaputt' })).status).toBe(401);
		expect(
			(await call(write, { method: 'POST', headers: bearer(readOnlyKey), body: '{kaputt' })).status
		).toBe(403);
	});

	it('meldet 503, wenn der Anbieter fehlt, aber Schlüssel gelten weiter', async () => {
		const token = fake.idToken({ iss: fake.issuer, sub: 'anna', aud: 'client', exp: 9e9 });
		await fake.stop();
		const response = await call(read, { headers: bearer(token) });
		expect(response.status).toBe(503);
		expect(await errorOf(response)).toMatchObject({ code: 'unavailable' });
		expect(response.headers.get('www-authenticate')).toBeNull();
		expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toContain(token);
		expect((await call(read, { headers: bearer(key) })).status).toBe(200);
	});
});

describe('api: Herkunft', () => {
	const read = api({}, () => ({ ok: true }));

	it.each([['https://evil.example'], ['null'], ['http://spiele.example.org']])(
		'lehnt Anfragen von %s ab, auch mit gültigem Schlüssel',
		async (from) => {
			const response = await call(read, { headers: { ...bearer(key), origin: from } });
			expect(response.status).toBe(403);
			expect(await errorOf(response)).toMatchObject({ code: 'cross_origin' });
			expect(response.headers.get('access-control-allow-origin')).toBeNull();
		}
	);

	it('lässt die eigene Adresse und Anfragen ohne Herkunft zu und sendet nie CORS-Köpfe', async () => {
		for (const headers of [bearer(key), { ...bearer(key), origin }]) {
			const response = await call(read, { headers });
			expect(response.status).toBe(200);
			expect([...response.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual(
				[]
			);
		}
	});
});

describe('api: Body', () => {
	const echo = api({ write: true, body: 'required' }, ({ body }) => ({ body }));
	const post = (body: string | undefined, handler: Handler = echo) =>
		call(handler, { method: 'POST', headers: bearer(key), body });

	it('reicht den JSON-Body weiter', async () => {
		const response = await post('{"name":"Keller","liste":[1,2]}');
		expect(await response.json()).toEqual({ body: { name: 'Keller', liste: [1, 2] } });
	});

	it('meldet ungültiges JSON mit 400 invalid', async () => {
		const response = await post('{"name":');
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toEqual({
			code: 'invalid',
			message: 'Der Body ist kein gültiges JSON.'
		});
	});

	it('verlangt bei „required“ einen Body, bei „optional“ nicht', async () => {
		const missing = await post('');
		expect(missing.status).toBe(400);
		expect((await errorOf(missing)).code).toBe('invalid');

		const optional = api({ write: true, body: 'optional' }, ({ body }) => ({ body: body ?? null }));
		expect(await (await post('', optional)).json()).toEqual({ body: null });
		expect(await (await post('{"locationId":2}', optional)).json()).toEqual({ body: { locationId: 2 } });
		expect((await post('{', optional)).status).toBe(400);
	});

	it('meldet einen zu großen Body mit 413 statt mit einem Serverfehler', async () => {
		// Der Adapter lässt das Lesen mit einem Fehler scheitern, der den Status 413 trägt.
		const stream = new ReadableStream({
			start: (controller) => controller.error(Object.assign(new Error('geheim'), { status: 413 }))
		});
		const request = new Request(`${origin}/api/v1/games`, {
			method: 'POST',
			headers: bearer(key),
			body: stream,
			// @ts-expect-error Node verlangt `duplex` für Streams, die DOM-Typen kennen es nicht.
			duplex: 'half'
		});
		const response = (await echo({
			request,
			params: {},
			url: new URL(request.url),
			route: { id: '/api/v1/games' }
		} as never)) as Response;
		expect(response.status).toBe(413);
		expect(await errorOf(response)).toEqual({
			code: 'too_large',
			message: 'Die Anfrage ist zu groß. Teile sie in mehrere kleinere Anfragen auf.'
		});
		expect(JSON.stringify(error.mock.calls) + JSON.stringify(info.mock.calls)).not.toContain('geheim');
	});

	it('liest keinen Body, wenn die Route keinen erwartet', async () => {
		const noBody = api({ write: true }, ({ body }) => ({ body: body ?? null }));
		expect(await (await post('{kaputt', noBody)).json()).toEqual({ body: null });
	});
});

describe('api: Fehler und Antworten', () => {
	const failing = (thrown: unknown) =>
		api({}, () => {
			throw thrown;
		});
	const get = (handler: Handler) => call(handler, { headers: bearer(key) });

	it.each([
		['invalid', 400],
		['not_found', 404],
		['conflict', 409]
	] as const)('bildet %s auf %i ab und nennt das Feld', async (code, status) => {
		const response = await get(failing(new DomainError(code, 'Meldung auf Deutsch.', 'title')));
		expect(response.status).toBe(status);
		expect(await errorOf(response)).toEqual({ code, message: 'Meldung auf Deutsch.', field: 'title' });
	});

	it('lässt „field“ weg, wenn es keines gibt', async () => {
		const response = await get(failing(new DomainError('conflict', 'Meldung.')));
		expect(await errorOf(response)).toEqual({ code: 'conflict', message: 'Meldung.' });
	});

	it('antwortet auf unerwartete Fehler neutral mit 500 und protokolliert nur den Namen', async () => {
		class SqliteError extends Error {
			constructor(message: string) {
				super(message);
				this.name = 'SqliteError';
			}
		}
		const response = await get(failing(new SqliteError('geheime Einzelheit: Anna, Azul')));
		expect(response.status).toBe(500);
		expect(await errorOf(response)).toEqual({
			code: 'internal',
			message: 'Etwas ist schiefgegangen. Bitte versuche es später noch einmal.'
		});
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0]).toEqual([`api GET ${ROUTE} 500 SqliteError`]);
	});

	it('liefert JSON mit dem Status der Route und verbietet das Zwischenspeichern', async () => {
		const created = api({ write: true, status: 201 }, () => ({ id: 3 }));
		const response = await call(created, { method: 'POST', headers: bearer(key) });
		expect(response.status).toBe(201);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({ id: 3 });
		const failed = await call(api({}, () => ({})));
		expect(failed.headers.get('cache-control')).toBe('no-store');
	});

	it('antwortet bei 204 ohne Inhalt', async () => {
		const removed = api({ write: true, status: 204 }, () => undefined);
		const response = await call(removed, { method: 'DELETE', headers: bearer(key) });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('gibt Parameter, Filter und Zeit weiter', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T10:00:00Z') });
		try {
			const handler = api<{ id: string }>({ query: { text: 'text', n: 'int' } }, ({ params, filters, now }) => ({
				id: params.id,
				filters,
				now: now.toISOString()
			}));
			const response = await call(handler, {
				headers: bearer(key),
				search: '?text=Azul&n=3',
				params: { id: '9' }
			});
			expect(await response.json()).toEqual({
				id: '9',
				filters: { text: 'Azul', n: 3 },
				now: '2026-12-18T10:00:00.000Z'
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it('lehnt Suchparameter ab, die die Route nicht kennt, auch wenn sie keine kennt', async () => {
		const none = await call(api({}, () => ({})), { headers: bearer(key), search: '?x=1' });
		expect(none.status).toBe(400);
		expect(await errorOf(none)).toEqual({
			code: 'invalid',
			message: 'Unbekannter Filter: x.',
			field: 'x'
		});
		const some = api({ query: { text: 'text' } }, () => ({}));
		expect((await call(some, { headers: bearer(key), search: '?text=a&y=1' })).status).toBe(400);
		expect((await call(some, { headers: bearer(key), search: '?text=a' })).status).toBe(200);
	});
});

describe('api: Protokoll', () => {
	it('nennt Methode, Routenmuster, Status und Fehlercode, sonst nichts', async () => {
		const read = api({ query: { text: 'text' } }, () => {
			throw new DomainError('not_found', 'Dieses Spiel gibt es nicht. Anna, Azul', 'id');
		});
		await call(read, { headers: bearer(key), search: '?text=Geheimtitel', params: { id: '7' } });
		await call(api({}, () => ({ ok: true })), { headers: bearer(key) });
		await call(api({}, () => ({})));

		const lines = [...info.mock.calls, ...error.mock.calls].map((args) => args.join(' '));
		expect(lines).toEqual([
			`api GET ${ROUTE} 404 not_found`,
			`api GET ${ROUTE} 200`,
			`api GET ${ROUTE} 401 unauthorized`
		]);
		const all = lines.join('\n');
		for (const secret of [key, 'Anna', 'Azul', 'Geheimtitel', '/api/v1/games/7']) {
			expect(all).not.toContain(secret);
		}
	});
});

describe('methodNotAllowed', () => {
	it('antwortet mit 405, Allow und dem Fehlerformat, ohne Zugang zu verlangen', async () => {
		const handler = methodNotAllowed('GET', 'PATCH');
		const response = await call(handler, { method: 'DELETE' });
		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('GET, HEAD, PATCH');
		expect(await errorOf(response)).toMatchObject({ code: 'method_not_allowed' });
		expect(response.headers.get('access-control-allow-origin')).toBeNull();
	});

	it('nennt kein HEAD, wenn es kein GET gibt', async () => {
		const response = await call(methodNotAllowed('POST'), { method: 'GET' });
		expect(response.headers.get('allow')).toBe('POST');
	});
});

describe('parseQuery', () => {
	const spec = { text: 'text', count: 'int', flag: 'bool' } as const;
	const parse = (query: string) => parseQuery(new URLSearchParams(query), spec);

	it('wandelt Zahlen und Wahrheitswerte um', () => {
		expect(parse('text=Azul&count=4&flag=true')).toEqual({ text: 'Azul', count: 4, flag: true });
		expect(parse('flag=false')).toEqual({ flag: false });
		expect(parse('')).toEqual({});
		expect(parse('text=')).toEqual({ text: '' });
	});

	it('lässt Falsches unverändert, damit die Fachlogik es auf Deutsch ablehnt', () => {
		expect(parse('count=abc&flag=ja')).toEqual({ count: 'abc', flag: 'ja' });
		expect(parse('count=-1')).toEqual({ count: '-1' });
		expect(parse('count=1.5')).toEqual({ count: '1.5' });
	});

	it('lehnt unbekannte Namen mit 400 und dem Namen als Feld ab', () => {
		for (const name of ['bogus', '__proto__', 'constructor', 'toString']) {
			expect(() => parse(`${name}=1`)).toThrowError(
				expect.objectContaining({
					code: 'invalid',
					field: name,
					message: `Unbekannter Filter: ${name}.`
				})
			);
		}
	});

	it('lehnt wiederholte Namen ab', () => {
		expect(() => parse('count=1&count=2')).toThrowError(
			expect.objectContaining({ code: 'invalid', field: 'count' })
		);
	});
});

describe('restId', () => {
	it('liest positive ganze Zahlen', () => {
		expect(restId('7', 'Nicht da.')).toBe(7);
		expect(restId('1234567', 'Nicht da.')).toBe(1234567);
	});

	it.each([['abc'], ['0'], ['-1'], ['1.5'], ['007'], [' 7'], ['1e3'], ['99999999999999999999'], ['']])(
		'meldet „%s“ als nicht gefunden',
		(value) => {
			expect(() => restId(value, 'Dieses Spiel gibt es nicht.')).toThrowError(
				expect.objectContaining({ code: 'not_found', message: 'Dieses Spiel gibt es nicht.' })
			);
		}
	);
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { problem } from '#lib/texts/problem.js';
import { createSession } from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { api, methodNotAllowed, parseQuery, restId } from '#lib/server/api.js';
import { getRuntime } from '#lib/server/runtime.js';

const origin = 'https://games.example.org';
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
	readOnlyKey = createKey(fixture.db, fixture.a, 'Read', true).secret;
	const config = loadConfig({
		ORIGIN: origin,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: fake.issuer,
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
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

/** Calls a handler the way SvelteKit does; `locals` carries a session that must have no effect. */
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
		locals: { owner: fixture.a }
	};
	return (handler as (event: unknown) => Promise<Response> | Response)(event);
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const errorOf = async (response: Response) => (await response.json()).error;

describe('api: access', () => {
	const read = api({}, ({ owner }) => ({ accountId: owner.accountId }));

	it('says so if a key has expired', async () => {
		const { secret } = createKey(fixture.db, fixture.a, 'Old', false, '2026-01-01', new Date('2026-01-01T12:00:00Z'));
		const response = await call(read, { headers: bearer(secret) });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
		expect(await errorOf(response)).toEqual({
			code: 'unauthorized',
			message: expect.stringContaining('has expired or been replaced')
		});
	});

	it('requires a token and answers in the error format', async () => {
		const response = await call(read);
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer');
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(await errorOf(response)).toEqual({
			code: 'unauthorized',
			message: 'The key or token is missing or invalid.'
		});
	});

	it('gives the reason for an invalid token', async () => {
		const response = await call(read, { headers: bearer('wrong') });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe('Bearer error="invalid_token"');
	});

	it('does not accept a session cookie or locals.owner as sufficient', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		expect((await call(read, { headers: { cookie: `__Host-brb_session=${token}` } })).status).toBe(401);
		expect((await call(read, { headers: bearer(token) })).status).toBe(401);
	});

	it('gives the handler the account of the key', async () => {
		const response = await call(read, { headers: bearer(key) });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ accountId: fixture.a.accountId });
	});

	it('lets a read-only key read but not write', async () => {
		const run = vi.fn(() => ({ ok: true }));
		const write = api({ write: true }, run);
		const response = await call(write, { method: 'POST', headers: bearer(readOnlyKey), body: '{}' });
		expect(response.status).toBe(403);
		expect(await errorOf(response)).toMatchObject({ code: 'read_only' });
		expect(run).not.toHaveBeenCalled();
		expect((await call(read, { headers: bearer(readOnlyKey) })).status).toBe(200);
	});

	it('checks access before the body: without a token it stays at 401', async () => {
		const write = api({ write: true, body: 'required' }, () => ({}));
		expect((await call(write, { method: 'POST', body: '{broken' })).status).toBe(401);
		expect(
			(await call(write, { method: 'POST', headers: bearer(readOnlyKey), body: '{broken' })).status
		).toBe(403);
	});

	it('reports 503 when the provider is missing, but keys remain valid', async () => {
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

describe('api: origin', () => {
	const read = api({}, () => ({ ok: true }));

	it.each([['https://evil.example'], ['null'], ['http://games.example.org']])(
		'rejects requests from %s, even with a valid key',
		async (from) => {
			const response = await call(read, { headers: { ...bearer(key), origin: from } });
			expect(response.status).toBe(403);
			expect(await errorOf(response)).toMatchObject({ code: 'cross_origin' });
			expect(response.headers.get('access-control-allow-origin')).toBeNull();
		}
	);

	it('allows its own address and requests without an origin and never sends CORS headers', async () => {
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

	it('passes the JSON body on', async () => {
		const response = await post('{"name":"Cellar","list":[1,2]}');
		expect(await response.json()).toEqual({ body: { name: 'Cellar', list: [1, 2] } });
	});

	it('reports invalid JSON with 400 invalid', async () => {
		const response = await post('{"name":');
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toEqual({
			code: 'invalid',
			message: 'The body isn’t valid JSON.'
		});
	});

	it('requires a body with “required”, but not with “optional”', async () => {
		const missing = await post('');
		expect(missing.status).toBe(400);
		expect((await errorOf(missing)).code).toBe('invalid');

		const optional = api({ write: true, body: 'optional' }, ({ body }) => ({ body: body ?? null }));
		expect(await (await post('', optional)).json()).toEqual({ body: null });
		expect(await (await post('{"locationId":2}', optional)).json()).toEqual({ body: { locationId: 2 } });
		expect((await post('{', optional)).status).toBe(400);
	});

	it('reports a body that is too large with 413 instead of a server error', async () => {
		// The adapter makes reading fail with an error that carries the status 413.
		const stream = new ReadableStream({
			start: (controller) => controller.error(Object.assign(new Error('secret'), { status: 413 }))
		});
		const request = new Request(`${origin}/api/v1/games`, {
			method: 'POST',
			headers: bearer(key),
			body: stream,
			// @ts-expect-error Node demands `duplex` for streams, the DOM types do not know it.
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
			message: 'The request is too large. Split it into several smaller requests.'
		});
		expect(JSON.stringify(error.mock.calls) + JSON.stringify(info.mock.calls)).not.toContain('secret');
	});

	it('reads no body if the route expects none', async () => {
		const noBody = api({ write: true }, ({ body }) => ({ body: body ?? null }));
		expect(await (await post('{broken', noBody)).json()).toEqual({ body: null });
	});
});

describe('api: errors and answers', () => {
	const failing = (thrown: unknown) =>
		api({}, () => {
			throw thrown;
		});
	const get = (handler: Handler) => call(handler, { headers: bearer(key) });

	it.each([
		['invalid', 400],
		['not_found', 404],
		['conflict', 409]
	] as const)('maps %s to %i and names the field', async (code, status) => {
		const response = await get(failing(new DomainError(code, 'A readable message.', 'title')));
		expect(response.status).toBe(status);
		expect(await errorOf(response)).toEqual({ code, message: 'A readable message.', field: 'title' });
	});

	it('leaves out “field” if there is none', async () => {
		const response = await get(failing(new DomainError('conflict', 'Message.')));
		expect(await errorOf(response)).toEqual({ code: 'conflict', message: 'Message.' });
	});

	it('answers unexpected errors neutrally with 500 and logs only the name', async () => {
		class SqliteError extends Error {
			constructor(message: string) {
				super(message);
				this.name = 'SqliteError';
			}
		}
		const response = await get(failing(new SqliteError('secret detail: Anna, Azul')));
		expect(response.status).toBe(500);
		expect(await errorOf(response)).toEqual({
			code: 'internal',
			message: 'Something went wrong. Please try again later.'
		});
		expect(error).toHaveBeenCalledOnce();
		expect(error.mock.calls[0]).toEqual([`api GET ${ROUTE} 500 SqliteError`]);
	});

	it('returns JSON with the status of the route and forbids caching', async () => {
		const created = api({ write: true, status: 201 }, () => ({ id: 3 }));
		const response = await call(created, { method: 'POST', headers: bearer(key) });
		expect(response.status).toBe(201);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({ id: 3 });
		const failed = await call(api({}, () => ({})));
		expect(failed.headers.get('cache-control')).toBe('no-store');
	});

	it('answers 204 without content', async () => {
		const removed = api({ write: true, status: 204 }, () => undefined);
		const response = await call(removed, { method: 'DELETE', headers: bearer(key) });
		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('cache-control')).toBe('no-store');
	});

	it('passes on parameters, filters and time', async () => {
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

	it('rejects search parameters the route does not know, even if it knows none', async () => {
		const none = await call(api({}, () => ({})), { headers: bearer(key), search: '?x=1' });
		expect(none.status).toBe(400);
		expect(await errorOf(none)).toEqual({
			code: 'invalid',
			message: 'Unknown filter: x.',
			field: 'x'
		});
		const some = api({ query: { text: 'text' } }, () => ({}));
		expect((await call(some, { headers: bearer(key), search: '?text=a&y=1' })).status).toBe(400);
		expect((await call(some, { headers: bearer(key), search: '?text=a' })).status).toBe(200);
	});
});

describe('api: log', () => {
	it('names method, route pattern, status and error code, and nothing else', async () => {
		const read = api({ query: { text: 'text' } }, () => {
			throw new DomainError('not_found', 'This game doesn’t exist. Anna, Azul', 'id');
		});
		await call(read, { headers: bearer(key), search: '?text=SecretTitle', params: { id: '7' } });
		await call(api({}, () => ({ ok: true })), { headers: bearer(key) });
		await call(api({}, () => ({})));

		const lines = [...info.mock.calls, ...error.mock.calls].map((args) => args.join(' '));
		expect(lines).toEqual([
			`api GET ${ROUTE} 404 not_found`,
			`api GET ${ROUTE} 200`,
			`api GET ${ROUTE} 401 unauthorized`
		]);
		const all = lines.join('\n');
		for (const secret of [key, 'Anna', 'Azul', 'SecretTitle', '/api/v1/games/7']) {
			expect(all).not.toContain(secret);
		}
	});
});

describe('methodNotAllowed', () => {
	it('answers with 405, Allow and the error format without requiring access', async () => {
		const handler = methodNotAllowed('GET', 'PATCH');
		const response = await call(handler, { method: 'DELETE' });
		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('GET, HEAD, PATCH');
		expect(await errorOf(response)).toMatchObject({ code: 'method_not_allowed' });
		expect(response.headers.get('access-control-allow-origin')).toBeNull();
	});

	it('names no HEAD if there is no GET', async () => {
		const response = await call(methodNotAllowed('POST'), { method: 'GET' });
		expect(response.headers.get('allow')).toBe('POST');
	});
});

describe('parseQuery', () => {
	const spec = { text: 'text', count: 'int', flag: 'bool' } as const;
	const parse = (query: string) => parseQuery(new URLSearchParams(query), spec);

	it('converts numbers and booleans', () => {
		expect(parse('text=Azul&count=4&flag=true')).toEqual({ text: 'Azul', count: 4, flag: true });
		expect(parse('flag=false')).toEqual({ flag: false });
		expect(parse('')).toEqual({});
		expect(parse('text=')).toEqual({ text: '' });
	});

	it('leaves wrong values unchanged, so that the domain logic rejects them with its own message', () => {
		expect(parse('count=abc&flag=yes')).toEqual({ count: 'abc', flag: 'yes' });
		expect(parse('count=-1')).toEqual({ count: '-1' });
		expect(parse('count=1.5')).toEqual({ count: '1.5' });
	});

	it('rejects unknown names with 400 and the name as the field', () => {
		for (const name of ['bogus', '__proto__', 'constructor', 'toString']) {
			expect(() => parse(`${name}=1`)).toThrowError(
				expect.objectContaining({
					code: 'invalid',
					field: name,
					message: `Unknown filter: ${name}.`
				})
			);
		}
	});

	it('rejects repeated names', () => {
		expect(() => parse('count=1&count=2')).toThrowError(
			expect.objectContaining({ code: 'invalid', field: 'count' })
		);
	});
});

describe('restId', () => {
	it('reads positive whole numbers', () => {
		expect(restId('7', problem('gameMissing'))).toBe(7);
		expect(restId('1234567', problem('gameMissing'))).toBe(1234567);
	});

	it.each([['abc'], ['0'], ['-1'], ['1.5'], ['007'], [' 7'], ['1e3'], ['99999999999999999999'], ['']])(
		'reports “%s” as not found',
		(value) => {
			expect(() => restId(value, problem('gameMissing'))).toThrowError(
				expect.objectContaining({ code: 'not_found', message: 'This game doesn’t exist.' })
			);
		}
	);
});

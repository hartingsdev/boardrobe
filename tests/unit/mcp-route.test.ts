import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { createSession } from '#lib/server/auth/session.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { DELETE, GET, POST } from '../../src/routes/mcp/+server';
import * as metadata from '../../src/routes/.well-known/oauth-protected-resource/[...path]/+server';

const origin = 'https://games.example.org';
const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`;

let fixture: ReturnType<typeof testDb>;
let fake: FakeOidc;
let key: string;

beforeEach(async () => {
	fixture = testDb();
	fake = await startFakeOidc();
	key = createKey(fixture.db, fixture.a, 'Test', false).secret;
	const config = loadConfig({
		ORIGIN: `${origin}/`,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: fake.issuer,
		OIDC_CLIENT_ID: 'client',
		OIDC_CLIENT_SECRET: 'secret',
		SESSION_SECRET: 'x'.repeat(32)
	});
	vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config });
});
afterEach(async () => {
	vi.restoreAllMocks();
	await fake.stop();
});

const handlers = { POST, GET, DELETE };

const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

async function call(
	headers: Record<string, string> = {},
	method: keyof typeof handlers = 'POST',
	body: string = JSON.stringify(listTools)
): Promise<Response> {
	const request = new Request(`${origin}/mcp`, {
		method,
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream',
			...headers
		},
		body: method === 'POST' ? body : undefined
	});
	// A session in locals must have no effect.
	const locals = { accountId: fixture.a };
	return handlers[method]({ request, locals } as unknown as Parameters<typeof POST>[0]);
}

describe('/mcp', () => {
	it('demands a token and gives the address of the metadata', async () => {
		for (const method of ['POST', 'GET', 'DELETE'] as const) {
			const response = await call({}, method);
			expect(response.status).toBe(401);
			expect(response.headers.get('www-authenticate')).toBe(challenge);
		}
	});

	it('does not accept a session cookie', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		expect((await call({ cookie: `__Host-brb_session=${token}` })).status).toBe(401);
		expect((await call({ authorization: `Bearer ${token}` })).status).toBe(401);
	});

	it('says so if a key has expired', async () => {
		const { secret } = createKey(fixture.db, fixture.a, 'Old', false, '2026-01-01', new Date('2026-01-01T12:00:00Z'));
		const response = await call({ authorization: `Bearer ${secret}` });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe(`${challenge}, error="invalid_token"`);
		expect((await response.json()).message).toContain('has expired or been replaced');
	});

	it('gives the reason for an invalid token', async () => {
		const response = await call({ authorization: 'Bearer wrong' });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe(`${challenge}, error="invalid_token"`);
	});

	it('answers with a key, without a session identifier', async () => {
		const response = await call({ authorization: `Bearer ${key}` });
		expect(response.status).toBe(200);
		expect(response.headers.get('mcp-session-id')).toBeNull();
		const { tools } = (await response.json()).result;
		expect(tools.map((tool: { name: string }) => tool.name)).toContain('check_connection');
		expect(tools).toHaveLength(23);
	});

	it('allows only POST, because there are no sessions', async () => {
		for (const method of ['GET', 'DELETE'] as const) {
			const response = await call({ authorization: `Bearer ${key}` }, method);
			expect(response.status).toBe(405);
			expect(response.headers.get('allow')).toBe('POST');
		}
	});

	describe('batch requests', () => {
		const cancelled = {
			jsonrpc: '2.0',
			method: 'notifications/cancelled',
			params: { requestId: 1, reason: 'Abort' }
		};
		const authorized = () => ({ authorization: `Bearer ${key}` });

		// A request that is cancelled in the same call would never get an answer.
		it.each([
			['a request with the cancellation of the same request', [listTools, cancelled]],
			['several requests', [listTools, { ...listTools, id: 2 }]],
			['a single request in a list', [listTools]],
			['an empty list', []]
		])('rejects %s with 400', async (_name, batch) => {
			const response = await call(authorized(), 'POST', JSON.stringify(batch));
			expect(response.status).toBe(400);
			const body = await response.json();
			expect(body.jsonrpc).toBe('2.0');
			expect(body.id).toBeNull();
			expect(body.error.code).toBe(-32600);
		});

		it('checks access first: without a token it stays at 401', async () => {
			const response = await call({}, 'POST', JSON.stringify([listTools]));
			expect(response.status).toBe(401);
		});

		it('still answers single notifications, even without a request', async () => {
			const response = await call(authorized(), 'POST', JSON.stringify(cancelled));
			expect(response.status).toBe(202);
		});

		it('still reports invalid JSON with 400', async () => {
			const response = await call(authorized(), 'POST', '[{"jsonrpc"');
			expect(response.status).toBe(400);
			expect((await response.json()).error.code).toBe(-32700);
		});
	});

	it.each([[origin], ['https://claude.ai']])('allows requests from %s', async (from) => {
		expect((await call({ authorization: `Bearer ${key}`, origin: from })).status).toBe(200);
	});

	it.each([
		['https://evil.example'],
		['https://claude.ai.evil.example'],
		['http://claude.ai'],
		['null']
	])('rejects requests from %s with 403', async (from) => {
		expect((await call({ authorization: `Bearer ${key}`, origin: from })).status).toBe(403);
	});

	it('reports 503 when the provider is missing, but keys remain valid', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const token = fake.idToken({ iss: fake.issuer, sub: 'anna', aud: 'client', exp: 9e9 });
		await fake.stop();
		const response = await call({ authorization: `Bearer ${token}` });
		expect(response.status).toBe(503);
		expect(response.headers.get('www-authenticate')).toBeNull();
		expect(log).toHaveBeenCalledOnce();
		expect(JSON.stringify(log.mock.calls)).not.toContain(token);
		expect((await call({ authorization: `Bearer ${key}` })).status).toBe(200);
	});
});

describe('/.well-known/oauth-protected-resource', () => {
	const get = async (path: string) =>
		metadata.GET({ params: { path } } as unknown as Parameters<typeof metadata.GET>[0]);

	it.each([['mcp'], ['']])('describes the resource publicly under “%s”', async (path) => {
		const response = await get(path);
		expect(response.status).toBe(200);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(await response.json()).toEqual({
			resource: `${origin}/mcp`,
			authorization_servers: [fake.issuer],
			scopes_supported: ['openid', 'offline_access'],
			bearer_methods_supported: ['header']
		});
	});

	it('names the configured issuer if the provider does not answer', async () => {
		await fake.stop();
		const response = await get('mcp');
		expect(response.status).toBe(200);
		// Exactly the text from OIDC_ISSUER: `new URL(...).href` appends a slash that the provider may
		// not write, and Claude compares the issuer literally.
		expect((await response.json()).authorization_servers).toEqual([fake.issuer]);
		expect(fake.issuer.endsWith('/')).toBe(false);
	});

	it('names the issuer of the separate client for AI programs, even if it does not answer', async () => {
		const { config } = getRuntime();
		const separate = await startFakeOidc();
		const mcpClient = {
			issuer: new URL(separate.issuer),
			issuerText: separate.issuer,
			clientId: 'client-ai',
			audiences: ['client-ai']
		};
		const servers = async () => {
			// A new object each time, because the discovery is cached per client.
			vi.mocked(getRuntime).mockReturnValue({
				db: fixture.db,
				config: { ...config, mcpClient: { ...mcpClient } }
			});
			return (await (await get('mcp')).json()).authorization_servers;
		};
		expect(await servers()).toEqual([separate.issuer]);
		await separate.stop();
		expect(await servers()).toEqual([separate.issuer]);
	});

	it('knows no other resources', async () => {
		await expect(get('other')).rejects.toMatchObject({ status: 404 });
	});

	it('answers the browser’s preflight request', async () => {
		const response = await metadata.OPTIONS({} as Parameters<typeof metadata.OPTIONS>[0]);
		expect(response.status).toBe(204);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(response.headers.get('access-control-allow-methods')).toBe('GET');
		expect(response.headers.get('access-control-allow-headers')).toBe('MCP-Protocol-Version');
	});
});

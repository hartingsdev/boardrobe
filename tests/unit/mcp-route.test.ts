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

const origin = 'https://spiele.example.org';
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
		OIDC_CLIENT_SECRET: 'geheim',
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
	// Eine Sitzung in locals darf nichts bewirken.
	const locals = { accountId: fixture.a };
	return handlers[method]({ request, locals } as unknown as Parameters<typeof POST>[0]);
}

describe('/mcp', () => {
	it('verlangt ein Token und nennt die Adresse der Metadaten', async () => {
		for (const method of ['POST', 'GET', 'DELETE'] as const) {
			const response = await call({}, method);
			expect(response.status).toBe(401);
			expect(response.headers.get('www-authenticate')).toBe(challenge);
		}
	});

	it('nimmt ein Sitzungscookie nicht an', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		expect((await call({ cookie: `__Host-bs_session=${token}` })).status).toBe(401);
		expect((await call({ authorization: `Bearer ${token}` })).status).toBe(401);
	});

	it('nennt bei einem ungültigen Token den Grund', async () => {
		const response = await call({ authorization: 'Bearer falsch' });
		expect(response.status).toBe(401);
		expect(response.headers.get('www-authenticate')).toBe(`${challenge}, error="invalid_token"`);
	});

	it('antwortet mit Schlüssel, ohne Sitzungskennung', async () => {
		const response = await call({ authorization: `Bearer ${key}` });
		expect(response.status).toBe(200);
		expect(response.headers.get('mcp-session-id')).toBeNull();
		const { tools } = (await response.json()).result;
		expect(tools.map((tool: { name: string }) => tool.name)).toContain('verbindung_pruefen');
		expect(tools).toHaveLength(18);
	});

	it('erlaubt nur POST, weil es keine Sitzungen gibt', async () => {
		for (const method of ['GET', 'DELETE'] as const) {
			const response = await call({ authorization: `Bearer ${key}` }, method);
			expect(response.status).toBe(405);
			expect(response.headers.get('allow')).toBe('POST');
		}
	});

	describe('Sammelanfragen', () => {
		const cancelled = {
			jsonrpc: '2.0',
			method: 'notifications/cancelled',
			params: { requestId: 1, reason: 'Abbruch' }
		};
		const authorized = () => ({ authorization: `Bearer ${key}` });

		// Eine Anfrage, die im selben Aufruf abgebrochen wird, bekäme nie eine Antwort.
		it.each([
			['Anfrage mit Abbruch derselben Anfrage', [listTools, cancelled]],
			['mehrere Anfragen', [listTools, { ...listTools, id: 2 }]],
			['eine einzelne Anfrage in einer Liste', [listTools]],
			['eine leere Liste', []]
		])('lehnt %s mit 400 ab', async (_name, batch) => {
			const response = await call(authorized(), 'POST', JSON.stringify(batch));
			expect(response.status).toBe(400);
			const body = await response.json();
			expect(body.jsonrpc).toBe('2.0');
			expect(body.id).toBeNull();
			expect(body.error.code).toBe(-32600);
		});

		it('prüft zuerst den Zugang: ohne Token bleibt es bei 401', async () => {
			const response = await call({}, 'POST', JSON.stringify([listTools]));
			expect(response.status).toBe(401);
		});

		it('beantwortet einzelne Meldungen weiterhin, auch ohne Anfrage', async () => {
			const response = await call(authorized(), 'POST', JSON.stringify(cancelled));
			expect(response.status).toBe(202);
		});

		it('meldet ungültiges JSON wie bisher mit 400', async () => {
			const response = await call(authorized(), 'POST', '[{"jsonrpc"');
			expect(response.status).toBe(400);
			expect((await response.json()).error.code).toBe(-32700);
		});
	});

	it.each([[origin], ['https://claude.ai']])('lässt Anfragen von %s zu', async (from) => {
		expect((await call({ authorization: `Bearer ${key}`, origin: from })).status).toBe(200);
	});

	it.each([
		['https://evil.example'],
		['https://claude.ai.evil.example'],
		['http://claude.ai'],
		['null']
	])('lehnt Anfragen von %s mit 403 ab', async (from) => {
		expect((await call({ authorization: `Bearer ${key}`, origin: from })).status).toBe(403);
	});

	it('meldet 503, wenn der Anbieter fehlt, aber Schlüssel gelten weiter', async () => {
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

	it.each([['mcp'], ['']])('beschreibt die Ressource unter „%s“ öffentlich', async (path) => {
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

	it('nennt den konfigurierten Aussteller, wenn der Anbieter nicht antwortet', async () => {
		await fake.stop();
		const response = await get('mcp');
		expect(response.status).toBe(200);
		// Genau der Text aus OIDC_ISSUER: `new URL(...).href` hängt einen Schrägstrich an, den der
		// Anbieter vielleicht nicht schreibt, und Claude vergleicht den Aussteller buchstäblich.
		expect((await response.json()).authorization_servers).toEqual([fake.issuer]);
		expect(fake.issuer.endsWith('/')).toBe(false);
	});

	it('kennt keine anderen Ressourcen', async () => {
		await expect(get('anderes')).rejects.toMatchObject({ status: 404 });
	});

	it('beantwortet die Vorabfrage des Browsers', async () => {
		const response = await metadata.OPTIONS({} as Parameters<typeof metadata.OPTIONS>[0]);
		expect(response.status).toBe(204);
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(response.headers.get('access-control-allow-methods')).toBe('GET');
		expect(response.headers.get('access-control-allow-headers')).toBe('MCP-Protocol-Version');
	});
});

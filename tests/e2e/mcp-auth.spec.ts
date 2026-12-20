import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, test } from '../support/test';
import { createKey } from '../../src/lib/server/auth/keys';
import { accountFor } from '../../src/lib/server/auth/session';
import { tokensFor } from '../support/oidc';

const provider = 'http://127.0.0.1:4174';
const app = 'http://127.0.0.1:4173';

function withDb<T>(use: (db: Database.Database) => T): T {
	const db = new Database('.e2e-data/data/app.db');
	try {
		return use(db);
	} finally {
		db.close();
	}
}

/** As long as there is no interface for keys, the test creates them directly. */
const keyFor = (user: string, readOnly: boolean) =>
	withDb((db) => createKey(db, accountFor(db, provider, user), 'Browser test', readOnly).secret);

/** Connects like an AI program, lists the tools and calls `check_connection`. */
async function checkConnection(token: string) {
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', app), {
			requestInit: { headers: { authorization: `Bearer ${token}` } }
		})
	);
	try {
		const { tools } = await client.listTools();
		const result = await client.callTool({ name: 'check_connection', arguments: {} });
		const [content] = result.content as { type: string; text: string }[];
		expect(JSON.parse(content.text)).toEqual(result.structuredContent);
		return { tools: tools.map((tool) => tool.name), result: result.structuredContent };
	} finally {
		await client.close();
	}
}

test('POST /mcp without a token gives 401 and points to the metadata', async ({ request }) => {
	const response = await request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }
	});
	expect(response.status()).toBe(401);
	expect(response.headers()['www-authenticate']).toBe(
		`Bearer resource_metadata="${app}/.well-known/oauth-protected-resource/mcp"`
	);
});

for (const path of ['', '/mcp']) {
	test(`/.well-known/oauth-protected-resource${path} names resource and issuer`, async ({
		request
	}) => {
		const response = await request.get(`/.well-known/oauth-protected-resource${path}`, {
			maxRedirects: 0
		});
		expect(response.status()).toBe(200);
		expect(response.headers()['access-control-allow-origin']).toBe('*');
		expect(await response.json()).toMatchObject({
			resource: `${app}/mcp`,
			// Agents sign in with the separate client, which has an issuer of its own.
			authorization_servers: ['http://127.0.0.1:4177']
		});
	});
}

test('an MCP client with a key can check the connection', async () => {
	const { tools, result } = await checkConnection(keyFor('anna', false));
	expect(tools).toContain('check_connection');
	expect(result).toEqual({ ok: true, canWrite: true });
});

test('a read-only key reports canWrite: false', async () => {
	expect((await checkConnection(keyFor('anna', true))).result).toEqual({
		ok: true,
		canWrite: false
	});
});

test('an access token of the provider belongs to the same account as the web sign-in', async ({
	page
}) => {
	await page.goto('/games');
	await page.getByRole('button', { name: 'ben' }).click();
	await expect(page).toHaveURL('/games');

	const { accessToken } = await tokensFor(provider, 'ben');
	expect((await checkConnection(accessToken)).result).toEqual({ ok: true, canWrite: true });
	const count = withDb((db) =>
		db.prepare("SELECT count(*) AS n FROM accounts WHERE sub = 'ben'").get()
	);
	expect(count).toEqual({ n: 1 });
});

test('a session in the browser does not open /mcp', async ({ page }) => {
	await page.goto('/games');
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL('/games');
	const response = await page.request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }
	});
	expect(response.status()).toBe(401);
});

test('a batch that cancels one of its own requests gives 400 instead of hanging', async ({
	request
}) => {
	const response = await request.post('/mcp', {
		headers: {
			authorization: `Bearer ${keyFor('anna', false)}`,
			accept: 'application/json, text/event-stream'
		},
		data: [
			{ jsonrpc: '2.0', id: 1, method: 'tools/list' },
			{ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }
		],
		timeout: 5_000
	});
	expect(response.status()).toBe(400);
	expect((await response.json()).error.code).toBe(-32600);
});

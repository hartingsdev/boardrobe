import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, test } from '@playwright/test';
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

/** Solange es keine Oberfläche für Schlüssel gibt, legt der Test sie direkt an. */
const keyFor = (user: string, readOnly: boolean) =>
	withDb((db) => createKey(db, accountFor(db, provider, user), 'Browsertest', readOnly).secret);

/** Verbindet sich wie ein KI-Programm, listet die Werkzeuge und ruft `verbindung_pruefen` auf. */
async function checkConnection(token: string) {
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', app), {
			requestInit: { headers: { authorization: `Bearer ${token}` } }
		})
	);
	try {
		const { tools } = await client.listTools();
		const result = await client.callTool({ name: 'verbindung_pruefen', arguments: {} });
		const [content] = result.content as { type: string; text: string }[];
		expect(JSON.parse(content.text)).toEqual(result.structuredContent);
		return { tools: tools.map((tool) => tool.name), result: result.structuredContent };
	} finally {
		await client.close();
	}
}

test('POST /mcp ohne Token ergibt 401 und verweist auf die Metadaten', async ({ request }) => {
	const response = await request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }
	});
	expect(response.status()).toBe(401);
	expect(response.headers()['www-authenticate']).toBe(
		`Bearer resource_metadata="${app}/.well-known/oauth-protected-resource/mcp"`
	);
});

for (const path of ['', '/mcp']) {
	test(`/.well-known/oauth-protected-resource${path} nennt Ressource und Aussteller`, async ({
		request
	}) => {
		const response = await request.get(`/.well-known/oauth-protected-resource${path}`, {
			maxRedirects: 0
		});
		expect(response.status()).toBe(200);
		expect(response.headers()['access-control-allow-origin']).toBe('*');
		expect(await response.json()).toMatchObject({
			resource: `${app}/mcp`,
			authorization_servers: [provider]
		});
	});
}

test('ein MCP-Client mit Schlüssel kann die Verbindung prüfen', async () => {
	const { tools, result } = await checkConnection(keyFor('anna', false));
	expect(tools).toContain('verbindung_pruefen');
	expect(result).toEqual({ ok: true, schreiben: true });
});

test('ein Nur-lesen-Schlüssel meldet schreiben: false', async () => {
	expect((await checkConnection(keyFor('anna', true))).result).toEqual({
		ok: true,
		schreiben: false
	});
});

test('ein Zugriffstoken des Anbieters gehört zum selben Konto wie die Web-Anmeldung', async ({
	page
}) => {
	await page.goto('/spiele');
	await page.getByRole('button', { name: 'ben' }).click();
	await expect(page).toHaveURL('/spiele');

	const { accessToken } = await tokensFor(provider, 'ben');
	expect((await checkConnection(accessToken)).result).toEqual({ ok: true, schreiben: true });
	const count = withDb((db) =>
		db.prepare("SELECT count(*) AS n FROM accounts WHERE sub = 'ben'").get()
	);
	expect(count).toEqual({ n: 1 });
});

test('eine Sitzung im Browser öffnet /mcp nicht', async ({ page }) => {
	await page.goto('/spiele');
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL('/spiele');
	const response = await page.request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'tools/list' }
	});
	expect(response.status()).toBe(401);
});

test('eine Sammelanfrage mit Abbruch derselben Anfrage ergibt 400, statt zu hängen', async ({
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

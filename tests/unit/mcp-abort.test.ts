import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));
vi.mock('#lib/server/mcp.js', () => ({ buildMcpServer: vi.fn() }));

import { buildMcpServer } from '#lib/server/mcp.js';
import { getRuntime } from '#lib/server/runtime.js';
import { POST } from '../../src/routes/mcp/+server';

const origin = 'https://spiele.example.org';

let fake: FakeOidc;
let key: string;
let started: PromiseWithResolvers<AbortSignal>;
let close: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
	const fixture = testDb();
	fake = await startFakeOidc();
	key = createKey(fixture.db, fixture.a, 'Test', false).secret;
	vi.mocked(getRuntime).mockReturnValue({
		db: fixture.db,
		config: loadConfig({
			ORIGIN: origin,
			DATA_DIR: '/tmp/unused',
			BACKUP_DIR: '/tmp/unused',
			OIDC_ISSUER: fake.issuer,
			OIDC_CLIENT_ID: 'client',
			OIDC_CLIENT_SECRET: 'geheim',
			SESSION_SECRET: 'x'.repeat(32)
		})
	});

	// Ein Werkzeug, das nie antwortet; es meldet das Signal, das beim Abbruch gesetzt werden soll.
	started = Promise.withResolvers<AbortSignal>();
	vi.mocked(buildMcpServer).mockImplementation(() => {
		const server = new McpServer({ name: 'test', version: '1' });
		server.registerTool('haengt', { inputSchema: {} }, (_args, extra) => {
			started.resolve(extra.signal);
			return new Promise(() => {});
		});
		close = vi.spyOn(server, 'close');
		return server;
	});
});
afterEach(async () => {
	vi.restoreAllMocks();
	await fake.stop();
});

async function hangingCall(signal: AbortSignal): Promise<Response> {
	const request = new Request(`${origin}/mcp`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream',
			authorization: `Bearer ${key}`
		},
		body: JSON.stringify({
			jsonrpc: '2.0',
			id: 1,
			method: 'tools/call',
			params: { name: 'haengt', arguments: {} }
		}),
		signal
	});
	return POST({ request, locals: {} } as unknown as Parameters<typeof POST>[0]);
}

describe('/mcp bei abgebrochener Anfrage', () => {
	it('schließt den Server und bricht laufende Werkzeuge ab', async () => {
		const client = new AbortController();
		void hangingCall(client.signal);
		const toolSignal = await started.promise;

		expect(close).not.toHaveBeenCalled();
		expect(toolSignal.aborted).toBe(false);
		client.abort();

		await vi.waitFor(() => expect(close).toHaveBeenCalled());
		expect(toolSignal.aborted).toBe(true);
	});

	it('meldet, wenn sich der Server nach dem Abbruch nicht schließen lässt, statt abzustürzen', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			const client = new AbortController();
			void hangingCall(client.signal);
			await started.promise;
			close.mockRejectedValue(new Error('geheime Einzelheit'));
			client.abort();

			await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
			// Ohne Einzelheiten aus dem Fehler: Meldungen können Namen und Notizen enthalten.
			expect(JSON.stringify(log.mock.calls)).not.toContain('geheime Einzelheit');
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('beginnt gar nicht erst, wenn die Anfrage schon abgebrochen ist', async () => {
		const response = await hangingCall(AbortSignal.abort());
		expect(response.status).toBe(499);
		expect(buildMcpServer).not.toHaveBeenCalled();
	});

	it('lässt den Server offen, solange der Aufrufer wartet', async () => {
		const client = new AbortController();
		void hangingCall(client.signal);
		await started.promise;
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(close).not.toHaveBeenCalled();
		client.abort();
	});
});

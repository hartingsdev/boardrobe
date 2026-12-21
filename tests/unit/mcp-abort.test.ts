import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { loadConfig } from '#lib/server/config.js';
import { until } from '../support/until';
import { testDb } from '../support/db';
import { startFakeOidc, type FakeOidc } from '../support/fake-oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));
vi.mock('#lib/server/mcp.js', () => ({ buildMcpServer: vi.fn() }));

import { buildMcpServer } from '#lib/server/mcp.js';
import { getRuntime } from '#lib/server/runtime.js';
import { POST } from '../../src/routes/mcp/+server';

const origin = 'https://games.example.org';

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
			OIDC_CLIENT_SECRET: 'secret',
			SESSION_SECRET: 'x'.repeat(32)
		})
	});

	// A tool that never answers; it reports the signal that should be set on an abort.
	started = Promise.withResolvers<AbortSignal>();
	vi.mocked(buildMcpServer).mockImplementation(() => {
		const server = new McpServer({ name: 'test', version: '1' });
		server.registerTool('hangs', { inputSchema: {} }, (_args, extra) => {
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
			params: { name: 'hangs', arguments: {} }
		}),
		signal
	});
	return POST({ request, locals: {} } as unknown as Parameters<typeof POST>[0]);
}

describe('/mcp with an aborted request', () => {
	it('closes the server and aborts running tools', async () => {
		const client = new AbortController();
		void hangingCall(client.signal);
		const toolSignal = await started.promise;

		expect(close).not.toHaveBeenCalled();
		expect(toolSignal.aborted).toBe(false);
		client.abort();

		await until(() => close.mock.calls.length > 0);
		expect(toolSignal.aborted).toBe(true);
	});

	it('reports if the server cannot be closed after the abort, instead of crashing', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			const client = new AbortController();
			void hangingCall(client.signal);
			await started.promise;
			close.mockRejectedValue(new Error('secret detail'));
			client.abort();

			await until(() => log.mock.calls.length > 0);
			expect(log).toHaveBeenCalledOnce();
			// Without details from the error: messages can contain names and notes.
			expect(JSON.stringify(log.mock.calls)).not.toContain('secret detail');
			// Node reports unhandled rejections before the next round of the event loop.
			await new Promise((resolve) => setImmediate(resolve));
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});

	it('does not even begin if the request has already been aborted', async () => {
		const response = await hangingCall(AbortSignal.abort());
		expect(response.status).toBe(499);
		expect(buildMcpServer).not.toHaveBeenCalled();
	});

	it('leaves the server open as long as the caller is waiting', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
		try {
			const client = new AbortController();
			void hangingCall(client.signal);
			await started.promise;
			await vi.advanceTimersByTimeAsync(10 * 60_000);
			expect(close).not.toHaveBeenCalled();
			client.abort();
		} finally {
			vi.useRealTimers();
		}
	});
});

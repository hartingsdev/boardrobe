import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createKey } from '#lib/server/auth/keys.js';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { POST } from '../../src/routes/api/v1/games/import/+server';

const config = loadConfig({
	ORIGIN: 'http://127.0.0.1:4173',
	DATA_DIR: '/tmp/unused',
	BACKUP_DIR: '/tmp/unused',
	OIDC_ISSUER: 'https://id.example.org/',
	OIDC_CLIENT_ID: 'client',
	OIDC_CLIENT_SECRET: 'secret',
	SESSION_SECRET: 'x'.repeat(32)
});

let secret: string;
beforeEach(() => {
	const { db, a } = testDb();
	secret = createKey(db, a, 'Test', false).secret;
	vi.mocked(getRuntime).mockReturnValue({ db, config });
	vi.spyOn(console, 'info').mockImplementation(() => {});
});

async function send(body: unknown) {
	const url = new URL('/api/v1/games/import', config.origin);
	const request = new Request(url, {
		method: 'POST',
		headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	const event = { request, url, params: {}, route: { id: '/api/v1/games/import' } };
	const response = await POST(event as unknown as Parameters<typeof POST>[0]);
	return { status: response.status, body: await response.json() };
}

describe('POST /games/import: shape of the body', () => {
	it.each([
		['dryRun missing', { rows: [] }, 'dryRun must be true or false.', 'dryRun'],
		['rows missing', { dryRun: true }, 'The games must be given as a list.', 'rows'],
		['both missing', {}, 'The games must be given as a list.', 'rows'],
		['unknown field instead of dryRun', { probe: true, rows: [] }, 'Unknown field: probe.', 'probe'],
		['additional unknown field', { dryRun: true, rows: [], x: 1 }, 'Unknown field: x.', 'x']
	])('%s: readable message and affected field', async (_, body, message, field) => {
		expect(await send(body)).toEqual({ status: 400, body: { error: { code: 'invalid', message, field } } });
	});

	it('accepts a complete body', async () => {
		expect(await send({ dryRun: true, rows: [] })).toEqual({ status: 200, body: { dryRun: true, rows: [] } });
	});
});

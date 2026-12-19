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
	OIDC_CLIENT_SECRET: 'geheim',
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

describe('POST /games/import: Form des Bodys', () => {
	it.each([
		['dryRun fehlt', { rows: [] }, 'Der Probelauf muss ja oder nein sein.', 'dryRun'],
		['rows fehlt', { dryRun: true }, 'Die Spiele müssen als Liste angegeben werden.', 'rows'],
		['beides fehlt', {}, 'Die Spiele müssen als Liste angegeben werden.', 'rows'],
		['unbekannte Angabe statt dryRun', { probelauf: true, rows: [] }, 'Unbekannte Angabe: probelauf.', 'probelauf'],
		['unbekannte Angabe dazu', { dryRun: true, rows: [], x: 1 }, 'Unbekannte Angabe: x.', 'x']
	])('%s: deutsche Meldung und betroffenes Feld', async (_, body, message, field) => {
		expect(await send(body)).toEqual({ status: 400, body: { error: { code: 'invalid', message, field } } });
	});

	it('nimmt einen vollständigen Body an', async () => {
		expect(await send({ dryRun: true, rows: [] })).toEqual({ status: 200, body: { dryRun: true, rows: [] } });
	});
});

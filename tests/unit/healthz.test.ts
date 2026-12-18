import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { GET } from '../../src/routes/healthz/+server';

const call = () => GET({} as Parameters<typeof GET>[0]);

describe('GET /healthz', () => {
	beforeEach(() => {
		vi.mocked(getRuntime).mockReset();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	it('antwortet mit 200 und {"ok":true}, wenn die Datenbank antwortet', async () => {
		vi.mocked(getRuntime).mockReturnValue({ db: testDb().db } as ReturnType<typeof getRuntime>);
		const response = await call();
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
	});

	it('antwortet mit 503 und {"ok":false}, wenn die Datenbank geschlossen ist', async () => {
		const { db } = testDb();
		db.close();
		vi.mocked(getRuntime).mockReturnValue({ db } as ReturnType<typeof getRuntime>);
		const response = await call();
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ ok: false });
	});

	it('antwortet mit 503, wenn die Konfiguration fehlt', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Konfiguration unvollständig: ORIGIN');
		});
		const response = await call();
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ ok: false });
	});
});

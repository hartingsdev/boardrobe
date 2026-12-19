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

	it('answers with 200 and {"ok":true} if the database answers', async () => {
		vi.mocked(getRuntime).mockReturnValue({ db: testDb().db } as ReturnType<typeof getRuntime>);
		const response = await call();
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
	});

	it('answers with 503 and {"ok":false} if the database is closed', async () => {
		const { db } = testDb();
		db.close();
		vi.mocked(getRuntime).mockReturnValue({ db } as ReturnType<typeof getRuntime>);
		const response = await call();
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ ok: false });
	});

	it('answers with 503 if the configuration is missing', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Invalid configuration: ORIGIN is missing');
		});
		const response = await call();
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ ok: false });
	});
});

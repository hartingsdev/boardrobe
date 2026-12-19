import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '#lib/server/config.js';
import { createSession, accountForSession } from '#lib/server/auth/session.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { POST } from '../../src/routes/auth/logout/+server';

const config = loadConfig({
	ORIGIN: 'http://127.0.0.1:4173',
	DATA_DIR: '/tmp/unused',
	BACKUP_DIR: '/tmp/unused',
	OIDC_ISSUER: 'https://id.example.org/',
	OIDC_CLIENT_ID: 'client',
	OIDC_CLIENT_SECRET: 'secret',
	SESSION_SECRET: 'x'.repeat(32)
});

let fixture: ReturnType<typeof testDb>;
beforeEach(() => {
	fixture = testDb();
	vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config });
});

function logout(token: string | undefined) {
	const cookies = {
		get: vi.fn((name: string) => (name === 'brb_session' ? token : undefined)),
		set: vi.fn(),
		delete: vi.fn()
	};
	const result = POST({ cookies } as unknown as Parameters<typeof POST>[0]) as Response;
	return { cookies, result };
}

describe('Signing out', () => {
	it('ends the session, deletes the cookie and redirects to the start page', () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const { cookies, result } = logout(token);
		expect(result.status).toBe(303);
		expect(result.headers.get('location')).toBe('/');
		expect(accountForSession(fixture.db, token, new Date())).toBeNull();
		expect(cookies.delete).toHaveBeenCalledWith('brb_session', expect.objectContaining({ path: '/' }));
		expect(cookies.set).toHaveBeenCalledWith('brb_relogin', '1', expect.objectContaining({ path: '/auth' }));
	});

	it('tells the browser to empty its cache: people’s own pictures should not stay behind on a shared device', () => {
		const { result } = logout(createSession(fixture.db, fixture.a, new Date()));
		expect(result.headers.get('clear-site-data')).toBe('"cache"');
		// Even without a session (a second tab, for example): the cache is emptied.
		expect(logout(undefined).result.headers.get('clear-site-data')).toBe('"cache"');
	});
});

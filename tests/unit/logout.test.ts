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
	OIDC_CLIENT_SECRET: 'geheim',
	SESSION_SECRET: 'x'.repeat(32)
});

let fixture: ReturnType<typeof testDb>;
beforeEach(() => {
	fixture = testDb();
	vi.mocked(getRuntime).mockReturnValue({ db: fixture.db, config });
});

function logout(token: string | undefined) {
	const cookies = {
		get: vi.fn((name: string) => (name === 'bs_session' ? token : undefined)),
		set: vi.fn(),
		delete: vi.fn()
	};
	const result = POST({ cookies } as unknown as Parameters<typeof POST>[0]) as Response;
	return { cookies, result };
}

describe('Abmelden', () => {
	it('beendet die Sitzung, löscht das Cookie und leitet zur Startseite', () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const { cookies, result } = logout(token);
		expect(result.status).toBe(303);
		expect(result.headers.get('location')).toBe('/');
		expect(accountForSession(fixture.db, token, new Date())).toBeNull();
		expect(cookies.delete).toHaveBeenCalledWith('bs_session', expect.objectContaining({ path: '/' }));
		expect(cookies.set).toHaveBeenCalledWith('bs_relogin', '1', expect.objectContaining({ path: '/auth' }));
	});

	it('weist den Browser an, seinen Zwischenspeicher zu leeren: Eigene Bilder sollen auf einem geteilten Gerät nicht bleiben', () => {
		const { result } = logout(createSession(fixture.db, fixture.a, new Date()));
		expect(result.headers.get('clear-site-data')).toBe('"cache"');
		// Auch ohne Sitzung (etwa ein zweiter Tab): Der Zwischenspeicher wird geleert.
		expect(logout(undefined).result.headers.get('clear-site-data')).toBe('"cache"');
	});
});

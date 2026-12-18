import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { createSession } from '#lib/server/auth/session.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { handle } from '../../src/hooks.server';

function call(options: {
	routeId: string | null;
	url?: string;
	method?: string;
	cookie?: string;
}) {
	const url = new URL(options.url ?? 'http://127.0.0.1:4173/spiele');
	const locals: { accountId?: number | null } = {};
	const event = {
		url,
		locals,
		route: { id: options.routeId },
		request: new Request(url, { method: options.method ?? 'GET' }),
		cookies: { get: (name: string) => (name === 'bs_session' ? options.cookie : undefined) }
	} as unknown as RequestEvent;
	const resolve = vi.fn(async () => new Response('ok'));
	return { response: handle({ event, resolve }) as Promise<Response>, locals, resolve };
}

describe('handle', () => {
	let fixture: ReturnType<typeof testDb>;

	beforeEach(() => {
		fixture = testDb();
		vi.mocked(getRuntime).mockReturnValue({ db: fixture.db } as ReturnType<typeof getRuntime>);
	});

	it('leitet Seiten unter (app) ohne Sitzung zur Anmeldung und merkt sich das Ziel', async () => {
		const { response, resolve } = call({
			routeId: '/(app)/spiele',
			url: 'http://127.0.0.1:4173/spiele?ansicht=regal'
		});
		const result = await response;
		expect(result.status).toBe(303);
		expect(result.headers.get('location')).toBe(
			'/auth/login?next=' + encodeURIComponent('/spiele?ansicht=regal')
		);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('leitet bei unbekanntem oder abgelaufenem Token ebenfalls zur Anmeldung', async () => {
		const stale = createSession(fixture.db, fixture.a, new Date('2020-01-01T00:00:00Z'));
		for (const cookie of ['gibt-es-nicht', stale]) {
			const { response, resolve, locals } = call({ routeId: '/(app)/spiele', cookie });
			expect((await response).status).toBe(303);
			expect(locals.accountId).toBeNull();
			expect(resolve).not.toHaveBeenCalled();
		}
	});

	it('merkt sich bei Anfragen mit Schreibzugriff kein Ziel', async () => {
		const { response } = call({ routeId: '/(app)/spiele', method: 'POST' });
		expect((await response).headers.get('location')).toBe('/auth/login');
	});

	it('lässt Seiten unter (app) mit gültiger Sitzung durch und setzt locals.accountId', async () => {
		const token = createSession(fixture.db, fixture.b, new Date());
		const { response, resolve, locals } = call({ routeId: '/(app)/spiele', cookie: token });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBe(fixture.b);
		expect(resolve).toHaveBeenCalledOnce();
	});

	it.each([
		['/auth/login'],
		['/auth/callback'],
		['/auth/logout'],
		['/healthz'],
		['/api/v1/spiele'],
		['/mcp'],
		['/.well-known/oauth-protected-resource/[...path]'],
		['/'],
		[null]
	])('schützt %s nicht selbst, setzt aber locals.accountId = null ohne Sitzung', async (routeId) => {
		const { response, resolve, locals } = call({ routeId });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBeNull();
		expect(resolve).toHaveBeenCalledOnce();
	});

	it('setzt locals.accountId auch auf Seiten außerhalb von (app)', async () => {
		const token = createSession(fixture.db, fixture.a, new Date());
		const { response, locals } = call({ routeId: '/api/v1/spiele', cookie: token });
		await response;
		expect(locals.accountId).toBe(fixture.a);
	});

	it('fragt die Datenbank nicht, wenn kein Cookie da ist', async () => {
		vi.mocked(getRuntime).mockImplementation(() => {
			throw new Error('Konfiguration fehlerhaft');
		});
		const { response, locals } = call({ routeId: '/healthz' });
		expect((await response).status).toBe(200);
		expect(locals.accountId).toBeNull();
	});
});

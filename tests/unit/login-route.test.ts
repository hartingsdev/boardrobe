import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, type Config } from '#lib/server/config.js';
import { testDb } from '../support/db';
import { loginAtProvider, startOidc, testClient } from '../support/oidc';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { GET as callback } from '../../src/routes/auth/callback/+server';
import { GET as login } from '../../src/routes/auth/login/+server';

let oidc: Awaited<ReturnType<typeof startOidc>>;
let config: Config;
beforeAll(async () => {
	oidc = await startOidc(0, ['anna', 'ben']);
	config = loadConfig({
		ORIGIN: 'http://127.0.0.1:4173',
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: oidc.issuer,
		OIDC_CLIENT_ID: testClient.clientId,
		OIDC_CLIENT_SECRET: testClient.clientSecret,
		SESSION_SECRET: 'x'.repeat(32)
	});
});
afterAll(() => oidc.stop());

/** Die Cookies eines Browsers, den alle Tabs teilen. */
let jar: Map<string, string>;
beforeEach(() => {
	jar = new Map();
	vi.mocked(getRuntime).mockReturnValue({ db: testDb().db, config });
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

const lifetimes = new Map<string, number | undefined>();
const cookies = {
	get: (name: string) => jar.get(name),
	getAll: () => [...jar].map(([name, value]) => ({ name, value })),
	set: (name: string, value: string, options: { maxAge?: number }) => {
		jar.set(name, value);
		lifetimes.set(name, options.maxAge);
	},
	delete: (name: string) => void jar.delete(name)
};

const loginCookies = () => [...jar.keys()].filter((name) => name.startsWith('bs_login'));

/** Ruft eine der beiden Routen auf; Weiterleitungen und Fehler wirft SvelteKit. */
async function visit(route: typeof login | typeof callback, url: URL): Promise<{ status: number; location?: string }> {
	try {
		await (route as (event: unknown) => unknown)({ url, cookies });
	} catch (thrown) {
		return thrown as { status: number; location?: string };
	}
	throw new Error('Die Route leitet immer weiter oder meldet einen Fehler.');
}

/** Öffnet die Anmeldung in einem Tab und liefert die Adresse beim Anbieter. */
async function openTab(next: string): Promise<URL> {
	const result = await visit(login, new URL(`/auth/login?next=${encodeURIComponent(next)}`, config.origin));
	expect(result.status).toBe(303);
	return new URL(result.location!);
}

describe('Anmeldung in mehreren Tabs', () => {
	it.each([
		['der erste Tab zuerst', [0, 1]],
		['der zweite Tab zuerst', [1, 0]]
	])('beide gelingen, %s', async (_, order) => {
		const tabs = [await openTab('/spiele'), await openTab('/tagebuch')];
		const returns = [await loginAtProvider(tabs[0], 'anna'), await loginAtProvider(tabs[1], 'anna')];
		for (const tab of order) {
			expect(await visit(callback, returns[tab])).toMatchObject({
				status: 303,
				location: ['/spiele', '/tagebuch'][tab]
			});
			expect(jar.has('bs_session')).toBe(true);
		}
		expect(loginCookies()).toEqual([]);
	});

	it('eine Rückkehr gilt nur einmal und verbraucht nur ihren eigenen Versuch', async () => {
		const first = await loginAtProvider(await openTab('/spiele'), 'anna');
		const second = await loginAtProvider(await openTab('/tagebuch'), 'anna');
		expect(loginCookies()).toHaveLength(2);
		expect((await visit(callback, first)).status).toBe(303);
		expect(loginCookies()).toHaveLength(1);
		expect((await visit(callback, first)).status).toBe(400);
		expect(loginCookies()).toHaveLength(1);
		expect((await visit(callback, second)).status).toBe(303);
	});

	it('ein gescheiterter Versuch ist verbraucht, die anderen bleiben', async () => {
		const tab = await openTab('/spiele');
		await openTab('/tagebuch');
		const denied = new URL('/auth/callback?error=access_denied', config.origin);
		denied.searchParams.set('state', tab.searchParams.get('state')!);
		expect((await visit(callback, denied)).status).toBe(400);
		expect(loginCookies()).toHaveLength(1);
	});

	it('ohne passendes Cookie ergibt die Rückkehr 400 und keine Sitzung', async () => {
		const back = await loginAtProvider(await openTab('/spiele'), 'anna');
		const kept = [...jar];
		jar.clear();
		expect((await visit(callback, back)).status).toBe(400);
		// Nur ein Cookie eines anderen Versuchs, fremde und unbrauchbare Werte für `state`.
		await openTab('/spiele');
		expect((await visit(callback, back)).status).toBe(400);
		for (const state of [null, '', 'falsch', 'a b;c=d', 'ü', '__proto__']) {
			const odd = new URL('/auth/callback?code=x', config.origin);
			if (state !== null) odd.searchParams.set('state', state);
			expect((await visit(callback, odd)).status, String(state)).toBe(400);
		}
		expect(jar.has('bs_session')).toBe(false);
		expect(loginCookies()).toHaveLength(1);
		expect(kept).toHaveLength(1);
	});
});

describe('Cookies laufender Anmeldungen', () => {
	it('gelten 10 Minuten, jeder Versuch hat sein eigenes', async () => {
		await openTab('/spiele');
		await openTab('/spiele');
		expect(loginCookies()).toHaveLength(2);
		for (const name of loginCookies()) expect(lifetimes.get(name)).toBe(600);
	});

	it('höchstens zehn bleiben; die ältesten weichen, der jüngste Versuch gelingt', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const tabs: URL[] = [];
		for (let i = 0; i < 14; i++) {
			vi.setSystemTime(Date.now() + 1000);
			tabs.push(await openTab(`/spiele?n=${i}`));
		}
		const states = tabs.map((tab) => tab.searchParams.get('state'));
		expect(loginCookies().map((name) => states.findIndex((state) => name.endsWith(state!))).sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
		expect((await visit(callback, await loginAtProvider(tabs[13], 'anna'))).location).toBe('/spiele?n=13');
	});

	it('zusammen bleiben sie klein genug für die Kopfzeile, auch mit langen Zielen', async () => {
		for (let i = 0; i < 10; i++) await openTab(`/spiele?q=${'x'.repeat(1500)}`);
		const header = loginCookies().map((name) => `${name}=${jar.get(name)}`).join('; ');
		expect(header.length).toBeLessThan(7000);
		expect(loginCookies().length).toBeGreaterThanOrEqual(1);
	});

	it('abgelaufene, unlesbare und das frühere gemeinsame Cookie räumt die nächste Anmeldung weg, sonst nichts', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		await openTab('/spiele');
		vi.setSystemTime(Date.now() + 11 * 60_000);
		jar.set('bs_login', 'alt');
		jar.set('bs_login_kaputt', 'x');
		jar.set('anderes', 'bleibt');
		await openTab('/spiele');
		expect(loginCookies()).toHaveLength(1);
		expect(jar.get('anderes')).toBe('bleibt');
	});
});

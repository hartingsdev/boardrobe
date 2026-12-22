import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, type Config } from '#lib/server/config.js';
import { testDb } from '../support/db';
import { loginAtProvider, startOidc, testClient } from '../support/oidc';
import { app } from '../support/ports';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { GET as callback } from '../../src/routes/auth/callback/+server';
import { GET as login } from '../../src/routes/auth/login/+server';
import { inEnglish } from '../support/texts';

let oidc: Awaited<ReturnType<typeof startOidc>>;
let config: Config;
beforeAll(async () => {
	oidc = await startOidc(0, ['anna', 'ben']);
	config = loadConfig({
		ORIGIN: app,
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: oidc.issuer,
		OIDC_CLIENT_ID: testClient.clientId,
		OIDC_CLIENT_SECRET: testClient.clientSecret,
		SESSION_SECRET: 'x'.repeat(32)
	});
});
afterAll(() => oidc.stop());

/** The cookies of a browser that all tabs share. */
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

const loginCookies = () => [...jar.keys()].filter((name) => name.startsWith('brb_login'));

/** Calls one of the two routes; SvelteKit throws redirects and errors. */
async function visit(route: typeof login | typeof callback, url: URL, language = 'en'): Promise<{ status: number; location?: string }> {
	try {
		await (route as (event: unknown) => unknown)({ url, cookies, locals: inEnglish, request: new Request(url, { headers: { 'accept-language': language } }) });
	} catch (thrown) {
		return thrown as { status: number; location?: string };
	}
	throw new Error('The route always redirects or reports an error.');
}

/** Opens the sign-in in a tab and returns the address at the provider. */
async function openTab(next: string): Promise<URL> {
	const result = await visit(login, new URL(`/auth/login?next=${encodeURIComponent(next)}`, config.origin));
	expect(result.status).toBe(303);
	return new URL(result.location!);
}

describe('Signing in in several tabs', () => {
	it.each([
		['the first tab first', [0, 1]],
		['the second tab first', [1, 0]]
	])('both succeed, %s', async (_, order) => {
		const tabs = [await openTab('/games'), await openTab('/diary')];
		const returns = [await loginAtProvider(tabs[0], 'anna'), await loginAtProvider(tabs[1], 'anna')];
		for (const tab of order) {
			expect(await visit(callback, returns[tab])).toMatchObject({
				status: 303,
				location: ['/games', '/diary'][tab]
			});
			expect(jar.has('brb_session')).toBe(true);
		}
		expect(loginCookies()).toEqual([]);
	});

	it('a return is valid only once and uses up only its own attempt', async () => {
		const first = await loginAtProvider(await openTab('/games'), 'anna');
		const second = await loginAtProvider(await openTab('/diary'), 'anna');
		expect(loginCookies()).toHaveLength(2);
		expect((await visit(callback, first)).status).toBe(303);
		expect(loginCookies()).toHaveLength(1);
		expect((await visit(callback, first)).status).toBe(400);
		expect(loginCookies()).toHaveLength(1);
		expect((await visit(callback, second)).status).toBe(303);
	});

	it('a new account starts with categories in the language of the browser, not of whoever is still signed in', async () => {
		const back = await loginAtProvider(await openTab('/games'), 'ben');
		// `locals` is English here, as with another account that has chosen it.
		expect((await visit(callback, back, 'de-DE,de;q=0.9')).status).toBe(303);
		const names = vi.mocked(getRuntime)().db.prepare('SELECT name FROM categories').pluck().all();
		expect(names).toContain('Familie');
		expect(names).not.toContain('Family');
	});

	it('a failed attempt is used up, the others remain', async () => {
		const tab = await openTab('/games');
		await openTab('/diary');
		const denied = new URL('/auth/callback?error=access_denied', config.origin);
		denied.searchParams.set('state', tab.searchParams.get('state')!);
		expect((await visit(callback, denied)).status).toBe(400);
		expect(loginCookies()).toHaveLength(1);
	});

	it('without a matching cookie the return gives 400 and no session', async () => {
		const back = await loginAtProvider(await openTab('/games'), 'anna');
		const kept = [...jar];
		jar.clear();
		expect((await visit(callback, back)).status).toBe(400);
		// Only a cookie of another attempt, foreign and unusable values for `state`.
		await openTab('/games');
		expect((await visit(callback, back)).status).toBe(400);
		for (const state of [null, '', 'wrong', 'a b;c=d', 'ü', '__proto__']) {
			const odd = new URL('/auth/callback?code=x', config.origin);
			if (state !== null) odd.searchParams.set('state', state);
			expect((await visit(callback, odd)).status, String(state)).toBe(400);
		}
		expect(jar.has('brb_session')).toBe(false);
		expect(loginCookies()).toHaveLength(1);
		expect(kept).toHaveLength(1);
	});
});

describe('Cookies of sign-ins in progress', () => {
	it('are valid for 10 minutes, every attempt has its own', async () => {
		await openTab('/games');
		await openTab('/games');
		expect(loginCookies()).toHaveLength(2);
		for (const name of loginCookies()) expect(lifetimes.get(name)).toBe(600);
	});

	it('at most ten remain; the oldest give way, the latest attempt succeeds', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const tabs: URL[] = [];
		for (let i = 0; i < 14; i++) {
			vi.setSystemTime(Date.now() + 1000);
			tabs.push(await openTab(`/games?n=${i}`));
		}
		const states = tabs.map((tab) => tab.searchParams.get('state'));
		expect(loginCookies().map((name) => states.findIndex((state) => name.endsWith(state!))).sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
		expect((await visit(callback, await loginAtProvider(tabs[13], 'anna'))).location).toBe('/games?n=13');
	});

	it('together they stay small enough for the header, even with long destinations', async () => {
		for (let i = 0; i < 10; i++) await openTab(`/games?q=${'x'.repeat(1500)}`);
		const header = loginCookies().map((name) => `${name}=${jar.get(name)}`).join('; ');
		expect(header.length).toBeLessThan(7000);
		expect(loginCookies().length).toBeGreaterThanOrEqual(1);
	});

	it('the next sign-in clears away expired and unreadable cookies and one without a state, and nothing else', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		await openTab('/games');
		vi.setSystemTime(Date.now() + 11 * 60_000);
		jar.set('brb_login', 'old');
		jar.set('brb_login_broken', 'x');
		jar.set('other', 'stays');
		await openTab('/games');
		expect(loginCookies()).toHaveLength(1);
		expect(jar.get('other')).toBe('stays');
	});
});

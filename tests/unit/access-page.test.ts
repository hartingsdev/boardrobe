import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { callerForKey, createKey, listKeys } from '#lib/server/auth/keys.js';
import { actions, load } from '../../src/routes/(app)/more/access/+page.server';
import { inEnglish } from '../support/texts';

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

/** What the page “Connect agent” gets with these additional variables. */
function page(env: Record<string, string> = {}) {
	const { db, a } = testDb();
	const config = loadConfig({
		ORIGIN: 'https://games.example.org',
		DATA_DIR: '/tmp/unused',
		BACKUP_DIR: '/tmp/unused',
		OIDC_ISSUER: 'https://id.example.org/app/',
		OIDC_CLIENT_ID: 'app-client',
		OIDC_CLIENT_SECRET: 'very-secret',
		SESSION_SECRET: 'x'.repeat(32),
		...env
	});
	vi.mocked(getRuntime).mockReturnValue({ db, config });
	return load({ locals: { ...inEnglish, owner: a } } as unknown as Parameters<typeof load>[0]);
}

describe('the page “Connect agent”', () => {
	it('names the client id of the separate client for AI programs', async () => {
		const data = await page({ MCP_OIDC_ISSUER: 'https://id.example.org/ai/', MCP_OIDC_CLIENT_ID: 'ai-client' });
		expect(data).toMatchObject({ mcpUrl: 'https://games.example.org/mcp', clientId: 'ai-client' });
	});

	it('never gives away anything about the client of the app itself', async () => {
		const data = await page();
		expect(data).toMatchObject({ clientId: null });
		expect(JSON.stringify(data)).not.toMatch(/app-client|very-secret/);
	});
});

describe('creating and rotating keys', () => {
	const NOW = '2026-12-20T12:00:00.000Z';

	function setUp() {
		vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] });
		const { db, a, b } = testDb();
		vi.mocked(getRuntime).mockReturnValue({
			db,
			config: { origin: new URL('https://games.example.org'), mcpClient: null }
		} as unknown as ReturnType<typeof getRuntime>);
		const send = (action: 'create' | 'rotate', fields: Record<string, string>, owner = a, background = true) =>
			actions[action]({
				locals: { ...inEnglish, owner },
				request: new Request('https://games.example.org/more/access', {
					method: 'POST',
					headers: background ? { 'x-sveltekit-action': 'true' } : {},
					body: new URLSearchParams(fields)
				})
			} as unknown as Parameters<(typeof actions)['create']>[0]);
		return { db, a, b, send };
	}

	it.each([
		[{ lifetime: '30' }, '2027-01-18'],
		[{ lifetime: '90' }, '2027-03-19'],
		[{ lifetime: '365' }, '2027-12-19'],
		[{ lifetime: 'none' }, null],
		[{ lifetime: 'custom', until: '2026-12-20' }, '2026-12-20'],
		[{ lifetime: 'custom', until: '2028-02-29' }, '2028-02-29']
	])('%j ends on %s', async (choice, expiresOn) => {
		const { db, a, send } = setUp();
		await send('create', { name: 'Script', ...choice });
		const { id } = createKey(db, a, 'Other', false);
		await send('rotate', { id: String(id), ...choice });
		expect(listKeys(db, a).map((key) => key.expiresOn)).toEqual([expiresOn, expiresOn]);
	});

	it('30 days are 30 days, today included, and rotating suggests the same again', async () => {
		const { db, a, send } = setUp();
		const { secret } = (await send('create', { name: 'Script', lifetime: '30' })) as { secret: string };
		const works = (days: number) => {
			try {
				return callerForKey(db, secret, new Date(Date.parse(NOW) + days * 86_400_000)) !== null;
			} catch {
				return false;
			}
		};
		expect(Array.from({ length: 40 }, (_, day) => day).filter(works)).toHaveLength(30);
		// As earlier versions stored “30 days”: one day more.
		createKey(db, a, 'Earlier', false, '2027-01-19');
		createKey(db, a, 'Picked', false, '2027-01-20');
		// The database takes the time of creation from its own clock.
		db.prepare('UPDATE api_keys SET created_at = ?').run(NOW);
		const data = (await load({ locals: { ...inEnglish, owner: a } } as unknown as Parameters<typeof load>[0])) as { keys: { lifetime: string }[] };
		expect(data.keys.map(({ lifetime }) => lifetime)).toEqual(['30', '30', 'custom']);
	});

	it.each([
		[{}, 'lifetime'],
		[{ lifetime: '7' }, 'lifetime'],
		[{ lifetime: 'custom' }, 'until'],
		[{ lifetime: 'custom', until: '2027-02-30' }, 'until'],
		[{ lifetime: 'custom', until: '2026-12-19' }, 'until']
	])('rejects %j at the field %s', async (choice, field) => {
		const { db, a, send } = setUp();
		const { id } = createKey(db, a, 'Script', false);
		expect(await send('create', { name: 'New', ...choice })).toMatchObject({ status: 400, data: { field } });
		expect(await send('rotate', { id: String(id), ...choice })).toMatchObject({ status: 400, data: { field } });
		expect(listKeys(db, a)).toMatchObject([{ name: 'Script', rotatedAt: null }]);
	});

	it('rotates neither without the request in the background nor for another account', async () => {
		const { db, a, b, send } = setUp();
		const { id } = createKey(db, a, 'Script', false);
		const fields = { id: String(id), lifetime: '90' };
		expect(() => send('rotate', fields, a, false)).toThrow(expect.objectContaining({ status: 400 }));
		await expect(send('rotate', fields, b)).rejects.toMatchObject({ status: 404 });
		expect(listKeys(db, a)).toMatchObject([{ rotatedAt: null }]);
	});
});

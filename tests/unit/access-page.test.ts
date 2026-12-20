import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '#lib/server/config.js';
import { testDb } from '../support/db';

vi.mock('#lib/server/runtime.js', () => ({ getRuntime: vi.fn() }));

import { getRuntime } from '#lib/server/runtime.js';
import { load } from '../../src/routes/(app)/more/access/+page.server';

afterEach(() => void vi.restoreAllMocks());

/** What the page “Connect Claude” gets with these additional variables. */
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
	return load({ locals: { accountId: a } } as unknown as Parameters<typeof load>[0]);
}

describe('the page “Connect Claude”', () => {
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

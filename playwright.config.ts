import { defineConfig, devices } from '@playwright/test';
import { agentProvider, app as origin, ports, provider as oidcIssuer, ui } from './tests/support/ports';

// Download the browser once with `npm run test:e2e:setup`; `npm run test:e2e` downloads nothing.
// E2E_PORT_BASE moves the ports, see tests/support/ports.ts.

export default defineConfig({
	testDir: 'tests/e2e',
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	use: { baseURL: origin },
	webServer: [
		{
			// Test sign-in service with the users “anna” and “ben”, as with `npm run dev:oidc`, and with “marta” and
			// “jonas” for the acceptance test (tests/e2e/acceptance.spec.ts): their accounts belong to that test only. “lena” signs in
			// for the first time in tests/e2e/german.spec.ts.
			command: 'node scripts/dev-oidc.ts',
			url: `${oidcIssuer}/.well-known/openid-configuration`,
			timeout: 30_000,
			stdout: 'ignore',
			env: { OIDC_PORT: String(ports.oidc), OIDC_AGENT_PORT: String(ports.agentOidc), ORIGIN: origin, OIDC_USERS: 'anna,ben,marta,jonas,lena' }
		},
		{
			command: `npx --silent vite --config tests/support/ui/vite.config.ts --port ${ports.ui} --strictPort`,
			url: ui,
			timeout: 30_000,
			stdout: 'ignore'
		},
		{
			// Builds the app and starts the production server with a fresh database. Its log (standard output
			// and standard error, including the expected error messages of the negative tests) ends up in .e2e-data/server.log;
			// the acceptance test checks that nothing confidential is in it.
			command:
				'npm run --silent build && rm -rf .e2e-data && mkdir -p .e2e-data && node build > .e2e-data/server.log 2>&1',
			url: `${origin}/healthz`,
			timeout: 180_000,
			env: {
				HOST: '127.0.0.1',
				PORT: String(ports.app),
				// As in the Dockerfile: pictures up to 10 MB; the app limits everything else to 512 KB itself.
				BODY_SIZE_LIMIT: '11M',
				ORIGIN: origin,
				DATA_DIR: '.e2e-data/data',
				BACKUP_DIR: '.e2e-data/backup',
				OIDC_ISSUER: oidcIssuer,
				OIDC_CLIENT_ID: 'boardrobe-test',
				OIDC_CLIENT_SECRET: 'test-secret',
				MCP_OIDC_ISSUER: agentProvider,
				MCP_OIDC_CLIENT_ID: 'boardrobe-agent',
				// The tests with access tokens use the client of the web sign-in.
				MCP_ACCEPT_WEB_CLIENT: 'true',
				SESSION_SECRET: 'only-for-browser-tests-not-secret-0123456789'
			}
		}
	]
});

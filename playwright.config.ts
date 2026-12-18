import { defineConfig, devices } from '@playwright/test';

const port = 4173;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: 'tests/e2e',
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	use: { baseURL: origin },
	webServer: {
		// Baut die App und startet den Produktionsserver mit einer frischen Datenbank.
		command: 'npm run build && rm -rf .e2e-data && node build',
		url: `${origin}/healthz`,
		timeout: 180_000,
		env: {
			HOST: '127.0.0.1',
			PORT: String(port),
			ORIGIN: origin,
			DATA_DIR: '.e2e-data/data',
			BACKUP_DIR: '.e2e-data/backup',
			OIDC_ISSUER: 'http://127.0.0.1:4174',
			OIDC_CLIENT_ID: 'brettspiele-test',
			OIDC_CLIENT_SECRET: 'test-geheimnis',
			SESSION_SECRET: 'nur-fuer-browsertests-nicht-geheim-0123456789'
		}
	}
});

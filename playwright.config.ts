import { defineConfig, devices } from '@playwright/test';

// Den Browser einmalig mit `npm run test:e2e:setup` herunterladen; `npm run test:e2e` lädt nichts.
const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const oidcPort = 4174;
const oidcIssuer = `http://127.0.0.1:${oidcPort}`;
// Testseite für die allgemeinen Bausteine, siehe tests/support/ui/. Kein Teil der App.
const uiPort = 4176;

export default defineConfig({
	testDir: 'tests/e2e',
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	use: { baseURL: origin },
	webServer: [
		{
			// Test-Anmeldedienst mit den Nutzern „anna“ und „ben“, wie bei `npm run dev:oidc`.
			command: 'node scripts/dev-oidc.ts',
			url: `${oidcIssuer}/.well-known/openid-configuration`,
			timeout: 30_000,
			stdout: 'ignore',
			env: { OIDC_PORT: String(oidcPort), ORIGIN: origin }
		},
		{
			command: `npx --silent vite --config tests/support/ui/vite.config.ts --port ${uiPort} --strictPort`,
			url: `http://127.0.0.1:${uiPort}`,
			timeout: 30_000,
			stdout: 'ignore'
		},
		{
			// Baut die App und startet den Produktionsserver mit einer frischen Datenbank. Dessen Log
			// (auch die erwarteten Fehlermeldungen der Negativtests) landet in .e2e-data/server.log.
			command:
				'npm run --silent build && rm -rf .e2e-data && mkdir -p .e2e-data && node build 2> .e2e-data/server.log',
			url: `${origin}/healthz`,
			timeout: 180_000,
			env: {
				HOST: '127.0.0.1',
				PORT: String(port),
				// Wie im Dockerfile: Bilder bis 10 MB; alles andere begrenzt die App selbst auf 512 KB.
				BODY_SIZE_LIMIT: '11M',
				ORIGIN: origin,
				DATA_DIR: '.e2e-data/data',
				BACKUP_DIR: '.e2e-data/backup',
				OIDC_ISSUER: oidcIssuer,
				OIDC_CLIENT_ID: 'brettspiele-test',
				OIDC_CLIENT_SECRET: 'test-geheimnis',
				SESSION_SECRET: 'nur-fuer-browsertests-nicht-geheim-0123456789'
			}
		}
	]
});

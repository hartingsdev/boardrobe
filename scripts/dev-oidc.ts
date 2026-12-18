// Startet den Test-Anmeldedienst für die Entwicklung: `npm run dev:oidc`.
// Läuft mit Node ohne Build und lauscht nur auf 127.0.0.1.
import { startOidc, testClient } from '../tests/support/oidc.ts';

const port = Number(process.env.OIDC_PORT ?? 4175);
const origin = process.env.ORIGIN ?? 'http://localhost:5173';
const redirectUri = new URL('/auth/callback', origin).href;

const oidc = await startOidc(port, ['anna', 'ben'], { redirectUris: [redirectUri] });

console.log(`Test-Anmeldedienst läuft mit den Nutzern „anna“ und „ben“.

In .env eintragen:
  OIDC_ISSUER=${oidc.issuer}
  OIDC_CLIENT_ID=${testClient.clientId}
  OIDC_CLIENT_SECRET=${testClient.clientSecret}

Redirect-Adresse der App: ${redirectUri}
(andere App-Adresse: ORIGIN=… setzen; anderen Port: OIDC_PORT=…)`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		void oidc.stop().then(() => process.exit(0));
	});
}

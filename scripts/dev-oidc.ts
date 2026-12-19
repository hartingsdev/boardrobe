// Startet den Test-Anmeldedienst für die Entwicklung: `npm run dev:oidc`.
// Läuft mit Node ohne Build und lauscht nur auf 127.0.0.1.
import { startOidc, testClient } from '../tests/support/oidc.ts';

const port = Number(process.env.OIDC_PORT ?? 4175);
const origin = process.env.ORIGIN ?? 'http://localhost:5173';
const redirectUri = new URL('/auth/callback', origin).href;

// Standard: „anna“ und „ben“. Die Browsertests nennen in OIDC_USERS (kommagetrennt) weitere Nutzer, damit
// einzelne Tests ein eigenes Konto haben, das kein anderer Test berührt.
const users = (process.env.OIDC_USERS ?? 'anna,ben')
	.split(',')
	.map((user) => user.trim())
	.filter(Boolean);

const oidc = await startOidc(port, users, { redirectUris: [redirectUri] });

console.log(`Test-Anmeldedienst läuft mit den Nutzern ${new Intl.ListFormat('de').format(users.map((user) => `„${user}“`))}.

In .env eintragen:
  OIDC_ISSUER=${oidc.issuer}
  OIDC_CLIENT_ID=${testClient.clientId}
  OIDC_CLIENT_SECRET=${testClient.clientSecret}

Redirect-Adresse der App: ${redirectUri}
(andere App-Adresse: ORIGIN=… setzen; anderen Port: OIDC_PORT=…; andere Nutzer: OIDC_USERS=…)`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		void oidc.stop().then(() => process.exit(0));
	});
}

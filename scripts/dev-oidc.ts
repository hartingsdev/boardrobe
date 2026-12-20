// Starts the test sign-in service for development: `npm run dev:oidc`.
// Runs with Node without a build and listens on 127.0.0.1 only.
import { startAgentOidc, startOidc, testAgentClient, testClient } from '../tests/support/oidc.ts';

const port = Number(process.env.OIDC_PORT ?? 4175);
const origin = process.env.ORIGIN ?? 'http://localhost:5173';
const redirectUri = new URL('/auth/callback', origin).href;

// Default: “anna” and “ben”. The browser tests name further users in OIDC_USERS (comma-separated), so that
// individual tests have an account of their own that no other test touches.
const users = (process.env.OIDC_USERS ?? 'anna,ben')
	.split(',')
	.map((user) => user.trim())
	.filter(Boolean);

const oidc = await startOidc(port, users, { redirectUris: [redirectUri] });
// The separate client for agents; any free port unless OIDC_AGENT_PORT says otherwise.
const agents = await startAgentOidc(Number(process.env.OIDC_AGENT_PORT ?? 0), users);

console.log(`Test sign-in service is running with the users ${new Intl.ListFormat('en-GB').format(users.map((user) => `“${user}”`))}.

Put this into .env:
  OIDC_ISSUER=${oidc.issuer}
  OIDC_CLIENT_ID=${testClient.clientId}
  OIDC_CLIENT_SECRET=${testClient.clientSecret}

Optional, the separate client for agents (its port changes unless you set OIDC_AGENT_PORT):
  MCP_OIDC_ISSUER=${agents.issuer}
  MCP_OIDC_CLIENT_ID=${testAgentClient.clientId}

Redirect address of the app: ${redirectUri}
(different app address: set ORIGIN=…; different port: OIDC_PORT=…; different users: OIDC_USERS=…)`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		void Promise.all([oidc.stop(), agents.stop()]).then(() => process.exit(0));
	});
}

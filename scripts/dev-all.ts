// Starts everything for development with one command: `npm run dev:all`.
// The test sign-in service runs in this process, the app next to it. Works without an `.env`; if there is
// one, its values apply except for the sign-in, which always goes to the test service.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { startAgentOidc, startOidc, testAgentClient, testClient } from '../tests/support/oidc.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

const origin = process.env.ORIGIN || 'http://localhost:5173';
const oidcPort = Number(process.env.OIDC_PORT || 4175);

let oidc: Awaited<ReturnType<typeof startOidc>>;
try {
	oidc = await startOidc(oidcPort, ['anna', 'ben'], {
		redirectUris: [new URL('/auth/callback', origin).href]
	});
} catch (error) {
	if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
	console.error(
		`Port ${oidcPort} is in use. Is the test sign-in service already running? Stop it or set OIDC_PORT.`
	);
	process.exit(1);
}

// Any free port: the app learns the address below.
const agents = await startAgentOidc(0, ['anna', 'ben']);

console.log(`Test sign-in service: ${oidc.issuer} (users “anna” and “ben”)\nApp: ${origin}\n`);

// The port has to match ORIGIN, otherwise the sign-in fails; hence --strictPort.
const app = spawn(
	process.execPath,
	['node_modules/vite/bin/vite.js', 'dev', '--port', new URL(origin).port || '80', '--strictPort'],
	{
		stdio: 'inherit',
		env: {
			...process.env,
			ORIGIN: origin,
			DATA_DIR: process.env.DATA_DIR || './data',
			BACKUP_DIR: process.env.BACKUP_DIR || './data/backup',
			// Only signs sign-ins in progress, so a new one at every start does no harm.
			SESSION_SECRET: process.env.SESSION_SECRET || randomBytes(48).toString('base64'),
			OIDC_ISSUER: oidc.issuer,
			OIDC_CLIENT_ID: testClient.clientId,
			OIDC_CLIENT_SECRET: testClient.clientSecret,
			MCP_OIDC_ISSUER: agents.issuer,
			MCP_OIDC_CLIENT_ID: testAgentClient.clientId
		}
	}
);

// Ctrl+C reaches both processes; this one waits until the app has ended.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.kill(signal));
app.on('exit', (code) => {
	void Promise.all([oidc.stop(), agents.stop()]).then(() => process.exit(code ?? 0));
});

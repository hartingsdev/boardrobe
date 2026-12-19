import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// Der Server aus `npm run build` (vom Test-Webserver gebaut) muss bei einem Fehler gar nicht erst
// starten. Sonst liefe ein Container weiter und meldete nur über /healthz, dass etwas nicht stimmt.
const project = fileURLToPath(new URL('../..', import.meta.url));

/** Wie lange ein Start höchstens dauern darf. Großzügig: Auf einem ausgelasteten Rechner dauert er länger. */
const LIMIT_MS = 30_000;
test.describe.configure({ timeout: 2 * LIMIT_MS });

const valid = {
	HOST: '127.0.0.1',
	// Wie im Image: Bilder bis 10 MB brauchen mehr als die 512 KB, die der Server sonst annimmt.
	BODY_SIZE_LIMIT: '11M',
	ORIGIN: 'https://spiele.example.org',
	DATA_DIR: '.e2e-data/start/data',
	BACKUP_DIR: '.e2e-data/start/backup',
	OIDC_ISSUER: 'http://127.0.0.1:1',
	OIDC_CLIENT_ID: 'brettspiele-test',
	OIDC_CLIENT_SECRET: 'test-geheimnis',
	SESSION_SECRET: 'nur-fuer-browsertests-nicht-geheim-0123456789'
};

/** Ein Port, den gerade niemand belegt; so stören sich parallele Läufe und fremde Server nicht. */
function freePort(): Promise<string> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as AddressInfo;
			server.close(() => resolve(String(port)));
		});
	});
}

/** Startet den Server, der sich wegen eines Fehlers selbst beenden soll. */
async function start(env: Record<string, string>) {
	return spawnSync(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...env, PORT: await freePort() },
		encoding: 'utf8',
		timeout: LIMIT_MS
	});
}

/**
 * Startet den Server, wartet, bis er meldet, dass er lauscht, und beendet ihn dann mit SIGTERM, was er
 * ordentlich behandelt. Es wartet auf die Meldung statt auf eine feste Zeit.
 */
async function runUntilListening(env: Record<string, string>) {
	const child = spawn(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...env },
		stdio: ['ignore', 'pipe', 'pipe']
	});
	let stdout = '';
	let stderr = '';
	child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text));
	child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text));
	const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
	const listening = new Promise<void>((resolve) => {
		const poll = setInterval(() => {
			if (stdout.includes('Listening on')) {
				clearInterval(poll);
				resolve();
			}
		}, 50);
		void exited.then(() => {
			clearInterval(poll);
			resolve();
		});
	});
	const killer = setTimeout(() => child.kill('SIGKILL'), LIMIT_MS);
	try {
		await listening;
		child.kill('SIGTERM');
		await exited;
	} finally {
		clearTimeout(killer);
		if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
	}
	return { stdout, stderr };
}

test('mit fehlerhafter Konfiguration endet der Server sofort mit Fehlercode und nennt den Grund', async () => {
	const secret = 'zu-kurz-und-geheim';
	const result = await start({ ...valid, SESSION_SECRET: secret, OIDC_CLIENT_ID: '' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
	expect(result.stderr).toContain('Konfiguration fehlerhaft');
	expect(result.stderr).toContain('SESSION_SECRET');
	expect(result.stderr).toContain('OIDC_CLIENT_ID');
	expect(result.stderr).not.toContain(secret);
});

test('mit einer unbrauchbaren Datenbank endet der Server sofort mit Fehlercode', async () => {
	mkdirSync(`${project}/.e2e-data/start/kaputt`, { recursive: true });
	writeFileSync(`${project}/.e2e-data/start/kaputt/app.db`, 'das ist keine SQLite-Datenbank'.repeat(50));
	const result = await start({ ...valid, DATA_DIR: '.e2e-data/start/kaputt' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
});

test('mit gültiger Konfiguration öffnet der Server die Datenbank schon beim Start', async () => {
	const port = await freePort();
	const result = await runUntilListening({ ...valid, PORT: port });
	expect(result.stdout).toContain(`Listening on http://127.0.0.1:${port}`);
	expect(result.stderr).toBe('');
	expect(existsSync(`${project}/.e2e-data/start/data/app.db`)).toBe(true);
});

test('fehlt BODY_SIZE_LIMIT, startet der Server trotzdem und sagt beim Start, dass Bilder dann nicht gehen', async () => {
	const { BODY_SIZE_LIMIT: _unused, ...without } = valid;
	const port = await freePort();
	const result = await runUntilListening({ ...without, PORT: port });
	expect(result.stdout).toContain(`Listening on http://127.0.0.1:${port}`);
	expect(result.stderr).toContain('Bilder: BODY_SIZE_LIMIT fehlt');
	expect(result.stderr).toContain('BODY_SIZE_LIMIT=11M');
});

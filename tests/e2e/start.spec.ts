import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test } from '../support/test';

// The server from `npm run build` (built by the test web server) must not start at all if something is wrong.
// Otherwise a container would keep running and only report through /healthz that something is not right.
const project = fileURLToPath(new URL('../..', import.meta.url));

/** How long a start may take at most. Generous: on a busy machine it takes longer. */
const LIMIT_MS = 30_000;
test.describe.configure({ timeout: 2 * LIMIT_MS });

const valid = {
	HOST: '127.0.0.1',
	// As in the image: pictures up to 10 MB need more than the 512 KB the server accepts otherwise.
	BODY_SIZE_LIMIT: '11M',
	ORIGIN: 'https://games.example.org',
	DATA_DIR: '.e2e-data/start/data',
	BACKUP_DIR: '.e2e-data/start/backup',
	OIDC_ISSUER: 'http://127.0.0.1:1',
	OIDC_CLIENT_ID: 'boardrobe-test',
	OIDC_CLIENT_SECRET: 'test-secret',
	SESSION_SECRET: 'only-for-browser-tests-not-secret-0123456789'
};

/** A port nobody is using right now; that way parallel runs and other servers do not get in each other's way. */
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

/** Starts the server, which should exit by itself because of an error. */
async function start(env: Record<string, string>) {
	return spawnSync(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...env, PORT: await freePort() },
		encoding: 'utf8',
		timeout: LIMIT_MS
	});
}

/**
 * Starts the server, waits until it reports that it is listening, and then ends it with SIGTERM, which it
 * handles properly. It waits for the report instead of for a fixed time.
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

test('with a faulty configuration the server exits immediately with an error code and names the reason', async () => {
	const secret = 'too-short-and-secret';
	const result = await start({ ...valid, SESSION_SECRET: secret, OIDC_CLIENT_ID: '' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
	expect(result.stderr).toContain('Invalid configuration');
	expect(result.stderr).toContain('SESSION_SECRET');
	expect(result.stderr).toContain('OIDC_CLIENT_ID');
	expect(result.stderr).not.toContain(secret);
});

test('with an unusable database the server exits immediately with an error code', async () => {
	mkdirSync(`${project}/.e2e-data/start/broken`, { recursive: true });
	writeFileSync(`${project}/.e2e-data/start/broken/app.db`, 'this is not an SQLite database'.repeat(50));
	const result = await start({ ...valid, DATA_DIR: '.e2e-data/start/broken' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
});

test('with a valid configuration the server opens the database right at the start', async () => {
	const port = await freePort();
	const result = await runUntilListening({ ...valid, PORT: port });
	expect(result.stdout).toContain(`Listening on http://127.0.0.1:${port}`);
	expect(result.stderr).toBe('');
	expect(existsSync(`${project}/.e2e-data/start/data/app.db`)).toBe(true);
});

test('if BODY_SIZE_LIMIT is missing, the server starts anyway and says at the start that pictures will not work', async () => {
	const { BODY_SIZE_LIMIT: _unused, ...without } = valid;
	const port = await freePort();
	const result = await runUntilListening({ ...without, PORT: port });
	expect(result.stdout).toContain(`Listening on http://127.0.0.1:${port}`);
	expect(result.stderr).toContain('Pictures: BODY_SIZE_LIMIT is missing');
	expect(result.stderr).toContain('BODY_SIZE_LIMIT=11M');
});

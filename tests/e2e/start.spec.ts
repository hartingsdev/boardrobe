import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// Der Server aus `npm run build` (vom Test-Webserver gebaut) muss bei einem Fehler gar nicht erst
// starten. Sonst liefe ein Container weiter und meldete nur über /healthz, dass etwas nicht stimmt.
const project = fileURLToPath(new URL('../..', import.meta.url));

const valid = {
	HOST: '127.0.0.1',
	PORT: '4190',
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

function start(env: Record<string, string>) {
	return spawnSync(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...env },
		encoding: 'utf8',
		timeout: 15_000
	});
}

test('mit fehlerhafter Konfiguration endet der Server sofort mit Fehlercode und nennt den Grund', () => {
	const secret = 'zu-kurz-und-geheim';
	const result = start({ ...valid, SESSION_SECRET: secret, OIDC_CLIENT_ID: '' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
	expect(result.stderr).toContain('Konfiguration fehlerhaft');
	expect(result.stderr).toContain('SESSION_SECRET');
	expect(result.stderr).toContain('OIDC_CLIENT_ID');
	expect(result.stderr).not.toContain(secret);
});

test('mit einer unbrauchbaren Datenbank endet der Server sofort mit Fehlercode', () => {
	mkdirSync(`${project}/.e2e-data/start/kaputt`, { recursive: true });
	writeFileSync(`${project}/.e2e-data/start/kaputt/app.db`, 'das ist keine SQLite-Datenbank'.repeat(50));
	const result = start({ ...valid, DATA_DIR: '.e2e-data/start/kaputt' });
	expect(result.signal).toBeNull();
	expect(result.status).not.toBe(0);
	expect(result.stdout).not.toContain('Listening');
});

test('mit gültiger Konfiguration öffnet der Server die Datenbank schon beim Start', () => {
	// Der Server läuft weiter; `timeout` beendet ihn nach kurzer Zeit mit SIGTERM, was er ordentlich
	// behandelt.
	const result = spawnSync(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...valid },
		encoding: 'utf8',
		timeout: 2_000,
		killSignal: 'SIGTERM'
	});
	expect(result.stdout).toContain('Listening on http://127.0.0.1:4190');
	expect(result.stderr).toBe('');
	expect(existsSync(`${project}/.e2e-data/start/data/app.db`)).toBe(true);
});

test('fehlt BODY_SIZE_LIMIT, startet der Server trotzdem und sagt beim Start, dass Bilder dann nicht gehen', () => {
	const { BODY_SIZE_LIMIT: _unused, ...without } = valid;
	const result = spawnSync(process.execPath, ['build'], {
		cwd: project,
		env: { PATH: process.env.PATH ?? '', ...without, PORT: '4191' },
		encoding: 'utf8',
		timeout: 2_000,
		killSignal: 'SIGTERM'
	});
	expect(result.stdout).toContain('Listening on http://127.0.0.1:4191');
	expect(result.stderr).toContain('Bilder: BODY_SIZE_LIMIT fehlt');
	expect(result.stderr).toContain('BODY_SIZE_LIMIT=11M');
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Das Image lässt sich auf dem Entwicklungsrechner nicht bauen (kein Docker). Diese Tests prüfen, was sich
// ohne Bau prüfen lässt: Die Zeilen, die den Bau bei fehlenden nativen Dateien abbrechen, laufen hier mit.

const root = fileURLToPath(new URL('../../', import.meta.url));
const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));

/** Die Programme der Zeilen `RUN node -e "…"`, die das Image bei einem Fehler nicht entstehen lassen. */
const checks = [...dockerfile.matchAll(/^RUN node -e "(.*)"$/gm)].map((match) => match[1]);
const checkFor = (library: string) => checks.find((code) => code.includes(`require('${library}')`))!;

describe('Dockerfile', () => {
	it('prüft beim Bau die nativen Dateien von better-sqlite3 und von sharp', () => {
		expect(checkFor('better-sqlite3')).toBeTruthy();
		expect(checkFor('sharp')).toBeTruthy();
	});

	it('hat in der Prüfung nichts, was die Shell verändern würde', () => {
		for (const code of checks) expect(code).not.toMatch(/[$`\\"]/);
	});

	it('führt die Prüfung von sharp aus, und sie gelingt hier', () => {
		const result = spawnSync(process.execPath, ['-e', checkFor('sharp')], { cwd: root, encoding: 'utf8' });
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
	});

	it('lässt die Prüfung scheitern, wo sharp fehlt', () => {
		const empty = mkdtempSync(join(tmpdir(), 'brettspiele-leer-'));
		try {
			const result = spawnSync(process.execPath, ['-e', checkFor('sharp')], { cwd: empty, encoding: 'utf8' });
			expect(result.status).not.toBe(0);
		} finally {
			rmSync(empty, { recursive: true, force: true });
		}
	});

	it('setzt das Limit des Node-Servers auf 11 MB, für Bilder bis 10 MB', () => {
		expect(dockerfile).toMatch(/^\s+BODY_SIZE_LIMIT=11M(\s|$)/m);
	});

	it('installiert sharp mit den Laufzeitpaketen und mit dem Sperren der Skripte', () => {
		expect(packageJson.dependencies.sharp).toBeTruthy();
		expect(packageJson.devDependencies?.sharp).toBeUndefined();
		expect(dockerfile).toMatch(/FROM base AS prod-deps\nCOPY [^\n]+\nRUN npm ci --omit=dev --ignore-scripts/);
	});

	it('findet im Lockfile die nativen Pakete von sharp für glibc auf x64 und arm64', () => {
		const packages = lock.packages as Record<string, { libc?: string[]; optional?: boolean; os?: string[]; cpu?: string[] }>;
		for (const name of ['sharp-linux-x64', 'sharp-linux-arm64', 'sharp-libvips-linux-x64', 'sharp-libvips-linux-arm64']) {
			const entry = packages[`node_modules/@img/${name}`];
			expect(entry, name).toBeDefined();
			expect(entry.libc, name).toEqual(['glibc']);
			expect(entry.os, name).toEqual(['linux']);
		}
	});
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The image cannot be built on the development machine (no Docker). These tests check what can be
// checked without a build: the lines that abort the build when native files are missing run here too.

const root = fileURLToPath(new URL('../../', import.meta.url));
const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));

/** The programs in the `RUN node -e "…"` lines, which stop the image from being created on an error. */
const checks = [...dockerfile.matchAll(/^RUN node -e "(.*)"$/gm)].map((match) => match[1]);
const checkFor = (library: string) => checks.find((code) => code.includes(`require('${library}')`))!;

describe('Dockerfile', () => {
	it('pins the base image by digest', () => {
		expect(dockerfile).toMatch(/^FROM node:24-bookworm-slim@sha256:[0-9a-f]+ AS base$/m);
	});

	it('checks the native files of better-sqlite3 and sharp during the build', () => {
		expect(checkFor('better-sqlite3')).toBeTruthy();
		expect(checkFor('sharp')).toBeTruthy();
	});

	it('has nothing in the check that the shell would alter', () => {
		for (const code of checks) expect(code).not.toMatch(/[$`\\"]/);
	});

	it('runs the sharp check, and it succeeds here', () => {
		const result = spawnSync(process.execPath, ['-e', checkFor('sharp')], { cwd: root, encoding: 'utf8' });
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
	});

	it('makes the check fail where sharp is missing', () => {
		const empty = mkdtempSync(join(tmpdir(), 'boardrobe-empty-'));
		try {
			const result = spawnSync(process.execPath, ['-e', checkFor('sharp')], { cwd: empty, encoding: 'utf8' });
			expect(result.status).not.toBe(0);
		} finally {
			rmSync(empty, { recursive: true, force: true });
		}
	});

	it('passes the version on to the app and the label', () => {
		expect(dockerfile).toMatch(/^ARG APP_VERSION=development\nENV APP_VERSION=\$APP_VERSION\nLABEL org\.opencontainers\.image\.version=\$APP_VERSION$/m);
	});

	it('sets the limit of the Node server to 11 MB, for pictures up to 10 MB', () => {
		expect(dockerfile).toMatch(/^\s+BODY_SIZE_LIMIT=11M(\s|$)/m);
	});

	it('takes the licences along, so that they reach whoever gets the image', () => {
		expect(dockerfile).toMatch(/^COPY LICENSE THIRD-PARTY-NOTICES\.md \.\/$/m);
		expect(dockerfile).toMatch(/^LABEL org\.opencontainers\.image\.licenses=AGPL-3\.0-only$/m);
		const ignored = readFileSync(new URL('../../.dockerignore', import.meta.url), 'utf8');
		expect(ignored).toMatch(/^\*\.md$[\s\S]*^!THIRD-PARTY-NOTICES\.md$/m);
		expect(ignored).not.toMatch(/^LICENSE$/m);
	});

	it('installs sharp with the runtime packages and with scripts blocked', () => {
		expect(packageJson.dependencies.sharp).toBeTruthy();
		expect(packageJson.devDependencies?.sharp).toBeUndefined();
		expect(dockerfile).toMatch(/FROM base AS prod-deps\nCOPY [^\n]+\nRUN npm ci --omit=dev --ignore-scripts/);
	});

	it('finds the native packages of sharp for glibc on x64 and arm64 in the lockfile', () => {
		const packages = lock.packages as Record<string, { libc?: string[]; optional?: boolean; os?: string[]; cpu?: string[] }>;
		for (const name of ['sharp-linux-x64', 'sharp-linux-arm64', 'sharp-libvips-linux-x64', 'sharp-libvips-linux-arm64']) {
			const entry = packages[`node_modules/@img/${name}`];
			expect(entry, name).toBeDefined();
			expect(entry.libc, name).toEqual(['glibc']);
			expect(entry.os, name).toEqual(['linux']);
		}
	});
});

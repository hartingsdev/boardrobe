import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBackup } from '#lib/server/backup.js';
import { openDb } from '#lib/server/db.js';
import { count, seed, workspace, writeImages } from '../support/backup';

const script = fileURLToPath(new URL('../../scripts/restore.ts', import.meta.url));
const noon = new Date('2026-12-19T12:00:00Z');

/** Ruft das Skript wie `npm run restore` auf, ohne npm: ein Prozess, ein Ordner, DATA_DIR. */
function restore(args: string[], dataDir: string | undefined) {
	const env: Record<string, string | undefined> = { ...process.env, DATA_DIR: dataDir };
	if (dataDir === undefined) delete env.DATA_DIR;
	const result = spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
	return { status: result.status, out: result.stdout, err: result.stderr };
}

describe('npm run restore', () => {
	let w: ReturnType<typeof workspace>;
	let target: string;
	beforeEach(() => {
		w = workspace();
		target = join(w.root, 'neu');
	});
	afterEach(() => {
		if (w.db.open) w.db.close();
		rmSync(w.root, { recursive: true, force: true });
	});

	/** Eine Sicherung des Arbeitsordners mit Spielen, Partien und Bildern. */
	async function backup(games = 3, plays = 2, images: Record<string, string> = { 'a.webp': 'bild-a', 'x/b.webp': 'bild-b' }) {
		seed(w.db, { games, plays });
		writeImages(w.dataDir, images);
		return runBackup(w.db, w.config, noon);
	}

	it('stellt in ein leeres Verzeichnis her und nennt die Zahlen für Spiele, Partien und Bilder', async () => {
		const folder = await backup(3, 2);
		mkdirSync(target);

		const result = restore([folder], target);

		expect(result.err).toBe('');
		expect(result.status).toBe(0);
		expect(result.out).toContain('3 Spiele, 2 Partien, 2 Bilder');
		const db = openDb(join(target, 'app.db'));
		expect([count(db, 'games'), count(db, 'plays')]).toEqual([3, 2]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(db.pragma('user_version', { simple: true })).toBe(w.db.pragma('user_version', { simple: true }));
		db.close();
		expect(readFileSync(join(target, 'images/a.webp'), 'utf8')).toBe('bild-a');
		expect(readFileSync(join(target, 'images/x/b.webp'), 'utf8')).toBe('bild-b');
		expect(readdirSync(target).sort()).toEqual(['app.db', 'images']);
	});

	it('legt das Zielverzeichnis an, wenn es fehlt, und spricht im Singular von einem Spiel', async () => {
		const folder = await backup(1, 1, { 'a.webp': 'bild' });
		const result = restore([folder], join(target, 'tief', 'data'));
		expect(result.status).toBe(0);
		expect(result.out).toContain('1 Spiel, 1 Partie, 1 Bild');
	});

	it('zählt ein Bild einmal, nicht seine zwei Dateien (groß und klein)', async () => {
		const id = 'a'.repeat(32);
		const other = 'b'.repeat(32);
		const folder = await backup(1, 1, {
			[`1/${id}-gross.webp`]: 'groß',
			[`1/${id}-klein.webp`]: 'klein',
			[`2/${other}-gross.webp`]: 'groß',
			[`2/${other}-klein.webp`]: 'klein'
		});
		const result = restore([folder], target);
		expect(result.status).toBe(0);
		expect(result.out).toContain('1 Spiel, 1 Partie, 2 Bilder');
		// Alle vier Dateien sind trotzdem da.
		expect(readdirSync(join(target, 'images/1')).sort()).toEqual([`${id}-gross.webp`, `${id}-klein.webp`]);
		expect(readdirSync(join(target, 'images/2'))).toHaveLength(2);
	});

	it('stellt auch eine Sicherung ohne Bilder wieder her', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon);
		rmSync(join(folder, 'images'), { recursive: true });
		const result = restore([folder], target);
		expect(result.status).toBe(0);
		expect(result.out).toContain('0 Bilder');
	});

	it('bricht ab, wenn das Ziel schon eine Datenbank enthält, und ändert nichts', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(target, 'app.db'), 'vorhandene Daten');

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/enthält schon Daten/);
		expect(readFileSync(join(target, 'app.db'), 'utf8')).toBe('vorhandene Daten');
		expect(readdirSync(target)).toEqual(['app.db']);
	});

	it('bricht ab, wenn das Ziel schon Bilder enthält, und ändert nichts', async () => {
		const folder = await backup();
		mkdirSync(join(target, 'images'), { recursive: true });
		writeFileSync(join(target, 'images', 'alt.webp'), 'vorhanden');

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/enthält schon Daten/);
		expect(readdirSync(target)).toEqual(['images']);
		expect(readdirSync(join(target, 'images'))).toEqual(['alt.webp']);
	});

	it('bricht ab, wenn die Datenbank des Ziels nur noch als WAL-Datei vorhanden ist', async () => {
		const folder = await backup();
		mkdirSync(target);
		writeFileSync(join(target, 'app.db-wal'), 'noch nicht übernommene Änderungen');
		expect(restore([folder], target).status).not.toBe(0);
		expect(readdirSync(target)).toEqual(['app.db-wal']);
	});

	it('akzeptiert ein Ziel mit leerem images/ und mit dem Sicherungsordner darin', async () => {
		const folder = await backup();
		// Der Standard für BACKUP_DIR liegt in DATA_DIR; das allein sind keine Daten.
		const inside = join(target, 'backup', '2026-12-19');
		cpSync(folder, inside, { recursive: true });
		mkdirSync(join(target, 'images'), { recursive: true });

		const result = restore([inside], target);

		expect(result.err).toBe('');
		expect(result.status).toBe(0);
		expect(readdirSync(target).sort()).toEqual(['app.db', 'backup', 'images']);
		expect(readdirSync(join(target, 'images')).sort()).toEqual(['a.webp', 'x']);
		expect(existsSync(join(inside, 'app.db'))).toBe(true);
	});

	it('lehnt eine Sicherung aus einer neueren Version der App ab', async () => {
		const folder = await backup();
		const raw = new BetterSqlite3(join(folder, 'app.db'));
		raw.pragma('user_version = 9999');
		raw.close();

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/neueren Version/);
		expect(existsSync(join(target, 'app.db'))).toBe(false);
		expect(existsSync(target) ? readdirSync(target) : []).toEqual([]);
	});

	it('lehnt eine beschädigte Datenbank ab und hinterlässt nichts im Ziel', async () => {
		const folder = await backup();
		// Seiten mitten in der Datei überschreiben: Die Datei öffnet sich noch, die Prüfung schlägt an.
		const bytes = readFileSync(join(folder, 'app.db'));
		const damaged = Buffer.from(bytes);
		damaged.fill(0xff, 4096 * 2, 4096 * 4);
		writeFileSync(join(folder, 'app.db'), damaged);
		mkdirSync(target);

		const result = restore([folder], target);

		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/beschädigt/);
		expect(readdirSync(target)).toEqual([]);
	});

	it('lehnt eine Datei ab, die keine Datenbank ist', async () => {
		const folder = await backup();
		writeFileSync(join(folder, 'app.db'), 'das ist keine Datenbank');
		mkdirSync(target);
		const result = restore([folder], target);
		expect(result.status).not.toBe(0);
		expect(result.err).toMatch(/beschädigt|keine Datenbank/);
		expect(readdirSync(target)).toEqual([]);
	});

	it('lehnt eine Datenbank ab, die nicht zu dieser App gehört', async () => {
		const folder = await backup();
		rmSync(join(folder, 'app.db'));
		const other = new BetterSqlite3(join(folder, 'app.db'));
		other.exec('CREATE TABLE etwas (x INTEGER)');
		other.close();
		mkdirSync(target);
		const result = restore([folder], target);
		expect(result.status).not.toBe(0);
		expect(readdirSync(target)).toEqual([]);
	});

	it('nennt fehlende Angaben auf Deutsch und beendet sich mit Fehlercode', async () => {
		const folder = await backup();
		mkdirSync(target);
		const none = restore([], target);
		expect(none.status).not.toBe(0);
		expect(none.err).toMatch(/npm run restore -- <Ordner>/);
		expect(restore([join(w.root, 'gibt-es-nicht')], target).err).toMatch(/gibt es nicht/);
		expect(restore([w.root], target).err).toMatch(/app\.db/);
		expect(restore([folder, 'zwei'], target).status).not.toBe(0);
		const noTarget = restore([folder], undefined);
		expect(noTarget.status).not.toBe(0);
		expect(noTarget.err).toMatch(/DATA_DIR/);
		expect(readdirSync(target)).toEqual([]);
		expect(statSync(folder).isDirectory()).toBe(true);
	});
});

import {
	chmodSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkBackupDir, listBackups, runBackup } from '#lib/server/backup.js';
import { count, KEY_HASH, seed, SESSION_HASH, workspace, writeImages } from '../support/backup';

const noon = (day: string) => new Date(`${day}T12:00:00Z`);

describe('runBackup', () => {
	let w: ReturnType<typeof workspace>;
	beforeEach(() => {
		w = workspace();
	});
	afterEach(() => {
		if (w.db.open) w.db.close();
		rmSync(w.root, { recursive: true, force: true });
	});

	/** Öffnet die Datenbank einer Sicherung nur zum Lesen. */
	const open = (folder: string) => new BetterSqlite3(join(folder, 'app.db'), { readonly: true, fileMustExist: true });

	it('legt einen Ordner mit dem Tag in Berlin an, mit lesbarer Datenbank und Bildern', async () => {
		seed(w.db, { games: 3, plays: 2 });
		writeImages(w.dataDir, { 'a.webp': 'bild-a', 'gross/b.webp': 'bild-b' });

		// 23:30 UTC ist in Berlin schon der nächste Tag.
		const folder = await runBackup(w.db, w.config, new Date('2026-12-18T23:30:00Z'));

		expect(folder).toBe(join(w.backupDir, '2026-12-19'));
		expect(readdirSync(folder).sort()).toEqual(['app.db', 'images']);
		const copy = open(folder);
		expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(copy.pragma('user_version', { simple: true })).toBe(w.db.pragma('user_version', { simple: true }));
		expect([count(copy, 'games'), count(copy, 'plays')]).toEqual([3, 2]);
		copy.close();
		expect(readFileSync(join(folder, 'images/a.webp'), 'utf8')).toBe('bild-a');
		expect(readFileSync(join(folder, 'images/gross/b.webp'), 'utf8')).toBe('bild-b');
		// Eine einzige Datei ohne Hilfsdateien, damit nichts fehlt, wenn jemand nur app.db kopiert.
		expect(readdirSync(folder).filter((name) => name.startsWith('app.db-'))).toEqual([]);
	});

	it('legt auch ohne Bilderordner einen leeren images/ an', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		expect(readdirSync(join(folder, 'images'))).toEqual([]);
	});

	it('ist lesbar und vollständig, wenn währenddessen geschrieben wird', async () => {
		seed(w.db);
		const insert = w.db.prepare(
			"INSERT INTO games (account_id, title, title_key, location_id) VALUES (1, ?, ?, 1)"
		);
		const filler = 'x'.repeat(400);
		w.db.transaction(() => {
			for (let index = 0; index < 4000; index += 1) insert.run(`${filler} ${index}`, `${filler} ${index}`);
		})();
		const before = count(w.db, 'games');

		const pending = runBackup(w.db, w.config, noon('2026-12-19'));
		let written = 0;
		let done = false;
		void pending.finally(() => (done = true)).catch(() => {});
		while (!done) {
			insert.run(`während ${written}`, `während ${written}`);
			written += 1;
			await new Promise((resolve) => setImmediate(resolve));
		}
		const folder = await pending;

		expect(written).toBeGreaterThan(0);
		const copy = open(folder);
		expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
		const copied = count(copy, 'games');
		copy.close();
		expect(copied).toBeGreaterThanOrEqual(before);
		expect(copied).toBeLessThanOrEqual(before + written);
	});

	it('enthält keine Sitzungen, auch nicht als Rest in freien Seiten, aber die Schlüssel', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));

		const copy = open(folder);
		expect(count(copy, 'sessions')).toBe(0);
		expect(copy.prepare('SELECT key_hash FROM api_keys').pluck().all()).toEqual([KEY_HASH]);
		copy.close();
		expect(readFileSync(join(folder, 'app.db')).includes(SESSION_HASH)).toBe(false);
		// Die laufende Datenbank behält ihre Sitzungen.
		expect(count(w.db, 'sessions')).toBe(1);
	});

	it('schützt die Sicherung vor anderen Nutzern des Rechners', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		expect(statSync(folder).mode & 0o077).toBe(0);
		expect(statSync(w.backupDir).mode & 0o077).toBe(0);
	});

	it('ersetzt eine Sicherung desselben Tages erst, wenn die neue fertig ist', async () => {
		seed(w.db, { games: 3 });
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		for (const title of ['Neu 1', 'Neu 2']) {
			w.db.prepare('INSERT INTO games (account_id, title, title_key, location_id) VALUES (1, ?, ?, 1)').run(title, title);
		}
		const again = await runBackup(w.db, w.config, new Date('2026-12-19T20:00:00Z'));

		expect(again).toBe(folder);
		const copy = open(folder);
		expect(count(copy, 'games')).toBe(count(w.db, 'games'));
		copy.close();
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('lässt die Sicherung desselben Tages unberührt, wenn der zweite Lauf scheitert', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		const before = readFileSync(join(folder, 'app.db'));
		// Der Bilderordner ist eine Datei: Die Datenbank ist schon kopiert, das Kopieren der Bilder scheitert.
		writeFileSync(join(w.dataDir, 'images'), 'keine Ordner');

		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readFileSync(join(folder, 'app.db')).equals(before)).toBe(true);
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('behält die letzten 14 Sicherungen: die 15. entfernt die älteste', async () => {
		seed(w.db);
		const days = Array.from({ length: 14 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`);
		for (const day of days) await runBackup(w.db, w.config, noon(day));
		expect((await listBackups(w.backupDir)).length).toBe(14);

		await runBackup(w.db, w.config, noon('2026-12-15'));

		const kept = await listBackups(w.backupDir);
		expect(kept.length).toBe(14);
		expect(kept[0]).toBe('2026-12-15');
		expect(kept.at(-1)).toBe('2026-12-02');
		expect(existsSync(join(w.backupDir, '2026-12-01'))).toBe(false);
	});

	it('löscht nur Ordner, deren Name ein Kalendertag ist', async () => {
		seed(w.db);
		mkdirSync(join(w.backupDir, 'notizen'), { recursive: true });
		for (const name of ['2026-1-1', '2026-13-45', '2026-12-01.alt', 'x2026-12-01']) mkdirSync(join(w.backupDir, name));
		writeFileSync(join(w.backupDir, '2020-01-01'), 'eine Datei, kein Ordner');
		for (let index = 1; index <= 14; index += 1) {
			mkdirSync(join(w.backupDir, `2026-11-${String(index).padStart(2, '0')}`));
		}

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir).sort()).toEqual(
			[
				'2020-01-01',
				'2026-1-1',
				'2026-11-02',
				'2026-11-03',
				'2026-11-04',
				'2026-11-05',
				'2026-11-06',
				'2026-11-07',
				'2026-11-08',
				'2026-11-09',
				'2026-11-10',
				'2026-11-11',
				'2026-11-12',
				'2026-11-13',
				'2026-11-14',
				'2026-12-01.alt',
				'2026-12-19',
				'2026-13-45',
				'notizen',
				'x2026-12-01'
			].sort()
		);
	});

	it('entfernt bei einem Fehlschlag nichts und hinterlässt keine halbe Sicherung', async () => {
		seed(w.db);
		for (let index = 1; index <= 14; index += 1) {
			mkdirSync(join(w.backupDir, `2026-11-${String(index).padStart(2, '0')}`), { recursive: true });
		}
		const before = readdirSync(w.backupDir).sort();
		w.db.close(); // Die Datenbank lässt sich nicht mehr sichern.

		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readdirSync(w.backupDir).sort()).toEqual(before);
	});

	it('zeigt unfertige Sicherungen nicht als Sicherung und räumt Reste eines abgebrochenen Laufs auf', async () => {
		seed(w.db);
		const leftover = join(w.backupDir, '.in-arbeit');
		mkdirSync(leftover, { recursive: true });
		writeFileSync(join(leftover, 'app.db'), 'halb');
		expect(await listBackups(w.backupDir)).toEqual([]);

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('stellt eine Sicherung wieder her, die ein abgebrochener Austausch verdrängt hatte', async () => {
		seed(w.db);
		const replaced = join(w.backupDir, '.ersetzt-2026-12-19');
		mkdirSync(replaced, { recursive: true });
		writeFileSync(join(replaced, 'app.db'), 'alt');

		// Das Kopieren scheitert, also bleibt es bei dem, was vor dem Lauf da war.
		writeFileSync(join(w.dataDir, 'images'), 'keine Ordner');
		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readFileSync(join(w.backupDir, '2026-12-19/app.db'), 'utf8')).toBe('alt');
		expect(existsSync(replaced)).toBe(false);
	});

	it('führt gleichzeitige Läufe nacheinander aus', async () => {
		seed(w.db);
		const results = await Promise.all([
			runBackup(w.db, w.config, noon('2026-12-19')),
			runBackup(w.db, w.config, noon('2026-12-19')),
			runBackup(w.db, w.config, noon('2026-12-20'))
		]);

		expect(results.map((folder) => folder.slice(-10))).toEqual(['2026-12-19', '2026-12-19', '2026-12-20']);
		expect(readdirSync(w.backupDir).sort()).toEqual(['2026-12-19', '2026-12-20']);
		for (const day of ['2026-12-19', '2026-12-20']) {
			const copy = open(join(w.backupDir, day));
			expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
			copy.close();
		}
	});

	it('lässt die Sicherung scheitern, wenn ein Bild nicht lesbar ist, statt es still wegzulassen', async () => {
		if (process.getuid?.() === 0) return;
		seed(w.db);
		writeImages(w.dataDir, { 'a.webp': 'a', 'b.webp': 'b' });
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		expect(readdirSync(join(folder, 'images')).sort()).toEqual(['a.webp', 'b.webp']);

		chmodSync(join(w.dataDir, 'images/a.webp'), 0o000);
		try {
			await expect(runBackup(w.db, w.config, noon('2026-12-20'))).rejects.toThrow();
			expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
		} finally {
			chmodSync(join(w.dataDir, 'images/a.webp'), 0o644);
		}
	});

	it('sichert nichts, wenn BACKUP_DIR in DATA_DIR/images liegt', async () => {
		seed(w.db);
		writeImages(w.dataDir, { 'a.webp': 'a' });
		const inside = { dataDir: w.dataDir, backupDir: join(w.dataDir, 'images', 'sicherung') };

		await expect(runBackup(w.db, inside, noon('2026-12-19'))).rejects.toMatchObject({
			name: 'BackupDirInsideImages'
		});

		expect(existsSync(inside.backupDir)).toBe(false);
	});
});

describe('checkBackupDir', () => {
	let w: ReturnType<typeof workspace>;
	beforeEach(() => {
		w = workspace();
	});
	afterEach(() => {
		w.db.close();
		rmSync(w.root, { recursive: true, force: true });
	});

	it('meldet nichts, wenn BACKUP_DIR neu angelegt werden kann oder schon beschreibbar ist', async () => {
		expect(await checkBackupDir(w.config)).toBeNull();
		expect(statSync(w.backupDir).isDirectory()).toBe(true);
		expect(await checkBackupDir(w.config)).toBeNull();
	});

	it('meldet BACKUP_DIR in DATA_DIR/images, auch über einen Verweis', async () => {
		mkdirSync(join(w.dataDir, 'images'));
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images') })).toBe('inside-images');
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images', 'a', 'b') })).toBe(
			'inside-images'
		);
		// Auch ein Verweis auf den Bilderordner zählt.
		symlinkSync(join(w.dataDir, 'images'), join(w.root, 'verweis'));
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.root, 'verweis', 'neu') })).toBe(
			'inside-images'
		);
		// Der Standard liegt in DATA_DIR, aber nicht in den Bildern.
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'backup') })).toBeNull();
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images-alt') })).toBeNull();
	});

	it('meldet einen nicht beschreibbaren BACKUP_DIR', async () => {
		if (process.getuid?.() === 0) return;
		mkdirSync(w.backupDir);
		chmodSync(w.backupDir, 0o500);
		try {
			expect(await checkBackupDir(w.config)).toBe('not-writable');
			expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.backupDir, 'unter') })).toBe(
				'not-writable'
			);
		} finally {
			chmodSync(w.backupDir, 0o700);
		}
	});
});

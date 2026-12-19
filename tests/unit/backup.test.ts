import {
	chmodSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	utimesSync,
	writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBackupDir, listBackups, runBackup, WORK_FOLDER } from '#lib/server/backup.js';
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
		const leftover = join(w.backupDir, WORK_FOLDER);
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

	it('lässt die Sicherung scheitern, wenn in images/ ein Verweis oder eine Sonderdatei liegt, und nennt keinen Namen', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-gross.webp': 'bild' });
		symlinkSync('/etc/hostname', join(w.dataDir, 'images/1/GeheimVerweis.webp'));

		const failure = await runBackup(w.db, w.config, noon('2026-12-19')).catch((error: Error) => error);

		expect(failure).toBeInstanceOf(Error);
		expect((failure as Error).name).toBe('BackupUnsupportedEntry');
		expect((failure as Error).message).not.toContain('GeheimVerweis');
		expect(existsSync(w.backupDir) ? readdirSync(w.backupDir) : []).toEqual([]);

		rmSync(join(w.dataDir, 'images/1/GeheimVerweis.webp'));
		execFileSync('mkfifo', [join(w.dataDir, 'images/1/GeheimRohr')]);
		const second = await runBackup(w.db, w.config, noon('2026-12-19')).catch((error: Error) => error);
		expect((second as Error).name).toBe('BackupUnsupportedEntry');
		expect((second as Error).message).not.toContain('GeheimRohr');
		expect(existsSync(w.backupDir) ? readdirSync(w.backupDir) : []).toEqual([]);
	});

	it('nimmt vorläufige Dateien eines Uploads nicht mit', async () => {
		seed(w.db);
		const id = 'a'.repeat(32);
		writeImages(w.dataDir, {
			[`1/${id}-gross.webp`]: 'fertig',
			[`1/${id}-klein.webp`]: 'fertig',
			[`1/.tmp-${'b'.repeat(32)}-gross.webp`]: 'halb',
			[`2/.tmp-${'c'.repeat(32)}-klein.webp`]: 'halb'
		});
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(join(folder, 'images/1')).sort()).toEqual([`${id}-gross.webp`, `${id}-klein.webp`]);
		expect(readdirSync(join(folder, 'images/2'))).toEqual([]);
	});

	it('legt den Arbeitsordner unter einem Namen an, den es je Prozess nur einmal gibt', () => {
		expect(WORK_FOLDER).toMatch(/^\.in-arbeit-[0-9a-f]{8}$/);
	});

	it('räumt Arbeitsordner auf, die älter als einen Tag sind, und lässt jüngere eines anderen Prozesses in Ruhe', async () => {
		seed(w.db);
		const stale = ['.in-arbeit', '.in-arbeit-0badcafe'].map((name) => join(w.backupDir, name));
		const running = join(w.backupDir, '.in-arbeit-feedbeef');
		const own = join(w.backupDir, WORK_FOLDER);
		for (const folder of [...stale, running, own]) {
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'app.db'), 'halb');
		}
		const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		for (const folder of stale) utimesSync(folder, longAgo, longAgo);

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir).sort()).toEqual(['.in-arbeit-feedbeef', '2026-12-19']);
	});

	it('fasst nur Arbeitsordner an, deren Name genau dem eigenen Muster folgt', async () => {
		seed(w.db);
		const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		const mine = ['.in-arbeit', '.in-arbeit-0badcafe'];
		// Das könnte jemand selbst in BACKUP_DIR abgelegt haben; es ist kein Arbeitsordner der App.
		const foreign = ['.in-arbeit-notizen', '.in-arbeit-0BADCAFE', '.in-arbeit-0badcafe0', '.in-arbeitsplan', '.in-arbeit-'];
		for (const name of [...mine, ...foreign]) {
			const folder = join(w.backupDir, name);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'datei'), 'x');
			utimesSync(folder, longAgo, longAgo);
		}

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir).sort()).toEqual([...foreign, '2026-12-19'].sort());
	});

	it('meldet ein gescheitertes Aufräumen als solches, lässt die Sicherung stehen und liefert sie', async () => {
		if (process.getuid?.() === 0) return;
		seed(w.db);
		for (let index = 1; index <= 14; index += 1) {
			mkdirSync(join(w.backupDir, `2026-11-${String(index).padStart(2, '0')}`), { recursive: true });
		}
		// Die älteste lässt sich nicht löschen, weil ihr Unterordner nicht beschreibbar ist.
		const oldest = join(w.backupDir, '2026-11-01');
		mkdirSync(join(oldest, 'innen'));
		writeFileSync(join(oldest, 'innen', 'datei'), 'x');
		chmodSync(join(oldest, 'innen'), 0o500);
		const log = { error: vi.fn() };
		try {
			const folder = await runBackup(w.db, w.config, noon('2026-12-19'), { log });

			expect(folder).toBe(join(w.backupDir, '2026-12-19'));
			expect(count(open(folder), 'games')).toBe(3);
			expect(log.error).toHaveBeenCalledTimes(1);
			const line = String(log.error.mock.calls[0][0]);
			expect(line).toMatch(/Aufräumen alter Sicherungen ist fehlgeschlagen/);
			expect(line).toContain('EACCES');
			expect(line).not.toContain('2026-11-01');
			expect(existsSync(oldest)).toBe(true);
		} finally {
			chmodSync(join(oldest, 'innen'), 0o700);
		}
	});

	it('schreibt Datenbank und Bilder und die Ordner auf den Datenträger, bevor die Sicherung ihren Namen bekommt', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-gross.webp': 'bild', '1/a-klein.webp': 'bild' });
		const events: string[] = [];
		const realOpen = fsp.open.bind(fsp);
		const open = vi.spyOn(fsp, 'open').mockImplementation(async (path, ...rest) => {
			const handle = await realOpen(path, ...rest);
			const realSync = handle.sync.bind(handle);
			handle.sync = async () => {
				events.push(`sync ${String(path)}`);
				return realSync();
			};
			return handle;
		});
		const realRename = fsp.rename.bind(fsp);
		const rename = vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
			events.push(`rename ${String(from)}`);
			return realRename(from, to);
		});
		syncBuiltinESMExports();
		try {
			await runBackup(w.db, w.config, noon('2026-12-19'));
		} finally {
			open.mockRestore();
			rename.mockRestore();
			syncBuiltinESMExports();
		}

		const place = events.findIndex((event) => event === `rename ${join(w.backupDir, WORK_FOLDER)}`);
		expect(place).toBeGreaterThan(0);
		const before = events.slice(0, place).map((event) => event.replace(/^sync /, ''));
		const work = join(w.backupDir, WORK_FOLDER);
		for (const path of [
			join(work, 'app.db'),
			join(work, 'images/1/a-gross.webp'),
			join(work, 'images/1/a-klein.webp'),
			join(work, 'images/1'),
			join(work, 'images'),
			work
		]) {
			expect(before, path).toContain(path);
		}
		// Danach auch der Ordner, in dem die Umbenennung steht.
		expect(events.slice(place + 1)).toContain(`sync ${w.backupDir}`);
	});

	it('gelingt auch, wenn das Dateisystem das Schreiben eines Ordners auf den Datenträger nicht kennt', async () => {
		// Manche Dateisysteme (Netzlaufwerke, einige Bind-Mounts) lehnen fsync auf einem Ordner ab. Das ist
		// kein Grund, die Sicherung zu verwerfen; Dateien dagegen müssen sich schreiben lassen.
		seed(w.db);
		writeImages(w.dataDir, { '1/a-gross.webp': 'bild' });
		const realOpen = fsp.open.bind(fsp);
		const folders: string[] = [];
		const spy = vi.spyOn(fsp, 'open').mockImplementation(async (path, ...rest) => {
			const handle = await realOpen(path, ...rest);
			if (statSync(String(path)).isDirectory()) {
				handle.sync = async () => {
					folders.push(String(path));
					throw Object.assign(new Error('Ordner'), { code: 'EINVAL' });
				};
			}
			return handle;
		});
		syncBuiltinESMExports();
		let folder: string;
		try {
			folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		} finally {
			spy.mockRestore();
			syncBuiltinESMExports();
		}

		expect(folders.length).toBeGreaterThan(0);
		expect(folder).toBe(join(w.backupDir, '2026-12-19'));
		expect(readFileSync(join(folder, 'images/1/a-gross.webp'), 'utf8')).toBe('bild');
		expect(count(open(folder), 'games')).toBe(3);
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('scheitert dagegen, wenn sich eine Datei nicht auf den Datenträger schreiben lässt', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-gross.webp': 'bild' });
		const realOpen = fsp.open.bind(fsp);
		const spy = vi.spyOn(fsp, 'open').mockImplementation(async (path, ...rest) => {
			const handle = await realOpen(path, ...rest);
			if (String(path).endsWith('a-gross.webp') && statSync(String(path)).isFile()) {
				handle.sync = async () => {
					throw Object.assign(new Error('Platte'), { code: 'EIO' });
				};
			}
			return handle;
		});
		syncBuiltinESMExports();
		try {
			await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toMatchObject({ code: 'EIO' });
		} finally {
			spy.mockRestore();
			syncBuiltinESMExports();
		}
		expect(readdirSync(w.backupDir)).toEqual([]);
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

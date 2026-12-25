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

	/** Opens the database of a backup for reading only. */
	const open = (folder: string) => new BetterSqlite3(join(folder, 'app.db'), { readonly: true, fileMustExist: true });

	it('creates a folder with the day in Berlin, with a readable database and pictures', async () => {
		seed(w.db, { games: 3, plays: 2 });
		writeImages(w.dataDir, { 'a.webp': 'picture-a', 'large/b.webp': 'picture-b' });

		// 23:30 UTC is already the next day in Berlin.
		const folder = await runBackup(w.db, w.config, new Date('2026-12-18T23:30:00Z'));

		expect(folder).toBe(join(w.backupDir, '2026-12-19'));
		expect(readdirSync(folder).sort()).toEqual(['app.db', 'images']);
		const copy = open(folder);
		expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(copy.pragma('user_version', { simple: true })).toBe(w.db.pragma('user_version', { simple: true }));
		expect([count(copy, 'games'), count(copy, 'plays')]).toEqual([3, 2]);
		copy.close();
		expect(readFileSync(join(folder, 'images/a.webp'), 'utf8')).toBe('picture-a');
		expect(readFileSync(join(folder, 'images/large/b.webp'), 'utf8')).toBe('picture-b');
		// A single file without auxiliary files, so that nothing is missing if someone copies only app.db.
		expect(readdirSync(folder).filter((name) => name.startsWith('app.db-'))).toEqual([]);
	});

	it('creates an empty images/ even without a picture folder', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		expect(readdirSync(join(folder, 'images'))).toEqual([]);
	});

	it('is readable and complete when something is written meanwhile', async () => {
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
			insert.run(`meanwhile ${written}`, `meanwhile ${written}`);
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

	it('contains no sessions, not even as remains in free pages, but does contain the keys', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));

		const copy = open(folder);
		expect(count(copy, 'sessions')).toBe(0);
		expect(copy.prepare('SELECT key_hash FROM api_keys').pluck().all()).toEqual([KEY_HASH]);
		copy.close();
		expect(readFileSync(join(folder, 'app.db')).includes(SESSION_HASH)).toBe(false);
		// The running database keeps its sessions.
		expect(count(w.db, 'sessions')).toBe(1);
	});

	it('protects the backup from other users of the machine', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		expect(statSync(folder).mode & 0o077).toBe(0);
		expect(statSync(w.backupDir).mode & 0o077).toBe(0);
	});

	it('replaces a backup of the same day only when the new one is finished', async () => {
		seed(w.db, { games: 3 });
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		for (const title of ['New 1', 'New 2']) {
			w.db.prepare('INSERT INTO games (account_id, title, title_key, location_id) VALUES (1, ?, ?, 1)').run(title, title);
		}
		const again = await runBackup(w.db, w.config, new Date('2026-12-19T20:00:00Z'));

		expect(again).toBe(folder);
		const copy = open(folder);
		expect(count(copy, 'games')).toBe(count(w.db, 'games'));
		copy.close();
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('leaves the backup of the same day untouched if the second run fails', async () => {
		seed(w.db);
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));
		const before = readFileSync(join(folder, 'app.db'));
		// The picture folder is a file: the database is already copied, copying the pictures fails.
		writeFileSync(join(w.dataDir, 'images'), 'not a folder');

		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readFileSync(join(folder, 'app.db')).equals(before)).toBe(true);
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('keeps the last 14 backups: the 15th removes the oldest', async () => {
		seed(w.db);
		const days = Array.from({ length: 15 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`);
		// Every run waits for the disk several times. Real ones are the first, which has to go in the end, and the two at
		// the limit; what lies between only has to be there.
		await runBackup(w.db, w.config, noon(days[0]));
		for (const day of days.slice(1, 13)) {
			mkdirSync(join(w.backupDir, day, 'images'), { recursive: true });
			writeFileSync(join(w.backupDir, day, 'app.db'), day);
		}

		await runBackup(w.db, w.config, noon(days[13]));
		expect(await listBackups(w.backupDir)).toEqual(days.slice(0, 14).reverse());

		await runBackup(w.db, w.config, noon(days[14]));
		expect(await listBackups(w.backupDir)).toEqual(days.slice(1).reverse());
		expect(readdirSync(w.backupDir).sort()).toEqual(days.slice(1));
	});

	it('deletes only folders whose name is a calendar day', async () => {
		seed(w.db);
		mkdirSync(join(w.backupDir, 'notes'), { recursive: true });
		for (const name of ['2026-1-1', '2026-13-45', '2026-12-01.old', 'x2026-12-01']) mkdirSync(join(w.backupDir, name));
		writeFileSync(join(w.backupDir, '2020-01-01'), 'a file, not a folder');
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
				'2026-12-01.old',
				'2026-12-19',
				'2026-13-45',
				'notes',
				'x2026-12-01'
			].sort()
		);
	});

	it('removes nothing after a failure and leaves no half backup behind', async () => {
		seed(w.db);
		for (let index = 1; index <= 14; index += 1) {
			mkdirSync(join(w.backupDir, `2026-11-${String(index).padStart(2, '0')}`), { recursive: true });
		}
		const before = readdirSync(w.backupDir).sort();
		w.db.close(); // The database can no longer be backed up.

		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readdirSync(w.backupDir).sort()).toEqual(before);
	});

	it('does not show unfinished backups as backups and clears away the remains of an interrupted run', async () => {
		seed(w.db);
		const leftover = join(w.backupDir, WORK_FOLDER);
		mkdirSync(leftover, { recursive: true });
		writeFileSync(join(leftover, 'app.db'), 'half');
		expect(await listBackups(w.backupDir)).toEqual([]);

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('restores a backup that an interrupted exchange had pushed aside', async () => {
		seed(w.db);
		const replaced = join(w.backupDir, '.replaced-2026-12-19');
		mkdirSync(replaced, { recursive: true });
		writeFileSync(join(replaced, 'app.db'), 'old');

		// Copying fails, so what was there before the run stays.
		writeFileSync(join(w.dataDir, 'images'), 'not a folder');
		await expect(runBackup(w.db, w.config, noon('2026-12-19'))).rejects.toThrow();

		expect(readFileSync(join(w.backupDir, '2026-12-19/app.db'), 'utf8')).toBe('old');
		expect(existsSync(replaced)).toBe(false);
	});

	it('carries out simultaneous runs one after the other', async () => {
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

	it('lets the backup fail if a picture is unreadable, instead of leaving it out silently', async () => {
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

	it('lets the backup fail if images/ contains a link or a special file, and gives no name', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-large.webp': 'picture' });
		symlinkSync('/etc/hostname', join(w.dataDir, 'images/1/SecretLink.webp'));

		const failure = await runBackup(w.db, w.config, noon('2026-12-19')).catch((error: Error) => error);

		expect(failure).toBeInstanceOf(Error);
		expect((failure as Error).name).toBe('BackupUnsupportedEntry');
		expect((failure as Error).message).not.toContain('SecretLink');
		expect(existsSync(w.backupDir) ? readdirSync(w.backupDir) : []).toEqual([]);

		rmSync(join(w.dataDir, 'images/1/SecretLink.webp'));
		execFileSync('mkfifo', [join(w.dataDir, 'images/1/SecretPipe')]);
		const second = await runBackup(w.db, w.config, noon('2026-12-19')).catch((error: Error) => error);
		expect((second as Error).name).toBe('BackupUnsupportedEntry');
		expect((second as Error).message).not.toContain('SecretPipe');
		expect(existsSync(w.backupDir) ? readdirSync(w.backupDir) : []).toEqual([]);
	});

	it('does not take temporary files of an upload along', async () => {
		seed(w.db);
		const id = 'a'.repeat(32);
		writeImages(w.dataDir, {
			[`1/${id}-large.webp`]: 'finished',
			[`1/${id}-small.webp`]: 'finished',
			[`1/.tmp-${'b'.repeat(32)}-large.webp`]: 'half',
			[`2/.tmp-${'c'.repeat(32)}-small.webp`]: 'half'
		});
		const folder = await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(join(folder, 'images/1')).sort()).toEqual([`${id}-large.webp`, `${id}-small.webp`]);
		expect(readdirSync(join(folder, 'images/2'))).toEqual([]);
	});

	it('creates the work folder under a name that exists only once per process', () => {
		expect(WORK_FOLDER).toMatch(/^\.in-progress-[0-9a-f]{8}$/);
	});

	it('clears away work folders that are older than a day and leaves younger ones of another process alone', async () => {
		seed(w.db);
		const stale = ['.in-progress', '.in-progress-0badcafe'].map((name) => join(w.backupDir, name));
		const running = join(w.backupDir, '.in-progress-feedbeef');
		const own = join(w.backupDir, WORK_FOLDER);
		for (const folder of [...stale, running, own]) {
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'app.db'), 'half');
		}
		const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		for (const folder of stale) utimesSync(folder, longAgo, longAgo);

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir).sort()).toEqual(['.in-progress-feedbeef', '2026-12-19']);
	});

	it('touches only work folders whose name follows its own pattern exactly', async () => {
		seed(w.db);
		const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		const mine = ['.in-progress', '.in-progress-0badcafe'];
		// Someone could have put this into BACKUP_DIR themselves; it is not a work folder of the app.
		const foreign = ['.in-progress-notes', '.in-progress-0BADCAFE', '.in-progress-0badcafe0', '.in-progressplan', '.in-progress-'];
		for (const name of [...mine, ...foreign]) {
			const folder = join(w.backupDir, name);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'file'), 'x');
			utimesSync(folder, longAgo, longAgo);
		}

		await runBackup(w.db, w.config, noon('2026-12-19'));

		expect(readdirSync(w.backupDir).sort()).toEqual([...foreign, '2026-12-19'].sort());
	});

	it('reports a failed clearing up as such, leaves the backup in place and returns it', async () => {
		if (process.getuid?.() === 0) return;
		seed(w.db);
		for (let index = 1; index <= 14; index += 1) {
			mkdirSync(join(w.backupDir, `2026-11-${String(index).padStart(2, '0')}`), { recursive: true });
		}
		// The oldest cannot be deleted because its subfolder is not writable.
		const oldest = join(w.backupDir, '2026-11-01');
		mkdirSync(join(oldest, 'inside'));
		writeFileSync(join(oldest, 'inside', 'file'), 'x');
		chmodSync(join(oldest, 'inside'), 0o500);
		const log = { error: vi.fn() };
		try {
			const folder = await runBackup(w.db, w.config, noon('2026-12-19'), { log });

			expect(folder).toBe(join(w.backupDir, '2026-12-19'));
			expect(count(open(folder), 'games')).toBe(3);
			expect(log.error).toHaveBeenCalledTimes(1);
			const line = String(log.error.mock.calls[0][0]);
			expect(line).toMatch(/clearing away old backups failed/);
			expect(line).toContain('EACCES');
			expect(line).not.toContain('2026-11-01');
			expect(existsSync(oldest)).toBe(true);
		} finally {
			chmodSync(join(oldest, 'inside'), 0o700);
		}
	});

	it('flushes database, pictures and folders to disk before the backup gets its name', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-large.webp': 'picture', '1/a-small.webp': 'picture' });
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
			join(work, 'images/1/a-large.webp'),
			join(work, 'images/1/a-small.webp'),
			join(work, 'images/1'),
			join(work, 'images'),
			work
		]) {
			expect(before, path).toContain(path);
		}
		// After that also the folder that holds the renaming.
		expect(events.slice(place + 1)).toContain(`sync ${w.backupDir}`);
	});

	it('also succeeds if the file system cannot flush a folder to disk', async () => {
		// Some file systems (network drives, some bind mounts) refuse fsync on a folder. That is no reason to
		// throw the backup away; files, on the other hand, have to be flushable.
		seed(w.db);
		writeImages(w.dataDir, { '1/a-large.webp': 'picture' });
		const realOpen = fsp.open.bind(fsp);
		const folders: string[] = [];
		const spy = vi.spyOn(fsp, 'open').mockImplementation(async (path, ...rest) => {
			const handle = await realOpen(path, ...rest);
			if (statSync(String(path)).isDirectory()) {
				handle.sync = async () => {
					folders.push(String(path));
					throw Object.assign(new Error('Folder'), { code: 'EINVAL' });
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
		expect(readFileSync(join(folder, 'images/1/a-large.webp'), 'utf8')).toBe('picture');
		expect(count(open(folder), 'games')).toBe(3);
		expect(readdirSync(w.backupDir)).toEqual(['2026-12-19']);
	});

	it('fails, however, if a file cannot be flushed to disk', async () => {
		seed(w.db);
		writeImages(w.dataDir, { '1/a-large.webp': 'picture' });
		const realOpen = fsp.open.bind(fsp);
		const spy = vi.spyOn(fsp, 'open').mockImplementation(async (path, ...rest) => {
			const handle = await realOpen(path, ...rest);
			if (String(path).endsWith('a-large.webp') && statSync(String(path)).isFile()) {
				handle.sync = async () => {
					throw Object.assign(new Error('Disk'), { code: 'EIO' });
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

	it('backs up nothing if BACKUP_DIR lies in DATA_DIR/images', async () => {
		seed(w.db);
		writeImages(w.dataDir, { 'a.webp': 'a' });
		const inside = { dataDir: w.dataDir, backupDir: join(w.dataDir, 'images', 'backup') };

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

	it('reports nothing if BACKUP_DIR can be created or is already writable', async () => {
		expect(await checkBackupDir(w.config)).toBeNull();
		expect(statSync(w.backupDir).isDirectory()).toBe(true);
		expect(await checkBackupDir(w.config)).toBeNull();
	});

	it('reports BACKUP_DIR in DATA_DIR/images, even through a link', async () => {
		mkdirSync(join(w.dataDir, 'images'));
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images') })).toBe('inside-images');
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images', 'a', 'b') })).toBe(
			'inside-images'
		);
		// A link to the picture folder counts, too.
		symlinkSync(join(w.dataDir, 'images'), join(w.root, 'link'));
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.root, 'link', 'new') })).toBe(
			'inside-images'
		);
		// The default lies in DATA_DIR, but not in the pictures.
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'backup') })).toBeNull();
		expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.dataDir, 'images-old') })).toBeNull();
	});

	it('reports a BACKUP_DIR that cannot be written to', async () => {
		if (process.getuid?.() === 0) return;
		mkdirSync(w.backupDir);
		chmodSync(w.backupDir, 0o500);
		try {
			expect(await checkBackupDir(w.config)).toBe('not-writable');
			expect(await checkBackupDir({ dataDir: w.dataDir, backupDir: join(w.backupDir, 'below') })).toBe(
				'not-writable'
			);
		} finally {
			chmodSync(w.backupDir, 0o700);
		}
	});
});

import { randomBytes } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import { access, copyFile, lstat, mkdir, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { todayInBerlin } from '#lib/shared/dates.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

/** This many backups are kept; older ones are deleted. */
export const KEEP_BACKUPS = 14;

/**
 * Work folder of this process. Only when it is finished does it get the name of the day. The name is new
 * for each process: a process that crashes leaves its folder behind, and the next one sees from the name
 * that it is not its own and clears it away after a day (`recover`).
 */
export const WORK_FOLDER = `.in-progress-${randomBytes(4).toString('hex')}`;
/**
 * All work folders of the app, including a plain `.in-progress` without a suffix. The app clears away only
 * names of exactly this form; anything else with the same beginning was put there by someone else.
 */
const WORK_FOLDER_NAME = /^\.in-progress(-[0-9a-f]{8})?$/;
/** Someone else's work folder has to be this old to count as the remains of a crash. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
/** Temporary files of an upload (src/lib/server/images.ts); they belong in no backup. */
const TEMPORARY_FILE = /^\.tmp-/;
/** The backup of the day while its successor moves into its place: `.replaced-YYYY-MM-DD`. */
const REPLACED = '.replaced-';

export type BackupConfig = Pick<Config, 'dataDir' | 'backupDir'>;

/** Errors the app itself detects; `name` appears in the log. */
class BackupError extends Error {
	constructor(name: string, message: string) {
		super(message);
		this.name = name;
	}
}

/** A folder name `YYYY-MM-DD` that is a real calendar day. Only those count as backups. */
function isBackupDay(name: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return false;
	const date = new Date(`${name}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(name);
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

/** Name and, if present, code of an error. Never the message: it can contain paths, names or notes. */
export function errorName(error: unknown): string {
	const name = error instanceof Error ? error.name : 'Unknown';
	const code = (error as NodeJS.ErrnoException)?.code;
	return code ? `${name} ${code}` : name;
}

/** Flushes a file to disk so that nothing is missing after a crash. If that fails, the run fails. */
async function syncPath(path: string): Promise<void> {
	const handle = await open(path, 'r');
	try {
		await handle.sync();
	} finally {
		await handle.close();
	}
}

/**
 * Flushes a folder (its entries) to disk as well. Not every file system can do that: network drives and
 * some bind mounts refuse `fsync` on a folder, and on Windows a folder cannot be opened at all. That is no
 * reason to throw away a finished backup; it is an extra safeguard.
 */
async function syncFolder(path: string): Promise<void> {
	try {
		await syncPath(path);
	} catch {
		// The file system makes no promise; that is not a failure of the backup.
	}
}

async function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false
	);
}

/** The backups in `dir`, newest first. A folder that does not exist yet has none. */
export async function listBackups(dir: string): Promise<string[]> {
	try {
		const entries = await readdir(dir, { withFileTypes: true });
		return entries
			.filter((entry) => entry.isDirectory() && isBackupDay(entry.name))
			.map((entry) => entry.name)
			.sort()
			.reverse();
	} catch (error) {
		if (missing(error)) return [];
		throw error;
	}
}

/** The path with links resolved as far as it already exists; the rest stays as it is. */
async function realPath(path: string): Promise<string> {
	const absolute = resolve(path);
	try {
		return await realpath(absolute);
	} catch {
		const parent = dirname(absolute);
		return parent === absolute ? absolute : join(await realPath(parent), basename(absolute));
	}
}

async function isInside(path: string, folder: string): Promise<boolean> {
	const from = relative(await realPath(folder), await realPath(path));
	return from === '' || (!from.startsWith('..') && !isAbsolute(from));
}

/**
 * Checks `BACKUP_DIR` at start-up. `inside-images`: the folder would lie in the pictures it is meant to
 * back up; that could never work. `not-writable`: nothing can be written into it. If the folder is
 * missing, it is created.
 */
export async function checkBackupDir(
	config: BackupConfig
): Promise<'inside-images' | 'not-writable' | null> {
	if (await isInside(config.backupDir, join(config.dataDir, 'images'))) return 'inside-images';
	try {
		await mkdir(config.backupDir, { recursive: true, mode: 0o700 });
		await access(config.backupDir, constants.W_OK);
		return null;
	} catch {
		return 'not-writable';
	}
}

/**
 * Turns the copy of the database into the backup: a single file without sessions. Their hashes do not
 * belong in a backup, and `VACUUM` also overwrites the free pages in which remains of them would
 * otherwise be left. The copy has to pass its check, otherwise the backup is worthless.
 */
function prepareCopy(file: string): void {
	const copy = new BetterSqlite3(file);
	try {
		copy.pragma('journal_mode = DELETE');
		copy.prepare('DELETE FROM sessions').run();
		copy.exec('VACUUM');
		if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
			throw new BackupError('BackupNotReadable', 'The copy of the database is damaged.');
		}
	} finally {
		copy.close();
	}
}

/**
 * Copies the pictures and flushes them to disk. If the folder is missing, there are none yet. Temporary
 * files of an upload are left out. A picture that disappears between listing and copying was deleted and
 * no longer belongs. Anything that is neither a file nor a folder (link, special file) could not be backed
 * up and would silently be missing: that stops the run, without giving a name. Any other error stops it
 * as well.
 */
async function copyImages(from: string, to: string): Promise<void> {
	await mkdir(to);
	let entries: Dirent[];
	try {
		entries = await readdir(from, { withFileTypes: true });
	} catch (error) {
		if (!missing(error)) throw error;
		entries = [];
	}
	for (const entry of entries) {
		const source = join(from, entry.name);
		const target = join(to, entry.name);
		if (entry.isDirectory()) {
			await copyImages(source, target);
		} else if (entry.isFile()) {
			if (TEMPORARY_FILE.test(entry.name)) continue;
			const copied = await copyFile(source, target).then(
				() => true,
				(error) => {
					if (!missing(error)) throw error;
					return false;
				}
			);
			if (copied) await syncPath(target);
		} else {
			throw new BackupError(
				'BackupUnsupportedEntry',
				'DATA_DIR/images contains a link or a special file. The backup copies only files and folders and would otherwise leave it out silently.'
			);
		}
	}
	await syncFolder(to);
}

/** Moves the finished work folder to the place of the day. An older backup gives way only now. */
async function putInPlace(building: string, target: string, replaced: string): Promise<void> {
	const replacing = await exists(target);
	if (replacing) await rename(target, replaced);
	try {
		await rename(building, target);
	} catch (error) {
		if (replacing) await rename(replaced, target);
		throw error;
	}
	// The renaming itself should survive a crash, too.
	await syncFolder(dirname(target));
	if (replacing) await rm(replaced, { recursive: true, force: true });
}

/**
 * Clears away the remains of interrupted runs: its own work folder, work folders of other processes that
 * are older than a day (younger ones belong to a run that is still working), and a backup that was just
 * being replaced. If its successor is missing, it goes back to its place.
 */
async function recover(backupDir: string): Promise<void> {
	await rm(join(backupDir, WORK_FOLDER), { recursive: true, force: true });
	for (const name of await readdir(backupDir)) {
		const path = join(backupDir, name);
		if (WORK_FOLDER_NAME.test(name)) {
			const { mtimeMs } = await lstat(path).catch(() => ({ mtimeMs: Date.now() }));
			if (Date.now() - mtimeMs > STALE_AFTER_MS) await rm(path, { recursive: true, force: true });
		} else if (name.startsWith(REPLACED) && isBackupDay(name.slice(REPLACED.length))) {
			const day = join(backupDir, name.slice(REPLACED.length));
			if (await exists(day)) await rm(path, { recursive: true, force: true });
			else await rename(path, day);
		}
	}
}

/** Deletes the oldest backups beyond `KEEP_BACKUPS`, never `current` and never anything else. */
async function prune(backupDir: string, current: string): Promise<void> {
	const days = await listBackups(backupDir);
	const keep = new Set([...days.slice(0, KEEP_BACKUPS), current]);
	for (const day of days) {
		if (!keep.has(day)) await rm(join(backupDir, day), { recursive: true });
	}
}

export interface BackupOptions {
	/** Where messages go that do not make the run fail. Default: the console. */
	log?: { error(line: string): void };
}

async function backUp(db: Database, config: BackupConfig, now: Date, options: BackupOptions): Promise<string> {
	const backupDir = resolve(config.backupDir);
	const images = join(resolve(config.dataDir), 'images');
	if (await isInside(backupDir, images)) {
		throw new BackupError('BackupDirInsideImages', 'BACKUP_DIR lies in DATA_DIR/images.');
	}

	const day = todayInBerlin(now);
	const target = join(backupDir, day);
	const building = join(backupDir, WORK_FOLDER);
	await mkdir(backupDir, { recursive: true, mode: 0o700 });
	await recover(backupDir);

	try {
		await mkdir(building, { mode: 0o700 });
		await db.backup(join(building, 'app.db'));
		prepareCopy(join(building, 'app.db'));
		// After the database: every picture it refers to and that exists now is included.
		await copyImages(images, join(building, 'images'));
		await syncPath(join(building, 'app.db'));
		await syncFolder(building);
		await putInPlace(building, target, join(backupDir, `${REPLACED}${day}`));
	} catch (error) {
		await rm(building, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
	// The backup stands. If only the clearing up fails, it is finished all the same and is not repeated;
	// the next run clears up along with its own.
	try {
		await prune(backupDir, day);
	} catch (error) {
		(options.log ?? console).error(
			`Backup: clearing away old backups failed: ${errorName(error)}. The new backup is finished; the next run clears up again.`
		);
	}
	return target;
}

/** Runs into the same folder, one after the other. */
const queue = new Map<string, Promise<unknown>>();

/**
 * Backs up database and pictures to `<BACKUP_DIR>/<day in Berlin>` and returns that folder. The backup is
 * made in a work folder and gets its name only when it is finished; an older one of the same day gives way
 * only then. After that the last `KEEP_BACKUPS` remain; if only this clearing up fails, a message goes to
 * `options.log`, and the run counts as successful. If the run fails, nothing is deleted or replaced. There
 * is always only one run per folder and process; several instances of the app must not use the same
 * `BACKUP_DIR`.
 */
export function runBackup(
	db: Database,
	config: BackupConfig,
	now: Date,
	options: BackupOptions = {}
): Promise<string> {
	const key = resolve(config.backupDir);
	const run = (queue.get(key) ?? Promise.resolve())
		.catch(() => {})
		.then(() => backUp(db, config, now, options));
	queue.set(key, run);
	return run.finally(() => {
		if (queue.get(key) === run) queue.delete(key);
	});
}

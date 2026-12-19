// Restores a backup: `npm run restore -- <backup folder>`. The app has to be stopped meanwhile. A plain
// Node script without code of the app, so that it also runs in the container: it needs only
// `better-sqlite3` and the folder `migrations/` (for the version of the database).
//
// The target is DATA_DIR. If it already holds data (app.db or pictures), the script stops, because it
// never overwrites anything. It first copies into a work folder inside the target and checks everything
// there; only then, after a second check of the target, do pictures and database move into place.
import {
	closeSync,
	copyFileSync,
	existsSync,
	fsyncSync,
	linkSync,
	mkdirSync,
	openSync,
	readdirSync,
	realpathSync,
	readSync,
	renameSync,
	rmSync,
	rmdirSync,
	statSync,
	writeSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

/** An error meant for the person who called the script: its message is printed. */
export class Failure extends Error {}

export interface Restored {
	games: number;
	plays: number;
	images: number;
}

/** For tests only: a chance to change what is in the target while the restore is running. */
export interface RestoreOptions {
	/** After copying and checking, before the second check of the target. */
	beforePlace?: () => void;
	/** After the second check, immediately before renaming. */
	afterCheck?: () => void;
	/** After pictures and database are in place. */
	afterPlace?: () => void;
}

const WORK = '.restoring';
/** Temporary files of an upload (src/lib/server/images.ts); they belong in no backup. */
const TEMPORARY_FILE = /^\.tmp-/;

/** The highest version the app knows: the largest number under `migrations/`. */
function knownVersion(): number {
	const folder = fileURLToPath(new URL('../migrations/', import.meta.url));
	if (!existsSync(folder)) throw new Failure('The folder migrations/ is missing; the script needs it to tell the version of the app.');
	const numbers = readdirSync(folder)
		.map((name) => /^(\d+)_.*\.sql$/.exec(name)?.[1])
		.filter((number) => number !== undefined)
		.map(Number);
	if (numbers.length === 0) throw new Failure('The folder migrations/ contains no migration.');
	return Math.max(...numbers);
}

/** What is already in the target and makes it unusable, or `null`. The folder `backup/` does not count. */
function existingData(dataDir: string): string | null {
	for (const name of ['app.db', 'app.db-wal', 'app.db-shm', 'app.db-journal']) {
		if (existsSync(join(dataDir, name))) return name;
	}
	const images = join(dataDir, 'images');
	if (existsSync(images) && (!statSync(images).isDirectory() || readdirSync(images).length > 0)) return 'images';
	return null;
}

function refuseExisting(target: string, present: string): never {
	throw new Failure(
		`The target ${target} already contains data (${present}). The script overwrites nothing. Empty the folder first or choose another DATA_DIR; the data there stays untouched.`
	);
}

/**
 * A backup made by the app is a single file. If there is a non-empty app.db-wal or app.db-journal next to
 * app.db, the backup was not made by the app or was copied incompletely; the changes in that file would
 * silently be missing after the restore.
 */
function refuseUnfinished(source: string): void {
	const help: Record<string, string> = {
		'app.db-wal': `Open the database once with sqlite3 (sqlite3 ${join(source, 'app.db')} "PRAGMA wal_checkpoint(TRUNCATE)") so that the changes end up in app.db`,
		'app.db-journal': `Open the database once with sqlite3 (sqlite3 ${join(source, 'app.db')} "SELECT 1") so that SQLite rolls back the incomplete change`
	};
	for (const name of Object.keys(help)) {
		const file = join(source, name);
		if (existsSync(file) && statSync(file).size > 0) {
			throw new Failure(
				`There is a non-empty file ${name} next to app.db. It holds changes that are not in app.db; a backup made by the app never contains such a file. ${help[name]}, or delete ${name} if you do not need the changes. Then start the restore again.`
			);
		}
	}
}

/** Flushes a file to disk so that nothing is missing after a crash. If that fails, everything fails. */
function syncPath(path: string): void {
	const fd = openSync(path, 'r');
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

/**
 * Flushes a folder (its entries) to disk as well. Not every file system can do that (network drives and
 * some bind mounts refuse `fsync` on a folder); that is no reason to stop, least of all when everything is
 * in place. It is an extra safeguard against crashes.
 */
function syncFolder(path: string): void {
	try {
		syncPath(path);
	} catch {
		// The file system makes no promise; that is not a failure of the restore.
	}
}

/** Errors of a link that say: this file system has no hard links (or not here). */
const NO_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK']);

/**
 * Creates a new file `to` with the content of `from` and never overwrites an existing one: `wx` fails
 * with `EEXIST` if `to` already exists. If the copy breaks off, the half-written file is removed again; it
 * is certainly our own, because only creating it with `wx` brought it about.
 */
function copyNew(from: string, to: string): void {
	const input = openSync(from, 'r');
	try {
		const output = openSync(to, 'wx');
		let complete = false;
		try {
			const chunk = Buffer.alloc(1024 * 1024);
			for (let read = readSync(input, chunk, 0, chunk.length, null); read > 0; read = readSync(input, chunk, 0, chunk.length, null)) {
				for (let written = 0; written < read; ) written += writeSync(output, chunk, written, read - written);
			}
			fsyncSync(output);
			closeSync(output);
			complete = true;
		} finally {
			if (!complete) {
				try {
					closeSync(output);
				} catch {
					// Already closed or impossible to close; the half-written file has to go anyway.
				}
				rmSync(to, { force: true });
			}
		}
	} finally {
		closeSync(input);
	}
}

/**
 * Moves `from` into place as `to` without ever overwriting anything. It uses a hard link, or, where the
 * file system has none (FAT, some network drives), a new file with the same content.
 */
function placeNew(from: string, to: string, target: string): void {
	try {
		linkSync(from, to);
		return;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === 'EEXIST') refuseExisting(target, 'app.db');
		if (!code || !NO_LINKS.has(code)) throw error;
	}
	try {
		copyNew(from, to);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') refuseExisting(target, 'app.db');
		throw error;
	}
}

/**
 * Copies the folder with its subfolders to disk and counts the pictures. Every picture has two files,
 * `…-large.webp` and `…-small.webp` (src/lib/server/images.ts); it is counted once, leaving out the small
 * one. Temporary files of an upload are left out. Anything that is neither a file nor a folder stops the
 * restore, without giving a name.
 */
function copyTree(from: string, to: string): number {
	mkdirSync(to);
	let images = 0;
	for (const entry of readdirSync(from, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			images += copyTree(join(from, entry.name), join(to, entry.name));
		} else if (entry.isFile()) {
			if (TEMPORARY_FILE.test(entry.name)) continue;
			copyFileSync(join(from, entry.name), join(to, entry.name));
			syncPath(join(to, entry.name));
			if (!entry.name.endsWith('-small.webp')) images += 1;
		} else {
			throw new Failure(
				'images/ in the backup contains a link or a special file. The script copies only files and folders and would otherwise leave it out silently. Remove it from the backup and start the restore again.'
			);
		}
	}
	syncFolder(to);
	return images;
}

/** Checks the copied database and returns the number of games and plays. */
function inspect(file: string, newest: number): { games: number; plays: number } {
	let db;
	try {
		db = new Database(file, { readonly: true, fileMustExist: true });
	} catch {
		throw new Failure('The database in the backup cannot be opened: it is damaged or not a database.');
	}
	try {
		let check;
		try {
			check = db.pragma('integrity_check', { simple: true });
		} catch {
			check = 'failed';
		}
		if (check !== 'ok') throw new Failure('The database in the backup is damaged (the integrity_check fails).');
		const version = db.pragma('user_version', { simple: true }) as number;
		if (version > newest) {
			throw new Failure(
				`The backup was made by a newer version of the app (database version ${version}, this app knows ${newest}). Restore it with the newer version.`
			);
		}
		try {
			const count = (table: string) => Number(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get());
			return { games: count('games'), plays: count('plays') };
		} catch {
			throw new Failure('The file is not a database of this app: the tables for games and plays are missing.');
		}
	} finally {
		db.close();
	}
}

/** Restores the backup `sourceArg` into `dataDirArg` and returns the counts; throws `Failure` if it cannot be done. */
export function restore(sourceArg: string, dataDirArg: string, options: RestoreOptions = {}): Restored {
	const source = resolve(sourceArg);
	if (!existsSync(source) || !statSync(source).isDirectory()) throw new Failure(`The folder ${source} does not exist.`);
	if (!existsSync(join(source, 'app.db'))) throw new Failure(`There is no app.db in ${source}; this is not a backup.`);
	refuseUnfinished(source);
	const newest = knownVersion();

	const target = resolve(dataDirArg);
	const present = existingData(target);
	if (present) refuseExisting(target, present);

	mkdirSync(target, { recursive: true });
	const work = join(target, WORK);
	rmSync(work, { recursive: true, force: true });
	mkdirSync(work);
	let imagesInPlace = false;
	let placed = false;
	const hadImagesFolder = existsSync(join(target, 'images'));
	try {
		copyFileSync(join(source, 'app.db'), join(work, 'app.db'));
		syncPath(join(work, 'app.db'));
		const images = existsSync(join(source, 'images')) ? copyTree(join(source, 'images'), join(work, 'images')) : 0;
		if (!existsSync(join(work, 'images'))) mkdirSync(join(work, 'images'));
		const { games, plays } = inspect(join(work, 'app.db'), newest);
		syncFolder(work);

		// Something may have appeared in the target since the first check: look again immediately before renaming.
		options.beforePlace?.();
		const now = existingData(target);
		if (now) refuseExisting(target, now);
		options.afterCheck?.();

		// An empty images/ in the target gives way (a filled one makes `rmdirSync` fail). The database moves into
		// place through a link: unlike renaming, that never overwrites.
		if (existsSync(join(target, 'images'))) rmdirSync(join(target, 'images'));
		renameSync(join(work, 'images'), join(target, 'images'));
		imagesInPlace = true;
		placeNew(join(work, 'app.db'), join(target, 'app.db'), target);
		// From here on everything is there. Whatever goes wrong now takes nothing away again: the pictures belong
		// to this database, and without them a finished restore would be only half of one.
		placed = true;
		syncFolder(target);
		options.afterPlace?.();
		return { games, plays, images };
	} catch (error) {
		// If only part of it is in place, it is removed again: the target was empty and should stay so.
		if (imagesInPlace && !placed) {
			rmSync(join(target, 'images'), { recursive: true, force: true });
			if (hadImagesFolder) mkdirSync(join(target, 'images'));
		}
		throw error;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

const plural = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

function main(args: string[]): void {
	try {
		if (args.length !== 1) throw new Failure('Usage: npm run restore -- <folder>. The folder is a backup with app.db, for example /backup/2026-12-19.');
		const dataDir = process.env.DATA_DIR?.trim();
		if (!dataDir) throw new Failure('DATA_DIR is not set. It names the folder that the data goes into.');
		const { games, plays, images } = restore(args[0], dataDir);
		console.log(
			`Restored from ${resolve(args[0])} to ${resolve(dataDir)}: ${plural(games, 'game', 'games')}, ${plural(plays, 'play', 'plays')}, ${plural(images, 'picture', 'pictures')}.\nYou can start the app again now.`
		);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		console.error(
			error instanceof Failure
				? `Error: ${error.message}`
				: `Error: The restore failed (${(error as Error).name}${code ? ` ${code}` : ''}).`
		);
		process.exitCode = 1;
	}
}

// Started as a script, not loaded by a test.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	main(process.argv.slice(2));
}

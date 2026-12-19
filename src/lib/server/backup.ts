import { constants } from 'node:fs';
import { access, copyFile, mkdir, readdir, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { todayInBerlin } from '#lib/games/dates.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

/** So viele Sicherungen bleiben; die älteren werden gelöscht. */
export const KEEP_BACKUPS = 14;

/** Arbeitsordner eines laufenden Laufs. Erst wenn er fertig ist, bekommt er den Namen des Tages. */
const BUILDING = '.in-arbeit';
/** Die Sicherung des Tages, solange ihre Nachfolgerin an ihren Platz rückt: `.ersetzt-JJJJ-MM-TT`. */
const REPLACED = '.ersetzt-';

export type BackupConfig = Pick<Config, 'dataDir' | 'backupDir'>;

/** Fehler, die die App selbst erkennt; `name` steht im Protokoll. */
class BackupError extends Error {
	constructor(name: string, message: string) {
		super(message);
		this.name = name;
	}
}

/** Ein Ordnername `JJJJ-MM-TT`, der ein wirklicher Kalendertag ist. Nur solche gelten als Sicherung. */
function isBackupDay(name: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return false;
	const date = new Date(`${name}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(name);
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

async function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false
	);
}

/** Die Sicherungen in `dir`, die neueste zuerst. Ein Ordner, der noch fehlt, hat keine. */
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

/** Der Pfad mit aufgelösten Verweisen, soweit er schon besteht; der Rest bleibt, wie er ist. */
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
 * Prüft `BACKUP_DIR` beim Start. `inside-images`: Der Ordner läge in den Bildern, die er sichern
 * soll; das ginge nie gut. `not-writable`: Es lässt sich nichts hineinschreiben. Fehlt der Ordner,
 * wird er angelegt.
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
 * Macht die Kopie der Datenbank zur Sicherung: eine einzige Datei ohne Sitzungen. Deren Hashes
 * gehören nicht in eine Sicherung, und `VACUUM` überschreibt auch die freien Seiten, in denen sie
 * sonst als Rest stünden. Die Kopie muss sich prüfen lassen, sonst ist die Sicherung wertlos.
 */
function prepareCopy(file: string): void {
	const copy = new BetterSqlite3(file);
	try {
		copy.pragma('journal_mode = DELETE');
		copy.prepare('DELETE FROM sessions').run();
		copy.exec('VACUUM');
		if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
			throw new BackupError('BackupNotReadable', 'Die Kopie der Datenbank ist beschädigt.');
		}
	} finally {
		copy.close();
	}
}

/**
 * Kopiert die Bilder. Fehlt der Ordner, gibt es noch keine. Ein Bild, das zwischen Auflisten und
 * Kopieren verschwindet, wurde gelöscht und gehört nicht mehr dazu; jeder andere Fehler bricht ab.
 */
async function copyImages(from: string, to: string): Promise<void> {
	await mkdir(to);
	let entries;
	try {
		entries = await readdir(from, { withFileTypes: true });
	} catch (error) {
		if (missing(error)) return;
		throw error;
	}
	for (const entry of entries) {
		const source = join(from, entry.name);
		const target = join(to, entry.name);
		if (entry.isDirectory()) {
			await copyImages(source, target);
		} else if (entry.isFile()) {
			await copyFile(source, target).catch((error) => {
				if (!missing(error)) throw error;
			});
		}
	}
}

/** Bringt den fertigen Arbeitsordner an den Platz des Tages. Eine ältere Sicherung weicht erst jetzt. */
async function putInPlace(building: string, target: string, replaced: string): Promise<void> {
	const replacing = await exists(target);
	if (replacing) await rename(target, replaced);
	try {
		await rename(building, target);
	} catch (error) {
		if (replacing) await rename(replaced, target);
		throw error;
	}
	if (replacing) await rm(replaced, { recursive: true, force: true });
}

/**
 * Räumt Reste eines abgebrochenen Laufs auf: den Arbeitsordner, und eine Sicherung, die gerade
 * ersetzt wurde. Fehlt deren Nachfolgerin, kommt sie an ihren Platz zurück.
 */
async function recover(backupDir: string): Promise<void> {
	await rm(join(backupDir, BUILDING), { recursive: true, force: true });
	for (const name of await readdir(backupDir)) {
		if (!name.startsWith(REPLACED) || !isBackupDay(name.slice(REPLACED.length))) continue;
		const day = join(backupDir, name.slice(REPLACED.length));
		if (await exists(day)) await rm(join(backupDir, name), { recursive: true, force: true });
		else await rename(join(backupDir, name), day);
	}
}

/** Löscht die ältesten Sicherungen über `KEEP_BACKUPS` hinaus, nie `current` und nie etwas anderes. */
async function prune(backupDir: string, current: string): Promise<void> {
	const days = await listBackups(backupDir);
	const keep = new Set([...days.slice(0, KEEP_BACKUPS), current]);
	for (const day of days) {
		if (!keep.has(day)) await rm(join(backupDir, day), { recursive: true });
	}
}

async function backUp(db: Database, config: BackupConfig, now: Date): Promise<string> {
	const backupDir = resolve(config.backupDir);
	const images = join(resolve(config.dataDir), 'images');
	if (await isInside(backupDir, images)) {
		throw new BackupError('BackupDirInsideImages', 'BACKUP_DIR liegt in DATA_DIR/images.');
	}

	const day = todayInBerlin(now);
	const target = join(backupDir, day);
	const building = join(backupDir, BUILDING);
	await mkdir(backupDir, { recursive: true, mode: 0o700 });
	await recover(backupDir);

	try {
		await mkdir(building, { mode: 0o700 });
		await db.backup(join(building, 'app.db'));
		prepareCopy(join(building, 'app.db'));
		// Nach der Datenbank: Jedes Bild, auf das sie verweist und das jetzt existiert, ist dabei.
		await copyImages(images, join(building, 'images'));
		await putInPlace(building, target, join(backupDir, `${REPLACED}${day}`));
	} catch (error) {
		await rm(building, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
	await prune(backupDir, day);
	return target;
}

/** Läufe in denselben Ordner, einer nach dem anderen. */
const queue = new Map<string, Promise<unknown>>();

/**
 * Sichert Datenbank und Bilder nach `<BACKUP_DIR>/<Tag in Berlin>` und liefert diesen Ordner. Die
 * Sicherung entsteht in einem Arbeitsordner und bekommt ihren Namen erst, wenn sie fertig ist; eine
 * ältere desselben Tages weicht erst dann. Danach bleiben die letzten `KEEP_BACKUPS`. Scheitert der
 * Lauf, ist nichts gelöscht oder ersetzt. Es läuft immer nur ein Lauf je Ordner.
 */
export function runBackup(db: Database, config: BackupConfig, now: Date): Promise<string> {
	const key = resolve(config.backupDir);
	const run = (queue.get(key) ?? Promise.resolve())
		.catch(() => {})
		.then(() => backUp(db, config, now));
	queue.set(key, run);
	return run.finally(() => {
		if (queue.get(key) === run) queue.delete(key);
	});
}

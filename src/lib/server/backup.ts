import { randomBytes } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import { access, copyFile, lstat, mkdir, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { todayInBerlin } from '#lib/games/dates.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';

/** So viele Sicherungen bleiben; die älteren werden gelöscht. */
export const KEEP_BACKUPS = 14;

/**
 * Arbeitsordner dieses Prozesses. Erst wenn er fertig ist, bekommt er den Namen des Tages. Der Name
 * ist je Prozess neu: Ein Prozess, der abstürzt, hinterlässt seinen, und der nächste erkennt ihn daran
 * nicht als eigenen, sondern räumt ihn nach einem Tag ab (`recover`).
 */
export const WORK_FOLDER = `.in-arbeit-${randomBytes(4).toString('hex')}`;
/**
 * Alle Arbeitsordner der App, auch der namenlose `.in-arbeit` aus früheren Fassungen. Nur Namen genau
 * dieser Form räumt die App ab; etwas anderes mit demselben Anfang hat jemand selbst abgelegt.
 */
const WORK_FOLDER_NAME = /^\.in-arbeit(-[0-9a-f]{8})?$/;
/** So alt muss ein fremder Arbeitsordner sein, damit er als Rest eines Absturzes gilt. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
/** Vorläufige Dateien eines Uploads (src/lib/server/images.ts); sie gehören in keine Sicherung. */
const TEMPORARY_FILE = /^\.tmp-/;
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

/** Name und, falls vorhanden, Code eines Fehlers. Nie die Meldung: Darin können Pfade, Namen oder Notizen stehen. */
export function errorName(error: unknown): string {
	const name = error instanceof Error ? error.name : 'Unbekannt';
	const code = (error as NodeJS.ErrnoException)?.code;
	return code ? `${name} ${code}` : name;
}

/** Schreibt eine Datei auf den Datenträger, damit nach einem Absturz nichts fehlt. Scheitert das, scheitert der Lauf. */
async function syncPath(path: string): Promise<void> {
	const handle = await open(path, 'r');
	try {
		await handle.sync();
	} finally {
		await handle.close();
	}
}

/**
 * Schreibt auch einen Ordner (seine Einträge) auf den Datenträger. Nicht jedes Dateisystem kennt das:
 * Netzlaufwerke und manche Bind-Mounts lehnen `fsync` auf einem Ordner ab, und unter Windows lässt er sich
 * gar nicht öffnen. Das ist kein Grund, eine fertige Sicherung zu verwerfen; es ist eine Zusatzsicherung.
 */
async function syncFolder(path: string): Promise<void> {
	try {
		await syncPath(path);
	} catch {
		// Keine Zusage des Dateisystems, kein Fehler der Sicherung.
	}
}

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
 * Kopiert die Bilder und schreibt sie auf den Datenträger. Fehlt der Ordner, gibt es noch keine.
 * Vorläufige Dateien eines Uploads bleiben draußen. Ein Bild, das zwischen Auflisten und Kopieren
 * verschwindet, wurde gelöscht und gehört nicht mehr dazu. Alles, was weder Datei noch Ordner ist
 * (Verweis, Sonderdatei), ließe sich nicht sichern und würde stillschweigend fehlen: Das bricht ab,
 * ohne einen Namen zu nennen. Jeder andere Fehler bricht ebenfalls ab.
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
				'In DATA_DIR/images liegt ein Verweis oder eine Sonderdatei. Die Sicherung kopiert nur Dateien und Ordner und würde sie sonst stillschweigend weglassen.'
			);
		}
	}
	await syncFolder(to);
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
	// Auch die Umbenennung selbst soll einen Absturz überstehen.
	await syncFolder(dirname(target));
	if (replacing) await rm(replaced, { recursive: true, force: true });
}

/**
 * Räumt Reste abgebrochener Läufe auf: den eigenen Arbeitsordner, Arbeitsordner anderer Prozesse, die
 * älter als einen Tag sind (jüngere gehören einem Lauf, der gerade arbeitet), und eine Sicherung, die
 * gerade ersetzt wurde. Fehlt deren Nachfolgerin, kommt sie an ihren Platz zurück.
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

/** Löscht die ältesten Sicherungen über `KEEP_BACKUPS` hinaus, nie `current` und nie etwas anderes. */
async function prune(backupDir: string, current: string): Promise<void> {
	const days = await listBackups(backupDir);
	const keep = new Set([...days.slice(0, KEEP_BACKUPS), current]);
	for (const day of days) {
		if (!keep.has(day)) await rm(join(backupDir, day), { recursive: true });
	}
}

export interface BackupOptions {
	/** Wohin Meldungen gehen, die den Lauf nicht scheitern lassen. Standard: die Konsole. */
	log?: { error(line: string): void };
}

async function backUp(db: Database, config: BackupConfig, now: Date, options: BackupOptions): Promise<string> {
	const backupDir = resolve(config.backupDir);
	const images = join(resolve(config.dataDir), 'images');
	if (await isInside(backupDir, images)) {
		throw new BackupError('BackupDirInsideImages', 'BACKUP_DIR liegt in DATA_DIR/images.');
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
		// Nach der Datenbank: Jedes Bild, auf das sie verweist und das jetzt existiert, ist dabei.
		await copyImages(images, join(building, 'images'));
		await syncPath(join(building, 'app.db'));
		await syncFolder(building);
		await putInPlace(building, target, join(backupDir, `${REPLACED}${day}`));
	} catch (error) {
		await rm(building, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
	// Die Sicherung steht. Scheitert nur das Aufräumen, ist sie trotzdem fertig und wird nicht wiederholt;
	// der nächste Lauf räumt dann mit auf.
	try {
		await prune(backupDir, day);
	} catch (error) {
		(options.log ?? console).error(
			`Sicherung: Das Aufräumen alter Sicherungen ist fehlgeschlagen: ${errorName(error)}. Die neue Sicherung ist fertig; das Aufräumen kommt beim nächsten Lauf wieder dran.`
		);
	}
	return target;
}

/** Läufe in denselben Ordner, einer nach dem anderen. */
const queue = new Map<string, Promise<unknown>>();

/**
 * Sichert Datenbank und Bilder nach `<BACKUP_DIR>/<Tag in Berlin>` und liefert diesen Ordner. Die
 * Sicherung entsteht in einem Arbeitsordner und bekommt ihren Namen erst, wenn sie fertig ist; eine
 * ältere desselben Tages weicht erst dann. Danach bleiben die letzten `KEEP_BACKUPS`; scheitert nur
 * dieses Aufräumen, geht eine Meldung an `options.log`, und der Lauf gilt als gelungen. Scheitert der
 * Lauf, ist nichts gelöscht oder ersetzt. Es läuft immer nur ein Lauf je Ordner und Prozess; mehrere
 * Instanzen der App dürfen nicht dieselbe `BACKUP_DIR` benutzen.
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

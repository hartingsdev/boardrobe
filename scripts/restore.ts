// Stellt eine Sicherung wieder her: `npm run restore -- <Sicherungsordner>`. Die App muss dabei
// gestoppt sein. Reines Node-Skript ohne Code der App, damit es auch im Container läuft: Es braucht
// nur `better-sqlite3` und den Ordner `migrations/` (für die Version der Datenbank).
//
// Das Ziel ist DATA_DIR. Enthält es schon Daten (app.db oder Bilder), bricht das Skript ab, denn es
// überschreibt nie etwas. Zuerst wird in einen Arbeitsordner im Ziel kopiert und dort geprüft; erst
// dann, nach einer zweiten Prüfung des Ziels, rücken Bilder und Datenbank an ihren Platz.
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

/** Ein Fehler, den der Aufrufer lesen soll: Die Meldung steht auf Deutsch in der Ausgabe. */
export class Failure extends Error {}

export interface Restored {
	games: number;
	plays: number;
	images: number;
}

/** Nur für Tests: Hier lässt sich ändern, was im Ziel liegt, während die Wiederherstellung läuft. */
export interface RestoreOptions {
	/** Nach dem Kopieren und Prüfen, vor der zweiten Prüfung des Ziels. */
	beforePlace?: () => void;
	/** Nach der zweiten Prüfung, unmittelbar vor dem Umbenennen. */
	afterCheck?: () => void;
	/** Nachdem Bilder und Datenbank an ihrem Platz sind. */
	afterPlace?: () => void;
}

const WORK = '.wiederherstellung';
/** Vorläufige Dateien eines Uploads (src/lib/server/images.ts); sie gehören in keine Sicherung. */
const TEMPORARY_FILE = /^\.tmp-/;

/** Die höchste Version, die die App kennt: die größte Nummer unter `migrations/`. */
function knownVersion(): number {
	const folder = fileURLToPath(new URL('../migrations/', import.meta.url));
	if (!existsSync(folder)) throw new Failure('Der Ordner migrations/ fehlt; daran erkennt das Skript die Version der App.');
	const numbers = readdirSync(folder)
		.map((name) => /^(\d+)_.*\.sql$/.exec(name)?.[1])
		.filter((number) => number !== undefined)
		.map(Number);
	if (numbers.length === 0) throw new Failure('Der Ordner migrations/ enthält keine Migration.');
	return Math.max(...numbers);
}

/** Was im Ziel schon liegt und es unbrauchbar macht, oder `null`. Der Ordner `backup/` zählt nicht. */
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
		`Das Ziel ${target} enthält schon Daten (${present}). Das Skript überschreibt nichts. Leere den Ordner zuerst oder wähle ein anderes DATA_DIR; die Daten dort bleiben unberührt.`
	);
}

/**
 * Eine Sicherung der App ist eine einzige Datei. Liegt neben app.db ein nicht leeres app.db-wal oder
 * app.db-journal, stammt sie nicht von der App, oder sie wurde unvollständig kopiert; die Änderungen
 * darin würden beim Wiederherstellen stillschweigend fehlen.
 */
function refuseUnfinished(source: string): void {
	const help: Record<string, string> = {
		'app.db-wal': `Öffne die Datenbank einmal mit sqlite3 (sqlite3 ${join(source, 'app.db')} "PRAGMA wal_checkpoint(TRUNCATE)"), damit die Änderungen in app.db landen`,
		'app.db-journal': `Öffne die Datenbank einmal mit sqlite3 (sqlite3 ${join(source, 'app.db')} "SELECT 1"), damit SQLite die unvollständige Änderung zurücknimmt`
	};
	for (const name of Object.keys(help)) {
		const file = join(source, name);
		if (existsSync(file) && statSync(file).size > 0) {
			throw new Failure(
				`Neben app.db liegt eine nicht leere Datei ${name}. Darin stehen Änderungen, die nicht in app.db sind; eine Sicherung der App enthält so etwas nie. ${help[name]}, oder lösche ${name}, wenn du die Änderungen nicht brauchst. Starte die Wiederherstellung danach noch einmal.`
			);
		}
	}
}

/** Schreibt eine Datei auf den Datenträger, damit nach einem Absturz nichts fehlt. Scheitert das, scheitert alles. */
function syncPath(path: string): void {
	const fd = openSync(path, 'r');
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

/**
 * Schreibt auch einen Ordner (seine Einträge) auf den Datenträger. Nicht jedes Dateisystem kennt das
 * (Netzlaufwerke, manche Bind-Mounts lehnen `fsync` auf einem Ordner ab); das ist kein Grund abzubrechen,
 * schon gar nicht, wenn alles an seinem Platz ist. Es ist eine Zusatzsicherung gegen Abstürze.
 */
function syncFolder(path: string): void {
	try {
		syncPath(path);
	} catch {
		// Keine Zusage des Dateisystems, kein Fehler der Wiederherstellung.
	}
}

/** Fehler eines Links, die sagen: Dieses Dateisystem kennt keine harten Links (oder nicht hier). */
const NO_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK']);

/**
 * Legt eine neue Datei `to` mit dem Inhalt von `from` an und überschreibt nie eine vorhandene: `wx` scheitert
 * mit `EEXIST`, wenn es `to` schon gibt. Bricht das Kopieren ab, kommt die halbe Datei wieder weg; sie ist
 * dann sicher die eigene, denn nur das Anlegen mit `wx` hat sie erzeugt.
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
					// Schon geschlossen oder nicht mehr zu schließen; die halbe Datei muss trotzdem weg.
				}
				rmSync(to, { force: true });
			}
		}
	} finally {
		closeSync(input);
	}
}

/**
 * Bringt `from` als `to` an seinen Platz, ohne je etwas zu überschreiben. Der Weg ist ein harter Link; wo das
 * Dateisystem keine kennt (FAT, manche Netzlaufwerke), eine neue Datei mit demselben Inhalt.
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
 * Kopiert den Ordner samt Unterordnern auf den Datenträger und zählt die Bilder. Jedes Bild hat zwei
 * Dateien, `…-gross.webp` und `…-klein.webp` (src/lib/server/images.ts); gezählt wird es einmal, ohne die
 * kleine. Vorläufige Dateien eines Uploads bleiben draußen. Alles, was weder Datei noch Ordner ist,
 * bricht ab, ohne einen Namen zu nennen.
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
			if (!entry.name.endsWith('-klein.webp')) images += 1;
		} else {
			throw new Failure(
				'In images/ der Sicherung liegt ein Verweis oder eine Sonderdatei. Das Skript kopiert nur Dateien und Ordner und würde sie sonst stillschweigend weglassen. Entferne sie aus der Sicherung und starte die Wiederherstellung noch einmal.'
			);
		}
	}
	syncFolder(to);
	return images;
}

/** Prüft die kopierte Datenbank und liefert die Zahl der Spiele und Partien. */
function inspect(file: string, newest: number): { games: number; plays: number } {
	let db;
	try {
		db = new Database(file, { readonly: true, fileMustExist: true });
	} catch {
		throw new Failure('Die Datenbank der Sicherung lässt sich nicht öffnen: Sie ist beschädigt oder keine Datenbank.');
	}
	try {
		let check;
		try {
			check = db.pragma('integrity_check', { simple: true });
		} catch {
			check = 'fehlerhaft';
		}
		if (check !== 'ok') throw new Failure('Die Datenbank der Sicherung ist beschädigt (die Prüfung integrity_check schlägt fehl).');
		const version = db.pragma('user_version', { simple: true }) as number;
		if (version > newest) {
			throw new Failure(
				`Die Sicherung stammt aus einer neueren Version der App (Datenbankstand ${version}, diese App kennt ${newest}). Stelle sie mit der neueren Version wieder her.`
			);
		}
		try {
			const count = (table: string) => Number(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get());
			return { games: count('games'), plays: count('plays') };
		} catch {
			throw new Failure('Die Datei ist keine Datenbank dieser App: Es fehlen die Tabellen für Spiele und Partien.');
		}
	} finally {
		db.close();
	}
}

/** Stellt die Sicherung `sourceArg` in `dataDirArg` wieder her und liefert die Zahlen; wirft `Failure`, wenn es nicht geht. */
export function restore(sourceArg: string, dataDirArg: string, options: RestoreOptions = {}): Restored {
	const source = resolve(sourceArg);
	if (!existsSync(source) || !statSync(source).isDirectory()) throw new Failure(`Den Ordner ${source} gibt es nicht.`);
	if (!existsSync(join(source, 'app.db'))) throw new Failure(`In ${source} liegt keine app.db; das ist keine Sicherung.`);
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

		// Seit der ersten Prüfung kann etwas ins Ziel gekommen sein: unmittelbar vor dem Umbenennen noch einmal.
		options.beforePlace?.();
		const now = existingData(target);
		if (now) refuseExisting(target, now);
		options.afterCheck?.();

		// Ein leeres images/ im Ziel weicht (ein gefülltes lässt `rmdirSync` scheitern). Die Datenbank kommt
		// mit einem Link an ihren Platz: Der überschreibt nie, anders als ein Umbenennen.
		if (existsSync(join(target, 'images'))) rmdirSync(join(target, 'images'));
		renameSync(join(work, 'images'), join(target, 'images'));
		imagesInPlace = true;
		placeNew(join(work, 'app.db'), join(target, 'app.db'), target);
		// Von hier an ist alles da. Was jetzt noch schiefgeht, nimmt nichts mehr weg: Die Bilder gehören zu
		// dieser Datenbank, und ohne sie wäre eine fertige Wiederherstellung halb.
		placed = true;
		syncFolder(target);
		options.afterPlace?.();
		return { games, plays, images };
	} catch (error) {
		// Ist nur ein Teil an seinem Platz, kommt er wieder weg: Das Ziel war leer und soll es bleiben.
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
		if (args.length !== 1) throw new Failure('Aufruf: npm run restore -- <Ordner>. Der Ordner ist eine Sicherung mit app.db, zum Beispiel /backup/2026-12-19.');
		const dataDir = process.env.DATA_DIR?.trim();
		if (!dataDir) throw new Failure('DATA_DIR ist nicht gesetzt. Es nennt den Ordner, in den die Daten kommen.');
		const { games, plays, images } = restore(args[0], dataDir);
		console.log(
			`Wiederhergestellt aus ${resolve(args[0])} nach ${resolve(dataDir)}: ${plural(games, 'Spiel', 'Spiele')}, ${plural(plays, 'Partie', 'Partien')}, ${plural(images, 'Bild', 'Bilder')}.\nStarte die App jetzt wieder.`
		);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		console.error(
			error instanceof Failure
				? `Fehler: ${error.message}`
				: `Fehler: Die Wiederherstellung ist gescheitert (${(error as Error).name}${code ? ` ${code}` : ''}).`
		);
		process.exitCode = 1;
	}
}

// Als Skript gestartet, nicht von einem Test geladen.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	main(process.argv.slice(2));
}

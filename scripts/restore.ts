// Stellt eine Sicherung wieder her: `npm run restore -- <Sicherungsordner>`. Die App muss dabei
// gestoppt sein. Reines Node-Skript ohne Code der App, damit es auch im Container läuft: Es braucht
// nur `better-sqlite3` und den Ordner `migrations/` (für die Version der Datenbank).
//
// Das Ziel ist DATA_DIR. Enthält es schon Daten (app.db oder Bilder), bricht das Skript ab, denn es
// überschreibt nie etwas. Zuerst wird in einen Arbeitsordner im Ziel kopiert und dort geprüft; erst
// dann rücken Bilder und Datenbank an ihren Platz.
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	renameSync,
	rmSync,
	rmdirSync,
	statSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

/** Ein Fehler, den der Aufrufer lesen soll: Die Meldung steht auf Deutsch in der Ausgabe. */
class Failure extends Error {}

const WORK = '.wiederherstellung';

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

/**
 * Kopiert den Ordner samt Unterordnern und zählt die Bilder. Jedes Bild hat zwei Dateien, `…-gross.webp`
 * und `…-klein.webp` (src/lib/server/images.ts); gezählt wird es einmal, ohne die kleine.
 */
function copyTree(from: string, to: string): number {
	mkdirSync(to);
	let images = 0;
	for (const entry of readdirSync(from, { withFileTypes: true })) {
		if (entry.isDirectory()) images += copyTree(join(from, entry.name), join(to, entry.name));
		else if (entry.isFile()) {
			copyFileSync(join(from, entry.name), join(to, entry.name));
			if (!entry.name.endsWith('-klein.webp')) images += 1;
		}
	}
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

const plural = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

function restore(args: string[]): void {
	if (args.length !== 1) throw new Failure('Aufruf: npm run restore -- <Ordner>. Der Ordner ist eine Sicherung mit app.db, zum Beispiel /backup/2026-12-19.');
	const dataDir = process.env.DATA_DIR?.trim();
	if (!dataDir) throw new Failure('DATA_DIR ist nicht gesetzt. Es nennt den Ordner, in den die Daten kommen.');

	const source = resolve(args[0]);
	if (!existsSync(source) || !statSync(source).isDirectory()) throw new Failure(`Den Ordner ${source} gibt es nicht.`);
	if (!existsSync(join(source, 'app.db'))) throw new Failure(`In ${source} liegt keine app.db; das ist keine Sicherung.`);
	const newest = knownVersion();

	const target = resolve(dataDir);
	const present = existingData(target);
	if (present) {
		throw new Failure(
			`Das Ziel ${target} enthält schon Daten (${present}). Das Skript überschreibt nichts. Leere den Ordner zuerst oder wähle ein anderes DATA_DIR; die Daten dort bleiben unberührt.`
		);
	}

	mkdirSync(target, { recursive: true });
	const work = join(target, WORK);
	rmSync(work, { recursive: true, force: true });
	mkdirSync(work);
	let imagesInPlace = false;
	try {
		copyFileSync(join(source, 'app.db'), join(work, 'app.db'));
		const images = existsSync(join(source, 'images')) ? copyTree(join(source, 'images'), join(work, 'images')) : 0;
		if (!existsSync(join(work, 'images'))) mkdirSync(join(work, 'images'));
		const { games, plays } = inspect(join(work, 'app.db'), newest);

		// Ein leeres images/ im Ziel weicht; eines mit Inhalt hat die Prüfung oben schon abgelehnt.
		if (existsSync(join(target, 'images'))) rmdirSync(join(target, 'images'));
		renameSync(join(work, 'images'), join(target, 'images'));
		imagesInPlace = true;
		renameSync(join(work, 'app.db'), join(target, 'app.db'));
		console.log(
			`Wiederhergestellt aus ${source} nach ${target}: ${plural(games, 'Spiel', 'Spiele')}, ${plural(plays, 'Partie', 'Partien')}, ${plural(images, 'Bild', 'Bilder')}.\nStarte die App jetzt wieder.`
		);
	} catch (error) {
		// Ist nur ein Teil an seinem Platz, kommt er wieder weg: Das Ziel war leer und soll es bleiben.
		if (imagesInPlace) rmSync(join(target, 'images'), { recursive: true, force: true });
		throw error;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

try {
	restore(process.argv.slice(2));
} catch (error) {
	console.error(
		error instanceof Failure ? `Fehler: ${error.message}` : `Fehler: Die Wiederherstellung ist gescheitert (${(error as Error).name}${(error as NodeJS.ErrnoException).code ? ` ${(error as NodeJS.ErrnoException).code}` : ''}).`
	);
	process.exitCode = 1;
}

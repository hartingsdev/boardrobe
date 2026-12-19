// Eigene Bilder der Spiele: prüfen, verkleinern, ohne Metadaten als WebP unter DATA_DIR/images/<Konto>/
// ablegen und nur im eigenen Konto wieder herausgeben.
//
// Jedes Bild bekommt bei jedem Speichern eine neue zufällige Kennung (`games.image_id`) und zwei Dateien,
// `<Kennung>-gross.webp` und `<Kennung>-klein.webp`. Wer ein Bild ersetzt, bekommt deshalb eine neue
// Adresse, und der Browser darf die alte beliebig lange behalten. Geschrieben wird unter einem
// vorläufigen Namen (`.tmp-…`), umbenannt erst, wenn alles da ist; dann erst ändert sich die Datenbank,
// und danach werden die alten Dateien gelöscht. Ein Absturz dazwischen lässt höchstens Verwaiste zurück,
// die `removeOrphans` beim Start nach einem Tag entfernt.
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { lstat, mkdir, open, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
	IMAGE_MESSAGES,
	MAX_HEAVY_IMAGE_PIXELS,
	MAX_IMAGE_BYTES,
	MAX_IMAGE_PIXELS,
	type ImageSize
} from '#lib/games/picture.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError } from '#lib/server/domain/errors.js';

export type ImageConfig = Pick<Config, 'dataDir'>;

/**
 * Es wird immer nur ein Bild umgewandelt: Jede Umwandlung belegt viel Speicher (gemessen bei 49 Megapixel
 * 15 bis 196 MB bei gewöhnlichen Bildern, am meisten bei verlustfreiem WebP, bis 254 MB bei den
 * schwersten erlaubten; ohne die Grenze `MAX_HEAVY_IMAGE_PIXELS` wären es 465 MB; Tabelle in docs/betrieb.md). Bis zu `MAX_WAITING` weitere warten; wer danach kommt,
 * bekommt `ImageBusyError`.
 */
export const MAX_CONVERSIONS = 1;
export const MAX_WAITING = 10;

/** Es warten schon so viele Bilder, dass dieses nicht mehr angenommen wird. */
export class ImageBusyError extends Error {
	constructor() {
		super(IMAGE_MESSAGES.busy);
		this.name = 'ImageBusyError';
	}
}

/** Breite der beiden Größen. Das Bild wird nie vergrößert und nie höher als das Vierfache der Breite. */
const WIDTH: Record<ImageSize, number> = { gross: 1200, klein: 160 };
const HEIGHT_FACTOR = 4;
const QUALITY: Record<ImageSize, number> = { gross: 82, klein: 80 };

const NO_GAME = 'Dieses Spiel gibt es nicht.';
/** Eine Kennung besteht aus 32 Kleinbuchstaben und Ziffern des Hexadezimalsystems; nur so landet sie in einem Pfad. */
const ID = /^[0-9a-f]{32}$/;
/** Dateien der App: fertig oder noch vorläufig. Nur solche löscht `removeOrphans`. */
const OWN_FILE = /^(\.tmp-)?([0-9a-f]{32})-(gross|klein)\.webp$/;
const TEMP_PREFIX = '.tmp-';
/** So alt muss eine Verwaiste sein, damit sie gelöscht wird. */
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

// Nur JPEG, PNG und WebP dürfen gelesen werden. Alles andere, was libvips könnte (SVG, HEIC, TIFF, PDF,
// GIF, …), ist schon dort gesperrt, auch wenn die Prüfung unten einmal eine Lücke hätte.
sharp.cache(false);
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

/** Das Format nach den ersten Bytes, nicht nach Endung oder angegebenem Typ. */
function sniff(bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
	const at = (offset: number, text: string) => text.split('').every((c, i) => bytes[offset + i] === c.charCodeAt(0));
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
	if (
		[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)
	) {
		return 'png';
	}
	if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
	return null;
}

const invalid = (message: string) => new DomainError('invalid', message, 'image');

let running = 0;
const waiting: (() => void)[] = [];

/** Wie viele Umwandlungen laufen und wie viele warten. */
export const conversionLoad = () => ({ running, waiting: waiting.length });
/** Lohnt es sich, ein Bild anzunehmen, oder ist die Schlange schon voll? */
export const isBusy = () => running >= MAX_CONVERSIONS && waiting.length >= MAX_WAITING;

/** Läuft höchstens `MAX_CONVERSIONS` gleichzeitig; weitere warten (bis `MAX_WAITING`), bis ein Platz frei wird. */
async function withSlot<T>(work: () => Promise<T>): Promise<T> {
	if (running >= MAX_CONVERSIONS) {
		if (waiting.length >= MAX_WAITING) throw new ImageBusyError();
		await new Promise<void>((go) => waiting.push(go));
	} else {
		running += 1;
	}
	try {
		return await work();
	} finally {
		// Der Platz geht direkt an den nächsten Wartenden.
		const next = waiting.shift();
		if (next) next();
		else running -= 1;
	}
}

/**
 * Prüft das Bild und wandelt es in die beiden Größen. Reihenfolge: Größe der Datei, Format am Inhalt,
 * Pixelzahl aus dem Kopf (vor dem Dekodieren), dann erst das Dekodieren. Es zählt nur das erste Bild
 * einer Datei; Drehung wird angewendet, alle Metadaten entfallen.
 */
async function convert(bytes: Uint8Array): Promise<Record<ImageSize, Buffer>> {
	if (bytes.length === 0) throw invalid(IMAGE_MESSAGES.empty);
	if (bytes.length > MAX_IMAGE_BYTES) throw invalid(IMAGE_MESSAGES.tooBig);
	if (sniff(bytes) === null) throw invalid(IMAGE_MESSAGES.format);

	const options = { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error', pages: 1 } as const;
	try {
		// Nur der Kopf wird gelesen; die Grenze prüfen wir selbst, damit die Meldung stimmt.
		const { width = 0, height = 0, isProgressive, depth } = await sharp(bytes, { ...options, limitInputPixels: false }).metadata();
		if (width * height > MAX_IMAGE_PIXELS) throw invalid(IMAGE_MESSAGES.tooManyPixels);
		// Interlace, progressiv und mehr als 8 Bit je Farbe: Das ganze Bild liegt beim Verkleinern im Speicher.
		if (width * height > MAX_HEAVY_IMAGE_PIXELS && (isProgressive || (depth !== undefined && depth !== 'uchar'))) {
			throw invalid(IMAGE_MESSAGES.heavy);
		}
	} catch (problem) {
		if (problem instanceof DomainError) throw problem;
		throw invalid(IMAGE_MESSAGES.unreadable);
	}

	return withSlot(async () => {
		try {
			const fit = (size: ImageSize) =>
				({ width: WIDTH[size], height: WIDTH[size] * HEIGHT_FACTOR, fit: 'inside', withoutEnlargement: true }) as const;
			// `rotate()` ohne Wert dreht nach der EXIF-Angabe und löscht sie; sharp schreibt sonst keine Metadaten.
			const gross = await sharp(bytes, options)
				.rotate()
				.resize(fit('gross'))
				.webp({ quality: QUALITY.gross })
				.toBuffer();
			// Die kleine Größe entsteht aus der großen: Das Bild wird nur einmal dekodiert.
			const klein = await sharp(gross).resize(fit('klein')).webp({ quality: QUALITY.klein }).toBuffer();
			return { gross, klein };
		} catch {
			throw invalid(IMAGE_MESSAGES.unreadable);
		}
	});
}

const accountFolder = (config: ImageConfig, accountId: number): string => {
	// Nur eine Nummer wird Teil des Pfads.
	if (!Number.isSafeInteger(accountId) || accountId < 1) throw new Error('Ungültige Kontonummer');
	return join(config.dataDir, 'images', String(accountId));
};
const fileName = (imageId: string, size: ImageSize, temporary = false) =>
	`${temporary ? TEMP_PREFIX : ''}${imageId}-${size}.webp`;

/** Kennung des Bildes eines Spiels im Konto; `undefined`, wenn es das Spiel dort nicht gibt. */
function currentImageId(db: Database, accountId: number, gameId: number): string | null | undefined {
	const row = db.prepare('SELECT image_id AS imageId FROM games WHERE id = ? AND account_id = ?').get(gameId, accountId) as
		| { imageId: string | null }
		| undefined;
	return row === undefined ? undefined : row.imageId;
}

/** Wirft `not_found`, wenn es das Spiel im Konto nicht gibt; so lässt sich ein Upload ablehnen, bevor er gelesen wird. */
export function requireGame(db: Database, accountId: number, gameId: number): void {
	if (currentImageId(db, accountId, gameId) === undefined) throw new DomainError('not_found', NO_GAME);
}

/** Löscht beide Dateien eines Bildes, ohne zu warten. Schlägt das fehl, bleibt eine Verwaiste; das ist kein Grund, die Anfrage scheitern zu lassen. */
export function removeImageFiles(config: ImageConfig, accountId: number, imageId: string | null): void {
	if (imageId === null || !ID.test(imageId)) return;
	for (const size of ['gross', 'klein'] as const) {
		try {
			rmSync(join(accountFolder(config, accountId), fileName(imageId, size)), { force: true });
		} catch (problem) {
			// Nur die Art des Fehlers: Pfade und Kennungen gehören nicht ins Protokoll.
			console.error(`Bilder: Eine Datei ließ sich nicht löschen (${(problem as NodeJS.ErrnoException).code ?? 'Fehler'}).`);
		}
	}
}

async function writeFile(path: string, data: Buffer): Promise<void> {
	// `wx`: nie eine vorhandene Datei überschreiben.
	const handle = await open(path, 'wx', 0o600);
	try {
		await handle.writeFile(data);
		await handle.sync();
	} finally {
		await handle.close();
	}
}

/**
 * Speichert das Bild als neues Bild des Spiels und liefert seine Kennung. Das alte Bild bleibt, wenn
 * etwas scheitert; sonst sind seine Dateien nach dem Wechsel gelöscht. Wirft `not_found` für ein Spiel,
 * das es im Konto nicht gibt, und `invalid` (Feld `image`) für ein Bild, das nicht geht.
 */
export async function saveImage(
	db: Database,
	config: ImageConfig,
	accountId: number,
	gameId: number,
	bytes: Uint8Array
): Promise<string> {
	requireGame(db, accountId, gameId);
	const sizes = await convert(bytes);

	const imageId = randomBytes(16).toString('hex');
	const folder = accountFolder(config, accountId);
	const place = (size: ImageSize, temporary = false) => join(folder, fileName(imageId, size, temporary));
	const clean = () => {
		for (const size of ['gross', 'klein'] as const) {
			rmSync(place(size, true), { force: true });
			rmSync(place(size), { force: true });
		}
	};

	try {
		await mkdir(folder, { recursive: true, mode: 0o700 });
		// Beide zu Ende laufen lassen, auch wenn eine scheitert: Sonst legt die andere ihre Datei noch an,
		// nachdem `clean` unten schon aufgeräumt hat.
		const written = await Promise.allSettled([
			writeFile(place('gross', true), sizes.gross),
			writeFile(place('klein', true), sizes.klein)
		]);
		const failed = written.find((result) => result.status === 'rejected');
		if (failed) throw failed.reason;
		await rename(place('klein', true), place('klein'));
		await rename(place('gross', true), place('gross'));
	} catch (problem) {
		clean();
		throw problem;
	}

	let previous: string | null;
	try {
		previous = db
			.transaction(() => {
				const before = currentImageId(db, accountId, gameId);
				// Das Spiel wurde inzwischen gelöscht.
				if (before === undefined) throw new DomainError('not_found', NO_GAME);
				db.prepare('UPDATE games SET image_id = ? WHERE id = ? AND account_id = ?').run(imageId, gameId, accountId);
				return before;
			})
			.immediate();
	} catch (problem) {
		clean();
		throw problem;
	}
	removeImageFiles(config, accountId, previous);
	return imageId;
}

/**
 * Das Bild des Spiels in dieser Größe. Nennt der Aufruf die Kennung (`imageId`, aus der Adresse), muss
 * sie die des jetzigen Bildes sein; eine alte Adresse ergibt `not_found`. Auch ein fremdes oder
 * unbekanntes Spiel und ein Spiel ohne Bild ergeben `not_found`.
 */
export async function readImage(
	db: Database,
	config: ImageConfig,
	accountId: number,
	gameId: number,
	size: ImageSize,
	imageId?: string
): Promise<Buffer> {
	const current = currentImageId(db, accountId, gameId);
	if (current === undefined) throw new DomainError('not_found', NO_GAME);
	if (current === null || !ID.test(current) || (imageId !== undefined && imageId !== current)) {
		throw new DomainError('not_found', IMAGE_MESSAGES.missing);
	}
	try {
		return await readFile(join(accountFolder(config, accountId), fileName(current, size)));
	} catch (problem) {
		if ((problem as NodeJS.ErrnoException).code === 'ENOENT') throw new DomainError('not_found', IMAGE_MESSAGES.missing);
		throw problem;
	}
}

/** Entfernt das Bild des Spiels. Ohne Bild geschieht nichts; ein fremdes oder unbekanntes Spiel ergibt `not_found`. */
export async function removeImage(db: Database, config: ImageConfig, accountId: number, gameId: number): Promise<void> {
	const previous = db
		.transaction(() => {
			const before = currentImageId(db, accountId, gameId);
			if (before === undefined) throw new DomainError('not_found', NO_GAME);
			if (before !== null) {
				db.prepare('UPDATE games SET image_id = NULL WHERE id = ? AND account_id = ?').run(gameId, accountId);
			}
			return before;
		})
		.immediate();
	removeImageFiles(config, accountId, previous);
}

/**
 * Löscht Verwaiste: Dateien der App unter `DATA_DIR/images/<Kontonummer>/`, auf die kein Spiel des Kontos
 * zeigt (oder die noch vorläufig heißen) und die älter als einen Tag sind. Alles andere bleibt: Dateien
 * mit fremden Namen, Verweise, Ordner, Ordner von Konten, die es in der Datenbank nicht gibt, und alles
 * außerhalb dieses Ordners. Kennt die Datenbank gar kein Spiel, geschieht nichts. Liefert die Zahl der Löschungen.
 */
export async function removeOrphans(db: Database, config: ImageConfig, now: Date = new Date()): Promise<number> {
	const root = join(config.dataDir, 'images');
	let accounts;
	try {
		accounts = await readdir(root, { withFileTypes: true });
	} catch (problem) {
		if ((problem as NodeJS.ErrnoException).code === 'ENOENT') return 0;
		throw problem;
	}
	// Kennt die Datenbank kein einziges Spiel, ist sie leer oder die falsche (neu angelegt, zurückgesetzt):
	// Dann zeigt nichts auf die Bilder, und doch sollen sie nicht deswegen verschwinden.
	if ((db.prepare('SELECT COUNT(*) FROM games').pluck().get() as number) === 0) return 0;
	let removed = 0;
	for (const account of accounts) {
		if (!account.isDirectory() || !/^[1-9]\d*$/.test(account.name)) continue;
		// Ein Ordner, zu dem es kein Konto gibt, gehört nicht zu dieser Datenbank.
		if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(Number(account.name))) continue;
		const folder = join(root, account.name);
		const used = new Set(
			db
				.prepare('SELECT image_id FROM games WHERE account_id = ? AND image_id IS NOT NULL')
				.pluck()
				.all(Number(account.name)) as string[]
		);
		for (const entry of await readdir(folder, { withFileTypes: true })) {
			const match = OWN_FILE.exec(entry.name);
			if (!entry.isFile() || !match) continue;
			const [, temporary, id] = match;
			if (!temporary && used.has(id)) continue;
			const path = join(folder, entry.name);
			const { mtimeMs } = await lstat(path);
			if (now.getTime() - mtimeMs < ORPHAN_AGE_MS) continue;
			await rm(path, { force: true });
			removed += 1;
		}
	}
	return removed;
}

/** Beim Start: Verwaiste entfernen, ohne den Start aufzuhalten. Das Ergebnis steht im Protokoll, ohne Namen. */
export function cleanUpImages({ config, db }: { config: ImageConfig; db: Database }): void {
	removeOrphans(db, config).then(
		(removed) => {
			if (removed > 0) console.info(`Bilder: ${removed} verwaiste Dateien entfernt.`);
		},
		(problem: unknown) => {
			const code = (problem as NodeJS.ErrnoException)?.code;
			console.error(`Bilder: Aufräumen fehlgeschlagen: ${(problem as Error)?.name ?? 'Fehler'}${code ? ` ${code}` : ''}.`);
		}
	);
}

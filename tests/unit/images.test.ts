import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, deleteGame, archiveGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import {
	conversionLoad,
	ImageBusyError,
	MAX_CONVERSIONS,
	MAX_WAITING,
	readImage,
	removeImage,
	removeOrphans,
	saveImage
} from '#lib/server/images.js';
import { testDb } from '../support/db.js';
import { expectDomainRejection } from '../support/domain.js';
import {
	animated,
	brokenJpeg,
	CAMERA,
	heic,
	inspect,
	near,
	photo,
	picture,
	pixel,
	pngHeader,
	progressiveJpeg,
	RED,
	BLUE,
	renamedText,
	svg,
	transparent
} from '../support/pictures.js';

// Erlaubt es, das Schreiben einer Datei gezielt scheitern oder warten zu lassen.
const fsHooks = vi.hoisted(() => ({ open: undefined as undefined | ((...args: any[]) => Promise<any>) }));
vi.mock('node:fs/promises', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs/promises')>();
	return { ...actual, open: (...args: Parameters<typeof actual.open>) => (fsHooks.open ?? actual.open)(...args) };
});

const FORMAT = 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.';
const HEAVY = 'Dieses Bild braucht beim Verarbeiten zu viel Speicher. Speichere es kleiner (höchstens 25 Megapixel) und wähle es noch einmal.';
const UNREADABLE = 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.';

let fx: ReturnType<typeof testDb>;
let root: string;
let config: { dataDir: string };
let game: number;

beforeEach(() => {
	fx = testDb();
	root = mkdtempSync(join(tmpdir(), 'brettspiele-bilder-'));
	config = { dataDir: root };
	const home = createLocation(fx.db, fx.a, 'Zuhause');
	game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home }).id;
});
afterEach(() => {
	fsHooks.open = undefined;
	vi.restoreAllMocks();
	rmSync(root, { recursive: true, force: true });
});

const folder = (account = fx.a) => join(root, 'images', String(account));
const files = (account = fx.a) => (existsSync(folder(account)) ? readdirSync(folder(account)).sort() : []);
const imageId = (id = game, account = fx.a) => getGame(fx.db, account, id).imageId;

describe('saveImage', () => {
	it('macht aus einem JPEG mit Ort und Kamera ein WebP ohne Metadaten und dreht es richtig', async () => {
		// Gespeichert 3000 × 2000, mit Drehung „90° im Uhrzeigersinn“: angezeigt 2000 × 3000.
		const source = await photo(3000, 2000, 6);
		expect(source.includes(CAMERA)).toBe(true);
		const before = await inspect(source);
		expect(before).toMatchObject({ format: 'jpeg', width: 3000, height: 2000, hasExif: true, orientation: 6 });

		const id = await saveImage(fx.db, config, fx.a, game, source);

		expect(id).toMatch(/^[0-9a-f]{32}$/);
		expect(imageId()).toBe(id);
		expect(files()).toEqual([`${id}-gross.webp`, `${id}-klein.webp`]);
		const large = await readImage(fx.db, config, fx.a, game, 'gross');
		const small = await readImage(fx.db, config, fx.a, game, 'klein');
		for (const [bytes, width, height] of [
			[large, 1200, 1800],
			[small, 160, 240]
		] as const) {
			expect(await inspect(bytes)).toEqual({
				format: 'webp',
				width,
				height,
				pages: undefined,
				hasExif: false,
				hasXmp: false,
				hasIcc: false,
				orientation: undefined
			});
			expect(bytes.includes(CAMERA)).toBe(false);
			expect(bytes.includes('EXIF')).toBe(false);
			// Links rot, rechts blau, im Uhrzeigersinn gedreht: oben rot, unten blau.
			expect(near(await pixel(bytes, Math.floor(width / 2), 2), RED)).toBe(true);
			expect(near(await pixel(bytes, Math.floor(width / 2), height - 3), BLUE)).toBe(true);
		}
	});

	it('vergrößert kleine Bilder nicht und nimmt auch PNG und WebP', async () => {
		for (const format of ['png', 'webp'] as const) {
			await saveImage(fx.db, config, fx.a, game, await picture(format, 400, 300));
			expect(await inspect(await readImage(fx.db, config, fx.a, game, 'gross'))).toMatchObject({
				format: 'webp',
				width: 400,
				height: 300
			});
			expect(await inspect(await readImage(fx.db, config, fx.a, game, 'klein'))).toMatchObject({
				width: 160,
				height: 120
			});
		}
	});

	it('hält die Durchsicht eines PNG', async () => {
		await saveImage(fx.db, config, fx.a, game, await transparent());
		const large = await readImage(fx.db, config, fx.a, game, 'gross');
		const { data, info } = await sharp(large).raw().toBuffer({ resolveWithObject: true });
		expect(info.channels).toBe(4);
		expect(data[3]).toBeLessThan(200);
	});

	it('begrenzt sehr hohe Bilder auf das Vierfache der Breite, damit WebP sie kodieren kann', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('png', 100, 12000));
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'gross'))).toMatchObject({
			width: 40,
			height: 4800
		});
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'klein'))).toMatchObject({
			width: 5,
			height: 640
		});
	});

	it('nimmt von einem animierten WebP nur das erste Bild', async () => {
		await saveImage(fx.db, config, fx.a, game, await animated());
		const large = await readImage(fx.db, config, fx.a, game, 'gross');
		expect(await inspect(large)).toMatchObject({ format: 'webp', width: 60, height: 40, pages: undefined });
		expect(near(await pixel(large, 30, 20), RED)).toBe(true);
	});

	it('ersetzt ein Bild: neue Kennung und Adresse, die alten Dateien sind weg, nichts bleibt übrig', async () => {
		const first = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const second = await saveImage(fx.db, config, fx.a, game, await picture('png'));
		expect(second).not.toBe(first);
		expect(imageId()).toBe(second);
		expect(files()).toEqual([`${second}-gross.webp`, `${second}-klein.webp`]);
	});

	it('ersetzt nur das Bild dieses Spiels', async () => {
		const other = createGame(fx.db, fx.a, { title: 'Anderes', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, other, await picture('jpeg'));
		const kept = imageId(other);
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(imageId(other)).toBe(kept);
		expect(files()).toHaveLength(4);
	});

	it('legt Ordner und Dateien nur für den Nutzer an', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(statSync(folder()).mode & 0o777).toBe(0o700);
		for (const name of files()) expect(statSync(join(folder(), name)).mode & 0o777).toBe(0o600);
	});

	describe('lehnt ab, was nicht geht, und lässt das alte Bild stehen', () => {
		let before: { id: string | null; files: string[] };
		beforeEach(async () => {
			await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
			before = { id: imageId(), files: files() };
		});
		const rejected = async (bytes: Uint8Array, message: string, field = 'image') => {
			const error = await expectDomainRejection(saveImage(fx.db, config, fx.a, game, bytes), 'invalid', field);
			expect(error.message).toBe(message);
			expect({ id: imageId(), files: files() }).toEqual(before);
		};

		it('HEIC, SVG, GIF, TIFF, AVIF und eine umbenannte Textdatei', async () => {
			await rejected(heic, FORMAT);
			await rejected(svg, FORMAT);
			await rejected(renamedText, FORMAT);
			for (const format of ['gif', 'tiff', 'avif'] as const) await rejected(await picture(format), FORMAT);
		});

		it('ein leeres Bild', async () => {
			await rejected(new Uint8Array(), 'Wähle ein Bild.');
		});

		it('mehr als 10 MB', async () => {
			const limit = 10 * 1024 * 1024;
			const message = 'Das Bild ist zu groß. Es darf höchstens 10 MB haben.';
			const small = await picture('jpeg');
			await rejected(Buffer.concat([small, Buffer.alloc(limit)]), message);
			await rejected(Buffer.concat([small, Buffer.alloc(limit - small.length + 1)]), message);
			// Genau 10 MB sind erlaubt.
			const exact = Buffer.concat([small, Buffer.alloc(limit - small.length)]);
			expect(exact.length).toBe(limit);
			await expect(saveImage(fx.db, config, fx.a, game, exact)).resolves.toMatch(/^[0-9a-f]{32}$/);
		});

		it('mehr als 50 Megapixel, schon am Kopf des Bildes erkannt', async () => {
			const message = 'Das Bild hat zu viele Pixel. Es darf höchstens 50 Megapixel haben.';
			await rejected(pngHeader(10_000, 10_000), message);
			await rejected(pngHeader(7072, 7072), message);
			await rejected(pngHeader(60_000, 1000), message);
			// Knapp darunter wird gelesen und scheitert erst am fehlenden Inhalt.
			await rejected(pngHeader(7071, 7071), 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.');
		});

		it('Bilder mit Interlace, progressiv oder mit 16 Bit über 25 Megapixel: zu viel Speicher, schon am Kopf erkannt', async () => {
			await rejected(pngHeader(6000, 5000, { interlaced: true }), HEAVY);
			await rejected(pngHeader(6000, 5000, { bitDepth: 16 }), HEAVY);
			await rejected(pngHeader(7000, 7000, { interlaced: true, bitDepth: 16 }), HEAVY);
			await rejected(await progressiveJpeg(5200, 5000), HEAVY);
			// Bis 25 Megapixel gelten sie nicht als zu schwer: Hier scheitert erst das Dekodieren des Kopfes.
			await rejected(pngHeader(5000, 5000, { interlaced: true }), UNREADABLE);
			await rejected(pngHeader(5000, 5000, { bitDepth: 16 }), UNREADABLE);
			// Ein gewöhnliches PNG (8 Bit, ohne Interlace) darf bis 50 Megapixel groß sein.
			await rejected(pngHeader(7000, 7000), UNREADABLE);
		});

		it('ein beschädigtes Bild', async () => {
			await rejected(brokenJpeg, 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.');
			const truncated = (await picture('jpeg', 800, 600)).subarray(0, 400);
			await rejected(truncated, 'Dieses Bild lässt sich nicht lesen. Nimm ein anderes.');
		});
	});

	it('lässt ohne altes Bild keine Dateien zurück, wenn die Prüfung scheitert', async () => {
		await expectDomainRejection(saveImage(fx.db, config, fx.a, game, heic), 'invalid', 'image');
		expect(files()).toEqual([]);
		expect(imageId()).toBeNull();
	});

	it('gibt es für ein fremdes oder unbekanntes Spiel nicht und schreibt nichts', async () => {
		const bytes = await picture('jpeg');
		await expectDomainRejection(saveImage(fx.db, config, fx.b, game, bytes), 'not_found');
		await expectDomainRejection(saveImage(fx.db, config, fx.a, 9999, bytes), 'not_found');
		// Auch ein ungültiges Bild verrät einem Fremden nichts: Es heißt trotzdem „gibt es nicht“.
		await expectDomainRejection(saveImage(fx.db, config, fx.b, game, heic), 'not_found');
		expect(existsSync(join(root, 'images'))).toBe(false);
		expect(imageId()).toBeNull();
	});

	it('räumt auf, wenn das Spiel inzwischen gelöscht wurde', async () => {
		const bytes = await picture('jpeg');
		const pending = saveImage(fx.db, config, fx.a, game, bytes);
		deleteGame(fx.db, config, fx.a, game);
		await expectDomainRejection(pending, 'not_found');
		expect(files()).toEqual([]);
	});

	it.skipIf(process.getuid?.() === 0)(
		'lässt bei einem Fehler beim Schreiben weder neue Dateien noch eine Änderung zurück',
		async () => {
			const bytes = await picture('jpeg');
			const first = await saveImage(fx.db, config, fx.a, game, bytes);
			// Der Ordner ist nicht beschreibbar: Schon die erste Datei scheitert.
			chmodSync(folder(), 0o500);
			try {
				await expect(saveImage(fx.db, config, fx.a, game, bytes)).rejects.toThrow();
			} finally {
				chmodSync(folder(), 0o700);
			}
			expect(imageId()).toBe(first);
			expect(files()).toEqual([`${first}-gross.webp`, `${first}-klein.webp`]);
		}
	);

	it('nimmt ein progressives JPEG mit 25 Megapixel und ein gewöhnliches mit fast 50 Megapixel an', async () => {
		await saveImage(fx.db, config, fx.a, game, await progressiveJpeg(5000, 5000));
		const big = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#3a7' } }).jpeg().toBuffer();
		await saveImage(fx.db, config, fx.a, game, big);
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'gross'))).toMatchObject({ width: 1200, height: 1200 });
	});

	it('führt eine Umwandlung nach der anderen aus', async () => {
		expect(MAX_CONVERSIONS).toBe(1);
		const proto = Object.getPrototypeOf(sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }));
		const original = proto.toBuffer;
		let running = 0;
		let most = 0;
		vi.spyOn(proto, 'toBuffer').mockImplementation(function (this: unknown, ...args: unknown[]) {
			running += 1;
			most = Math.max(most, running);
			return (original as (...a: unknown[]) => Promise<Buffer>).apply(this, args).finally(() => (running -= 1));
		});
		const games = Array.from({ length: 6 }, (_, index) =>
			createGame(fx.db, fx.a, { title: `Spiel ${index}`, locationId: 1 }).id
		);
		const bytes = await picture('jpeg', 1600, 1200);
		await Promise.all(games.map((id) => saveImage(fx.db, config, fx.a, id, bytes)));
		expect(most).toBe(1);
		for (const id of games) expect(imageId(id)).toMatch(/^[0-9a-f]{32}$/);
	});

	it('lässt höchstens zehn Bilder warten und weist weitere mit einer verständlichen Meldung ab', async () => {
		// Das Testbild entsteht, bevor `toBuffer` angehalten wird; sonst hielte es sich selbst an.
		const bytes = await picture('jpeg', 400, 300);
		const proto = Object.getPrototypeOf(sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }));
		const original = proto.toBuffer;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		let held = false;
		vi.spyOn(proto, 'toBuffer').mockImplementation(function (this: unknown, ...args: unknown[]) {
			const run = () => (original as (...a: unknown[]) => Promise<Buffer>).apply(this, args);
			if (held) return run();
			held = true;
			return gate.then(run);
		});
		expect(MAX_WAITING).toBe(10);
		const games = Array.from({ length: MAX_WAITING + 2 }, (_, index) =>
			createGame(fx.db, fx.a, { title: `Spiel ${index}`, locationId: 1 }).id
		);
		// Eines läuft, zehn warten.
		const accepted = games.slice(0, MAX_WAITING + 1).map((id) => saveImage(fx.db, config, fx.a, id, bytes));
		await vi.waitFor(() => expect(conversionLoad()).toEqual({ running: 1, waiting: MAX_WAITING }));

		const refused = saveImage(fx.db, config, fx.a, games[MAX_WAITING + 1], bytes);
		await expect(refused).rejects.toBeInstanceOf(ImageBusyError);
		await expect(refused).rejects.toThrow('Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.');
		expect(imageId(games[MAX_WAITING + 1])).toBeNull();

		release();
		await Promise.all(accepted);
		for (const id of games.slice(0, MAX_WAITING + 1)) expect(imageId(id)).toMatch(/^[0-9a-f]{32}$/);
		expect(conversionLoad()).toEqual({ running: 0, waiting: 0 });
		// Danach geht es wieder.
		await saveImage(fx.db, config, fx.a, games[MAX_WAITING + 1], bytes);
	});

	it('wartet auf beide Dateien, bevor es aufräumt: Scheitert die eine, bleibt von der anderen nichts übrig', async () => {
		const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
		fsHooks.open = async (path: string, ...rest: unknown[]) => {
			if (path.includes('-klein.webp')) throw new Error('Platte voll');
			// Die andere Datei wird erst später angelegt, nachdem die erste schon gescheitert ist.
			await new Promise((resolve) => setTimeout(resolve, 150));
			return (actual.open as (...a: unknown[]) => Promise<unknown>)(path, ...rest);
		};
		await expect(saveImage(fx.db, config, fx.a, game, await picture('jpeg'))).rejects.toThrow('Platte voll');
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(files()).toEqual([]);
		expect(imageId()).toBeNull();
	});

	it('hält das neue Bild, wenn zwei Bilder fast gleichzeitig kommen, und lässt nichts übrig', async () => {
		const [first, second] = await Promise.all([
			saveImage(fx.db, config, fx.a, game, await picture('jpeg')),
			saveImage(fx.db, config, fx.a, game, await picture('png'))
		]);
		const winner = imageId();
		expect([first, second]).toContain(winner);
		expect(files()).toEqual([`${winner}-gross.webp`, `${winner}-klein.webp`]);
	});
});

describe('readImage', () => {
	let id: string;
	beforeEach(async () => {
		id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg', 2000, 1000));
	});

	it('liefert groß und klein', async () => {
		expect((await inspect(await readImage(fx.db, config, fx.a, game, 'gross'))).width).toBe(1200);
		expect((await inspect(await readImage(fx.db, config, fx.a, game, 'klein'))).width).toBe(160);
	});

	it('verlangt, dass die Kennung des Bildes stimmt, wenn sie genannt wird', async () => {
		await readImage(fx.db, config, fx.a, game, 'gross', id);
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'gross', 'f'.repeat(32)), 'not_found');
	});

	it('ergibt für ein fremdes Konto, ein unbekanntes Spiel und ein Spiel ohne Bild not_found', async () => {
		await expectDomainRejection(readImage(fx.db, config, fx.b, game, 'gross'), 'not_found');
		await expectDomainRejection(readImage(fx.db, config, fx.b, game, 'klein', id), 'not_found');
		await expectDomainRejection(readImage(fx.db, config, fx.a, 9999, 'gross'), 'not_found');
		const plain = createGame(fx.db, fx.a, { title: 'Ohne', locationId: 1 }).id;
		await expectDomainRejection(readImage(fx.db, config, fx.a, plain, 'gross'), 'not_found');
	});

	it('ergibt not_found, wenn die Datei fehlt', async () => {
		rmSync(join(folder(), `${id}-gross.webp`));
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'gross'), 'not_found');
		await readImage(fx.db, config, fx.a, game, 'klein');
	});

	it('liest nie außerhalb des Bilderordners, auch wenn die Datenbank etwas anderes enthält', async () => {
		writeFileSync(join(root, 'geheim-gross.webp'), 'geheim');
		for (const evil of ['../../geheim', '..%2f..%2fgeheim', 'bild-1', '', `${'a'.repeat(31)}/`]) {
			fx.db.prepare('UPDATE games SET image_id = ? WHERE id = ?').run(evil, game);
			await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'gross'), 'not_found');
		}
	});
});

describe('removeImage', () => {
	it('entfernt die Kennung und beide Dateien', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await removeImage(fx.db, config, fx.a, game);
		expect(imageId()).toBeNull();
		expect(files()).toEqual([]);
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'gross'), 'not_found');
	});

	it('tut ohne Bild nichts und fragt nicht nach, ob das Spiel ein Bild hatte', async () => {
		await removeImage(fx.db, config, fx.a, game);
		expect(imageId()).toBeNull();
	});

	it('ergibt für ein fremdes oder unbekanntes Spiel not_found und lässt das Bild stehen', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await expectDomainRejection(removeImage(fx.db, config, fx.b, game), 'not_found');
		await expectDomainRejection(removeImage(fx.db, config, fx.a, 9999), 'not_found');
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
	});

	it('lässt andere Bilder des Kontos stehen', async () => {
		const other = createGame(fx.db, fx.a, { title: 'Anderes', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, other, await picture('jpeg'));
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await removeImage(fx.db, config, fx.a, game);
		expect(files()).toEqual([`${imageId(other)}-gross.webp`, `${imageId(other)}-klein.webp`]);
	});
});

describe('deleteGame und Bilder', () => {
	it('löscht mit dem Spiel auch beide Bilddateien, erst nachdem die Datenbank geändert ist', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const keep = createGame(fx.db, fx.a, { title: 'Bleibt', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, keep, await picture('jpeg'));
		deleteGame(fx.db, config, fx.a, game);
		expect(files()).toEqual([`${imageId(keep)}-gross.webp`, `${imageId(keep)}-klein.webp`]);
	});

	it('löscht bei einem Spiel mit Partien weder das Spiel noch das Bild', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		fx.db.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')").run(fx.a, game);
		expect(() => deleteGame(fx.db, config, fx.a, game)).toThrow();
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
	});

	it('löscht bei einem fremden Spiel nichts', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(() => deleteGame(fx.db, config, fx.b, game)).toThrow();
		expect(files()).toHaveLength(2);
	});

	it('behält die Bilder beim Archivieren', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		archiveGame(fx.db, fx.a, game);
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
		await readImage(fx.db, config, fx.a, game, 'klein', id);
	});

	it('meldet ein Spiel auch dann als gelöscht, wenn die Dateien nicht zu löschen sind', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		// Statt der Datei steht ein nicht leerer Ordner: Das Löschen scheitert.
		const path = join(folder(), `${id}-gross.webp`);
		rmSync(path);
		mkdirSync(path);
		writeFileSync(join(path, 'x'), 'x');
		deleteGame(fx.db, config, fx.a, game);
		expect(() => getGame(fx.db, fx.a, game)).toThrow();
		expect(log.mock.calls.flat().join(' ')).toMatch(/Bilder/);
		expect(log.mock.calls.flat().join(' ')).not.toContain(id);
	});
});

describe('removeOrphans', () => {
	const DAY = 24 * 60 * 60 * 1000;
	const now = new Date('2026-12-19T12:00:00Z');
	const ago = (days: number) => new Date(now.getTime() - days * DAY);

	function put(path: string, age: number, content = 'x') {
		mkdirSync(join(path, '..'), { recursive: true });
		writeFileSync(path, content);
		utimesSync(path, ago(age), ago(age));
	}
	const hex = (letter: string) => letter.repeat(32);

	it('löscht Verwaiste, die älter als einen Tag sind, und nichts sonst', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		for (const name of files()) utimesSync(join(folder(), name), ago(30), ago(30));
		const dir = folder();
		// Verwaist und alt: weg.
		put(join(dir, `${hex('a')}-gross.webp`), 2);
		put(join(dir, `${hex('a')}-klein.webp`), 2);
		put(join(dir, `.tmp-${hex('b')}-gross.webp`), 3);
		put(join(dir, `.tmp-${hex('b')}-klein.webp`), 3);
		// Verwaist, aber frisch (ein Bild, das gerade geschrieben wird): bleibt.
		put(join(dir, `${hex('c')}-gross.webp`), 0.5);
		put(join(dir, `.tmp-${hex('d')}-gross.webp`), 0.1);
		// Nicht von der App benannt: bleibt, wie alt es auch ist.
		put(join(dir, 'notizen.txt'), 90);
		put(join(dir, `${hex('e')}.webp`), 90);
		put(join(dir, `${hex('E')}-gross.webp`), 90);
		put(join(dir, `${hex('a')}-gross.webp.bak`), 90);
		put(join(dir, `..${hex('a')}-gross.webp`), 90);
		// Anderer Ordner im Bilderordner, auch einer, dessen Namen keine Kontonummer ist.
		put(join(root, 'images', 'sicherung', `${hex('a')}-gross.webp`), 90);
		put(join(root, 'images', `${hex('a')}-gross.webp`), 90);
		put(join(root, 'images', '07x', `${hex('a')}-gross.webp`), 90);
		// Außerhalb des Bilderordners.
		put(join(root, `${hex('a')}-gross.webp`), 90);

		const removed = await removeOrphans(fx.db, config, now);

		expect(removed).toBe(4);
		expect(readdirSync(dir).sort()).toEqual(
			[
				`${id}-gross.webp`,
				`${id}-klein.webp`,
				`${hex('c')}-gross.webp`,
				`.tmp-${hex('d')}-gross.webp`,
				'notizen.txt',
				`${hex('e')}.webp`,
				`${hex('E')}-gross.webp`,
				`${hex('a')}-gross.webp.bak`,
				`..${hex('a')}-gross.webp`
			].sort()
		);
		expect(existsSync(join(root, 'images', 'sicherung', `${hex('a')}-gross.webp`))).toBe(true);
		expect(existsSync(join(root, 'images', `${hex('a')}-gross.webp`))).toBe(true);
		expect(existsSync(join(root, 'images', '07x', `${hex('a')}-gross.webp`))).toBe(true);
		expect(existsSync(join(root, `${hex('a')}-gross.webp`))).toBe(true);
	});

	it('hält ein altes Bild, auf das ein Spiel des Kontos zeigt, aber nicht das eines anderen Kontos', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		for (const name of files()) utimesSync(join(folder(), name), ago(40), ago(40));
		// Dieselbe Kennung im Ordner des anderen Kontos ist dort verwaist.
		put(join(folder(fx.b), `${id}-gross.webp`), 40);
		expect(await removeOrphans(fx.db, config, now)).toBe(1);
		expect(files()).toHaveLength(2);
		expect(files(fx.b)).toEqual([]);
	});

	it('lässt Ordner von Konten in Ruhe, die es in der Datenbank nicht gibt', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		put(join(root, 'images', '999', `${hex('a')}-gross.webp`), 90);
		put(join(root, 'images', '999', `.tmp-${hex('b')}-klein.webp`), 90);
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
		expect(readdirSync(join(root, 'images', '999'))).toHaveLength(2);
	});

	it('tut nichts, solange die Datenbank kein einziges Spiel kennt: eine leere oder falsche Datenbank soll keine Bilder kosten', async () => {
		const empty = testDb();
		put(join(root, 'images', String(empty.a), `${hex('a')}-gross.webp`), 90);
		put(join(root, 'images', String(empty.a), `.tmp-${hex('b')}-gross.webp`), 90);
		expect(await removeOrphans(empty.db, config, now)).toBe(0);
		expect(readdirSync(join(root, 'images', String(empty.a)))).toHaveLength(2);
		// Mit einem Spiel (auch ohne Bild) räumt es auf.
		createGame(empty.db, empty.a, { title: 'Azul', locationId: createLocation(empty.db, empty.a, 'Zuhause') });
		expect(await removeOrphans(empty.db, config, now)).toBe(2);
	});

	it('folgt keinem Verweis und löscht keinen Ordner', async () => {
		const outside = join(root, 'draussen.webp');
		writeFileSync(outside, 'wichtig');
		mkdirSync(folder(), { recursive: true });
		symlinkSync(outside, join(folder(), `${hex('a')}-gross.webp`));
		mkdirSync(join(folder(), `${hex('b')}-gross.webp`));
		utimesSync(join(folder(), `${hex('b')}-gross.webp`), ago(9), ago(9));
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
		expect(existsSync(outside)).toBe(true);
		expect(files()).toHaveLength(2);
	});

	it('kommt ohne Bilderordner zurecht', async () => {
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
	});

	it('ist beim Start ohne Zeitangabe mit der jetzigen Zeit gerechnet', async () => {
		put(join(folder(), `${hex('a')}-gross.webp`), 2, 'x');
		const old = new Date(Date.now() - 2 * DAY);
		utimesSync(join(folder(), `${hex('a')}-gross.webp`), old, old);
		expect(await removeOrphans(fx.db, config)).toBe(1);
	});
});

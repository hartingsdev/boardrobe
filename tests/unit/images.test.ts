import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, deleteGame, archiveGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import {
	cleanUpImages,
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
import { until } from '../support/until.js';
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

// Makes it possible to let the writing of a file fail or wait on purpose, and to wait for the last look into a folder.
const fsHooks = vi.hoisted(() => ({
	open: undefined as undefined | ((...args: any[]) => Promise<any>),
	lastRead: undefined as undefined | Promise<unknown>
}));
vi.mock('node:fs/promises', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs/promises')>();
	return {
		...actual,
		open: (...args: Parameters<typeof actual.open>) => (fsHooks.open ?? actual.open)(...args),
		readdir: (...args: Parameters<typeof actual.readdir>) => (fsHooks.lastRead = actual.readdir(...args))
	};
});

const FORMAT = 'This format doesn’t work. Use a JPEG, PNG or WebP.';
const HEAVY = 'This picture needs too much memory to process. Save it smaller (25 megapixels at most) and choose it again.';
const UNREADABLE = 'This picture can’t be read. Use a different one.';

let fx: ReturnType<typeof testDb>;
let root: string;
let config: { dataDir: string };
let game: number;

beforeEach(() => {
	fx = testDb();
	root = mkdtempSync(join(tmpdir(), 'boardrobe-pictures-'));
	config = { dataDir: root };
	const home = createLocation(fx.db, fx.a, 'Home');
	game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home }).id;
});
afterEach(() => {
	fsHooks.open = undefined;
	vi.restoreAllMocks();
	rmSync(root, { recursive: true, force: true });
});

const folder = (account = fx.a) => join(root, 'images', String(account.accountId));
const files = (account = fx.a) => (existsSync(folder(account)) ? readdirSync(folder(account)).sort() : []);
const imageId = (id = game, account = fx.a) => getGame(fx.db, account, id).imageId;

describe('saveImage', () => {
	it('turns a JPEG with place and camera into a WebP without metadata and rotates it correctly', async () => {
		// Stored as 3000 × 2000, with the rotation “90° clockwise”: shown as 2000 × 3000.
		const source = await photo(3000, 2000, 6);
		expect(source.includes(CAMERA)).toBe(true);
		const before = await inspect(source);
		expect(before).toMatchObject({ format: 'jpeg', width: 3000, height: 2000, hasExif: true, orientation: 6 });

		const id = await saveImage(fx.db, config, fx.a, game, source);

		expect(id).toMatch(/^[0-9a-f]{32}$/);
		expect(imageId()).toBe(id);
		expect(files()).toEqual([`${id}-large.webp`, `${id}-small.webp`]);
		const large = await readImage(fx.db, config, fx.a, game, 'large');
		const small = await readImage(fx.db, config, fx.a, game, 'small');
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
			// Left red, right blue, rotated clockwise: red at the top, blue at the bottom.
			expect(near(await pixel(bytes, Math.floor(width / 2), 2), RED)).toBe(true);
			expect(near(await pixel(bytes, Math.floor(width / 2), height - 3), BLUE)).toBe(true);
		}
	});

	it('does not enlarge small pictures and also takes PNG and WebP', async () => {
		for (const format of ['png', 'webp'] as const) {
			await saveImage(fx.db, config, fx.a, game, await picture(format, 400, 300));
			expect(await inspect(await readImage(fx.db, config, fx.a, game, 'large'))).toMatchObject({
				format: 'webp',
				width: 400,
				height: 300
			});
			expect(await inspect(await readImage(fx.db, config, fx.a, game, 'small'))).toMatchObject({
				width: 160,
				height: 120
			});
		}
	});

	it('keeps the transparency of a PNG', async () => {
		await saveImage(fx.db, config, fx.a, game, await transparent());
		const large = await readImage(fx.db, config, fx.a, game, 'large');
		const { data, info } = await sharp(large).raw().toBuffer({ resolveWithObject: true });
		expect(info.channels).toBe(4);
		expect(data[3]).toBeLessThan(200);
	});

	it('limits very tall pictures to four times the width, so that WebP can encode them', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('png', 100, 12000));
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'large'))).toMatchObject({
			width: 40,
			height: 4800
		});
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'small'))).toMatchObject({
			width: 5,
			height: 640
		});
	});

	it('takes only the first picture of an animated WebP', async () => {
		await saveImage(fx.db, config, fx.a, game, await animated());
		const large = await readImage(fx.db, config, fx.a, game, 'large');
		expect(await inspect(large)).toMatchObject({ format: 'webp', width: 60, height: 40, pages: undefined });
		expect(near(await pixel(large, 30, 20), RED)).toBe(true);
	});

	it('replaces a picture: new identifier and address, the old files are gone, nothing is left over', async () => {
		const first = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const second = await saveImage(fx.db, config, fx.a, game, await picture('png'));
		expect(second).not.toBe(first);
		expect(imageId()).toBe(second);
		expect(files()).toEqual([`${second}-large.webp`, `${second}-small.webp`]);
	});

	it('replaces only the picture of this game', async () => {
		const other = createGame(fx.db, fx.a, { title: 'Other', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, other, await picture('jpeg'));
		const kept = imageId(other);
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(imageId(other)).toBe(kept);
		expect(files()).toHaveLength(4);
	});

	it('creates folder and files only for the user', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(statSync(folder()).mode & 0o777).toBe(0o700);
		for (const name of files()) expect(statSync(join(folder(), name)).mode & 0o777).toBe(0o600);
	});

	describe('rejects what does not work and leaves the old picture in place', () => {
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

		it('HEIC, SVG, GIF, TIFF, AVIF and a renamed text file', async () => {
			await rejected(heic, FORMAT);
			await rejected(svg, FORMAT);
			await rejected(renamedText, FORMAT);
			for (const format of ['gif', 'tiff', 'avif'] as const) await rejected(await picture(format), FORMAT);
		});

		it('an empty picture', async () => {
			await rejected(new Uint8Array(), 'Choose a picture.');
		});

		it('more than 10 MB', async () => {
			const limit = 10 * 1024 * 1024;
			const message = 'The picture is too large. The limit is 10 MB.';
			const small = await picture('jpeg');
			await rejected(Buffer.concat([small, Buffer.alloc(limit)]), message);
			await rejected(Buffer.concat([small, Buffer.alloc(limit - small.length + 1)]), message);
			// Exactly 10 MB are allowed.
			const exact = Buffer.concat([small, Buffer.alloc(limit - small.length)]);
			expect(exact.length).toBe(limit);
			await expect(saveImage(fx.db, config, fx.a, game, exact)).resolves.toMatch(/^[0-9a-f]{32}$/);
		});

		it('more than 50 megapixels, recognised from the header of the picture', async () => {
			const message = 'The picture has too many pixels. The limit is 50 megapixels.';
			await rejected(pngHeader(10_000, 10_000), message);
			await rejected(pngHeader(7072, 7072), message);
			await rejected(pngHeader(60_000, 1000), message);
			// Just below that it is read and fails only because the content is missing.
			await rejected(pngHeader(7071, 7071), 'This picture can’t be read. Use a different one.');
		});

		it('interlaced, progressive or 16-bit pictures above 25 megapixels: too much memory, recognised from the header', async () => {
			await rejected(pngHeader(6000, 5000, { interlaced: true }), HEAVY);
			await rejected(pngHeader(6000, 5000, { bitDepth: 16 }), HEAVY);
			await rejected(pngHeader(7000, 7000, { interlaced: true, bitDepth: 16 }), HEAVY);
			await rejected(await progressiveJpeg(5200, 5000), HEAVY);
			// Up to 25 megapixels they do not count as too heavy: here only decoding the header fails.
			await rejected(pngHeader(5000, 5000, { interlaced: true }), UNREADABLE);
			await rejected(pngHeader(5000, 5000, { bitDepth: 16 }), UNREADABLE);
			// An ordinary PNG (8 bits, not interlaced) may be up to 50 megapixels large.
			await rejected(pngHeader(7000, 7000), UNREADABLE);
		});

		it('a damaged picture', async () => {
			await rejected(brokenJpeg, 'This picture can’t be read. Use a different one.');
			const truncated = (await picture('jpeg', 800, 600)).subarray(0, 400);
			await rejected(truncated, 'This picture can’t be read. Use a different one.');
		});
	});

	it('leaves no files behind without an old picture if the check fails', async () => {
		await expectDomainRejection(saveImage(fx.db, config, fx.a, game, heic), 'invalid', 'image');
		expect(files()).toEqual([]);
		expect(imageId()).toBeNull();
	});

	it('does not exist for a game that is unknown or belongs to someone else, and writes nothing', async () => {
		const bytes = await picture('jpeg');
		await expectDomainRejection(saveImage(fx.db, config, fx.b, game, bytes), 'not_found');
		await expectDomainRejection(saveImage(fx.db, config, fx.a, 9999, bytes), 'not_found');
		// Not even an invalid picture reveals anything to a stranger: the answer is still “does not exist”.
		await expectDomainRejection(saveImage(fx.db, config, fx.b, game, heic), 'not_found');
		expect(existsSync(join(root, 'images'))).toBe(false);
		expect(imageId()).toBeNull();
	});

	it('clears up if the game has been deleted in the meantime', async () => {
		const bytes = await picture('jpeg');
		const pending = saveImage(fx.db, config, fx.a, game, bytes);
		deleteGame(fx.db, config, fx.a, game);
		await expectDomainRejection(pending, 'not_found');
		expect(files()).toEqual([]);
	});

	it.skipIf(process.getuid?.() === 0)(
		'leaves neither new files nor a change behind after an error while writing',
		async () => {
			const bytes = await picture('jpeg');
			const first = await saveImage(fx.db, config, fx.a, game, bytes);
			// The folder is not writable: even the first file fails.
			chmodSync(folder(), 0o500);
			try {
				await expect(saveImage(fx.db, config, fx.a, game, bytes)).rejects.toThrow();
			} finally {
				chmodSync(folder(), 0o700);
			}
			expect(imageId()).toBe(first);
			expect(files()).toEqual([`${first}-large.webp`, `${first}-small.webp`]);
		}
	);

	it('accepts a progressive JPEG with 25 megapixels and an ordinary one with almost 50 megapixels', async () => {
		await saveImage(fx.db, config, fx.a, game, await progressiveJpeg(5000, 5000));
		const big = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#3a7' } }).jpeg().toBuffer();
		await saveImage(fx.db, config, fx.a, game, big);
		expect(await inspect(await readImage(fx.db, config, fx.a, game, 'large'))).toMatchObject({ width: 1200, height: 1200 });
	});

	it('carries out one conversion after the other', async () => {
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
			createGame(fx.db, fx.a, { title: `Game ${index}`, locationId: 1 }).id
		);
		const bytes = await picture('jpeg', 1600, 1200);
		await Promise.all(games.map((id) => saveImage(fx.db, config, fx.a, id, bytes)));
		expect(most).toBe(1);
		for (const id of games) expect(imageId(id)).toMatch(/^[0-9a-f]{32}$/);
	});

	it('lets at most ten pictures wait and turns away more with an understandable message', async () => {
		// The test picture is made before `toBuffer` is halted; otherwise it would halt itself.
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
			createGame(fx.db, fx.a, { title: `Game ${index}`, locationId: 1 }).id
		);
		// One is running, ten are waiting.
		const accepted = games.slice(0, MAX_WAITING + 1).map((id) => saveImage(fx.db, config, fx.a, id, bytes));
		await until(() => conversionLoad().waiting === MAX_WAITING);
		expect(conversionLoad()).toEqual({ running: 1, waiting: MAX_WAITING });

		const refused = saveImage(fx.db, config, fx.a, games[MAX_WAITING + 1], bytes);
		await expect(refused).rejects.toBeInstanceOf(ImageBusyError);
		await expect(refused).rejects.toThrow('A lot of pictures are being processed right now. Try again in a minute.');
		expect(imageId(games[MAX_WAITING + 1])).toBeNull();

		release();
		await Promise.all(accepted);
		for (const id of games.slice(0, MAX_WAITING + 1)) expect(imageId(id)).toMatch(/^[0-9a-f]{32}$/);
		expect(conversionLoad()).toEqual({ running: 0, waiting: 0 });
		// After that it works again.
		await saveImage(fx.db, config, fx.a, games[MAX_WAITING + 1], bytes);
	});

	it('waits for both files before clearing up: if one fails, nothing is left of the other', async () => {
		const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
		const bytes = await picture('jpeg');
		const failed = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		fsHooks.open = async (path: string, ...rest: unknown[]) => {
			if (path.includes('-small.webp')) {
				failed.resolve();
				throw new Error('Disk full');
			}
			// The other file is created only later, after the first has already failed.
			await gate.promise;
			return (actual.open as (...a: unknown[]) => Promise<unknown>)(path, ...rest);
		};
		let settled = false;
		const saving = saveImage(fx.db, config, fx.a, game, bytes).finally(() => (settled = true));
		const rejected = expect(saving).rejects.toThrow('Disk full');
		await failed.promise;
		// Without waiting for the other file, clearing up (synchronous) and the error would come right now.
		await new Promise((resolve) => setImmediate(resolve));
		expect(settled).toBe(false);
		gate.resolve();
		await rejected;
		expect(files()).toEqual([]);
		expect(imageId()).toBeNull();
	});

	it('keeps the new picture if two pictures arrive almost at once, and leaves nothing over', async () => {
		const [first, second] = await Promise.all([
			saveImage(fx.db, config, fx.a, game, await picture('jpeg')),
			saveImage(fx.db, config, fx.a, game, await picture('png'))
		]);
		const winner = imageId();
		expect([first, second]).toContain(winner);
		expect(files()).toEqual([`${winner}-large.webp`, `${winner}-small.webp`]);
	});
});

describe('readImage', () => {
	let id: string;
	beforeEach(async () => {
		id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg', 2000, 1000));
	});

	it('returns large and small', async () => {
		expect((await inspect(await readImage(fx.db, config, fx.a, game, 'large'))).width).toBe(1200);
		expect((await inspect(await readImage(fx.db, config, fx.a, game, 'small'))).width).toBe(160);
	});

	it('demands that the identifier of the picture is right if it is given', async () => {
		await readImage(fx.db, config, fx.a, game, 'large', id);
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'large', 'f'.repeat(32)), 'not_found');
	});

	it('gives not_found for someone else’s account, an unknown game and a game without a picture', async () => {
		await expectDomainRejection(readImage(fx.db, config, fx.b, game, 'large'), 'not_found');
		await expectDomainRejection(readImage(fx.db, config, fx.b, game, 'small', id), 'not_found');
		await expectDomainRejection(readImage(fx.db, config, fx.a, 9999, 'large'), 'not_found');
		const plain = createGame(fx.db, fx.a, { title: 'Without', locationId: 1 }).id;
		await expectDomainRejection(readImage(fx.db, config, fx.a, plain, 'large'), 'not_found');
	});

	it('gives not_found if the file is missing', async () => {
		rmSync(join(folder(), `${id}-large.webp`));
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'large'), 'not_found');
		await readImage(fx.db, config, fx.a, game, 'small');
	});

	it('never reads outside the picture folder, even if the database contains something else', async () => {
		writeFileSync(join(root, 'secret-large.webp'), 'secret');
		for (const evil of ['../../secret', '..%2f..%2fsecret', 'picture-1', '', `${'a'.repeat(31)}/`]) {
			fx.db.prepare('UPDATE games SET image_id = ? WHERE id = ?').run(evil, game);
			await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'large'), 'not_found');
		}
	});
});

describe('removeImage', () => {
	it('removes the identifier and both files', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await removeImage(fx.db, config, fx.a, game);
		expect(imageId()).toBeNull();
		expect(files()).toEqual([]);
		await expectDomainRejection(readImage(fx.db, config, fx.a, game, 'large'), 'not_found');
	});

	it('does nothing without a picture and does not ask whether the game had one', async () => {
		await removeImage(fx.db, config, fx.a, game);
		expect(imageId()).toBeNull();
	});

	it('gives not_found for a game that is unknown or belongs to someone else and leaves the picture in place', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await expectDomainRejection(removeImage(fx.db, config, fx.b, game), 'not_found');
		await expectDomainRejection(removeImage(fx.db, config, fx.a, 9999), 'not_found');
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
	});

	it('leaves other pictures of the account in place', async () => {
		const other = createGame(fx.db, fx.a, { title: 'Other', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, other, await picture('jpeg'));
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		await removeImage(fx.db, config, fx.a, game);
		expect(files()).toEqual([`${imageId(other)}-large.webp`, `${imageId(other)}-small.webp`]);
	});
});

describe('deleteGame and pictures', () => {
	it('also deletes both picture files with the game, only after the database has been changed', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const keep = createGame(fx.db, fx.a, { title: 'Stays', locationId: 1 }).id;
		await saveImage(fx.db, config, fx.a, keep, await picture('jpeg'));
		deleteGame(fx.db, config, fx.a, game);
		expect(files()).toEqual([`${imageId(keep)}-large.webp`, `${imageId(keep)}-small.webp`]);
	});

	it('deletes neither the game nor the picture for a game with plays', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		fx.db.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')").run(fx.a.accountId, game);
		expect(() => deleteGame(fx.db, config, fx.a, game)).toThrow();
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
	});

	it('deletes nothing for someone else’s game', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		expect(() => deleteGame(fx.db, config, fx.b, game)).toThrow();
		expect(files()).toHaveLength(2);
	});

	it('keeps the pictures when archiving', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		archiveGame(fx.db, fx.a, game);
		expect(imageId()).toBe(id);
		expect(files()).toHaveLength(2);
		await readImage(fx.db, config, fx.a, game, 'small', id);
	});

	it('reports a game as deleted even if the files cannot be deleted', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		// Instead of the file there is a folder that is not empty: deleting fails.
		const path = join(folder(), `${id}-large.webp`);
		rmSync(path);
		mkdirSync(path);
		writeFileSync(join(path, 'x'), 'x');
		deleteGame(fx.db, config, fx.a, game);
		expect(() => getGame(fx.db, fx.a, game)).toThrow();
		expect(log.mock.calls.flat().join(' ')).toMatch(/Pictures/);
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

	it('deletes orphans older than a day and nothing else', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		for (const name of files()) utimesSync(join(folder(), name), ago(30), ago(30));
		const dir = folder();
		// Orphaned and old: gone.
		put(join(dir, `${hex('a')}-large.webp`), 2);
		put(join(dir, `${hex('a')}-small.webp`), 2);
		put(join(dir, `.tmp-${hex('b')}-large.webp`), 3);
		put(join(dir, `.tmp-${hex('b')}-small.webp`), 3);
		// Orphaned but fresh (a picture that is being written right now): stays.
		put(join(dir, `${hex('c')}-large.webp`), 0.5);
		put(join(dir, `.tmp-${hex('d')}-large.webp`), 0.1);
		// Not named by the app: stays, however old it is.
		put(join(dir, 'notes.txt'), 90);
		put(join(dir, `${hex('e')}.webp`), 90);
		put(join(dir, `${hex('E')}-large.webp`), 90);
		put(join(dir, `${hex('a')}-large.webp.bak`), 90);
		put(join(dir, `..${hex('a')}-large.webp`), 90);
		// Another folder in the picture folder, also one whose name is not an account id.
		put(join(root, 'images', 'backup', `${hex('a')}-large.webp`), 90);
		put(join(root, 'images', `${hex('a')}-large.webp`), 90);
		put(join(root, 'images', '07x', `${hex('a')}-large.webp`), 90);
		// Outside the picture folder.
		put(join(root, `${hex('a')}-large.webp`), 90);

		const removed = await removeOrphans(fx.db, config, now);

		expect(removed).toBe(4);
		expect(readdirSync(dir).sort()).toEqual(
			[
				`${id}-large.webp`,
				`${id}-small.webp`,
				`${hex('c')}-large.webp`,
				`.tmp-${hex('d')}-large.webp`,
				'notes.txt',
				`${hex('e')}.webp`,
				`${hex('E')}-large.webp`,
				`${hex('a')}-large.webp.bak`,
				`..${hex('a')}-large.webp`
			].sort()
		);
		expect(existsSync(join(root, 'images', 'backup', `${hex('a')}-large.webp`))).toBe(true);
		expect(existsSync(join(root, 'images', `${hex('a')}-large.webp`))).toBe(true);
		expect(existsSync(join(root, 'images', '07x', `${hex('a')}-large.webp`))).toBe(true);
		expect(existsSync(join(root, `${hex('a')}-large.webp`))).toBe(true);
	});

	it('keeps an old picture that a game of the account points to, but not that of another account', async () => {
		const id = await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		for (const name of files()) utimesSync(join(folder(), name), ago(40), ago(40));
		// The same identifier in the folder of the other account is orphaned there.
		put(join(folder(fx.b), `${id}-large.webp`), 40);
		expect(await removeOrphans(fx.db, config, now)).toBe(1);
		expect(files()).toHaveLength(2);
		expect(files(fx.b)).toEqual([]);
	});

	it('leaves folders of accounts alone that do not exist in the database', async () => {
		await saveImage(fx.db, config, fx.a, game, await picture('jpeg'));
		put(join(root, 'images', '999', `${hex('a')}-large.webp`), 90);
		put(join(root, 'images', '999', `.tmp-${hex('b')}-small.webp`), 90);
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
		expect(readdirSync(join(root, 'images', '999'))).toHaveLength(2);
	});

	it('does nothing as long as the database knows not a single game: an empty or wrong database must not cost any pictures', async () => {
		const empty = testDb();
		put(join(root, 'images', String(empty.a.accountId), `${hex('a')}-large.webp`), 90);
		put(join(root, 'images', String(empty.a.accountId), `.tmp-${hex('b')}-large.webp`), 90);
		expect(await removeOrphans(empty.db, config, now)).toBe(0);
		expect(readdirSync(join(root, 'images', String(empty.a.accountId)))).toHaveLength(2);
		// With a game (even without a picture) it clears up.
		createGame(empty.db, empty.a, { title: 'Azul', locationId: createLocation(empty.db, empty.a, 'Home') });
		expect(await removeOrphans(empty.db, config, now)).toBe(2);
	});

	it('follows no link and deletes no folder', async () => {
		const outside = join(root, 'outside.webp');
		writeFileSync(outside, 'important');
		mkdirSync(folder(), { recursive: true });
		symlinkSync(outside, join(folder(), `${hex('a')}-large.webp`));
		mkdirSync(join(folder(), `${hex('b')}-large.webp`));
		utimesSync(join(folder(), `${hex('b')}-large.webp`), ago(9), ago(9));
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
		expect(existsSync(outside)).toBe(true);
		expect(files()).toHaveLength(2);
	});

	it('copes without a picture folder', async () => {
		expect(await removeOrphans(fx.db, config, now)).toBe(0);
	});

	it('calculates with the current time at start-up if no time is given', async () => {
		put(join(folder(), `${hex('a')}-large.webp`), 2, 'x');
		const old = new Date(Date.now() - 2 * DAY);
		utimesSync(join(folder(), `${hex('a')}-large.webp`), old, old);
		expect(await removeOrphans(fx.db, config)).toBe(1);
	});

	it('reports at start-up how many files are gone, with the singular for one, and nothing if there are none', async () => {
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		try {
			const old = new Date(Date.now() - 2 * DAY);
			const cleanUp = async (...letters: string[]) => {
				const paths = letters.map((letter) => join(folder(), `${hex(letter)}-large.webp`));
				for (const path of paths) {
					put(path, 2);
					utimesSync(path, old, old);
				}
				const before = log.mock.calls.length;
				cleanUpImages({ config, db: fx.db });
				await until(() => log.mock.calls.length > before);
				expect(paths.some((path) => existsSync(path))).toBe(false);
			};
			// Without a picture folder a single look at the disk ends it.
			cleanUpImages({ config, db: fx.db });
			await fsHooks.lastRead?.catch(() => {});
			await new Promise((resolve) => setImmediate(resolve));
			expect(log).not.toHaveBeenCalled();
			await cleanUp('a');
			expect(log).toHaveBeenLastCalledWith('Pictures: 1 orphaned file removed.');
			await cleanUp('a', 'b');
			expect(log).toHaveBeenLastCalledWith('Pictures: 2 orphaned files removed.');
		} finally {
			log.mockRestore();
		}
	});
});

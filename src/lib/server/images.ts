// Own pictures of the games: check them, scale them down, store them without metadata as WebP under
// DATA_DIR/images/<account>/ and hand them out only within the same account.
//
// Every time a picture is saved it gets a new random identifier (`games.image_id`) and two files,
// `<identifier>-large.webp` and `<identifier>-small.webp`. Replacing a picture therefore gives a new
// address, and the browser may keep the old one for as long as it likes. Files are written under a
// temporary name (`.tmp-…`) and renamed only when everything is there; only then does the database change,
// and after that the old files are deleted. A crash in between leaves at most orphans, which
// `removeOrphans` removes at start-up once they are a day old.
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { lstat, mkdir, open, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
	MAX_HEAVY_IMAGE_PIXELS,
	MAX_IMAGE_BYTES,
	MAX_IMAGE_PIXELS,
	type ImageSize
} from '#lib/shared/picture.js';
import { englishText, problem, type PictureProblem } from '#lib/texts/problem.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { accountOf, sharedAccountOf, type GrantedReader, type Owner } from '#lib/server/scope.js';

export type ImageConfig = Pick<Config, 'dataDir'>;

/**
 * Only one picture is converted at a time: every conversion takes a lot of memory (measured at 49
 * megapixels: 15 to 196 MB for ordinary pictures, the most for lossless WebP, up to 254 MB for the heaviest
 * ones allowed; without the limit `MAX_HEAVY_IMAGE_PIXELS` it would be 465 MB; table in docs/operations.md).
 * Up to `MAX_WAITING` more wait; whoever comes after that gets `ImageBusyError`.
 */
export const MAX_CONVERSIONS = 1;
export const MAX_WAITING = 10;

export const PICTURES_BUSY = problem('picturesBusy');
/** So many pictures are already waiting that this one is no longer accepted. */
export class ImageBusyError extends Error {
	constructor() {
		super(englishText(PICTURES_BUSY));
		this.name = 'ImageBusyError';
	}
}

/** Width of the two sizes. The picture is never enlarged and never taller than four times the width. */
const WIDTH: Record<ImageSize, number> = { large: 1200, small: 160 };
const HEIGHT_FACTOR = 4;
const QUALITY: Record<ImageSize, number> = { large: 82, small: 80 };

const NO_GAME = problem('gameMissing');
/** An identifier consists of 32 lower-case hexadecimal digits; only then does it end up in a path. */
const ID = /^[0-9a-f]{32}$/;
/** Files of the app: finished or still temporary. `removeOrphans` deletes only these. */
const OWN_FILE = /^(\.tmp-)?([0-9a-f]{32})-(large|small)\.webp$/;
const TEMP_PREFIX = '.tmp-';
/** An orphan has to be this old to be deleted. */
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

// Only JPEG, PNG and WebP may be read. Everything else libvips could handle (SVG, HEIC, TIFF, PDF, GIF, …)
// is already blocked there, even if the check below should ever have a gap.
sharp.cache(false);
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

/** The format according to the first bytes, not the extension or the declared type. */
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

const invalid = (code: PictureProblem) => new DomainError('invalid', problem(code), 'image');

let running = 0;
const waiting: (() => void)[] = [];

/** How many conversions are running and how many are waiting. */
export const conversionLoad = () => ({ running, waiting: waiting.length });
/** Is it worth accepting a picture, or is the queue already full? */
export const isBusy = () => running >= MAX_CONVERSIONS && waiting.length >= MAX_WAITING;

/** Runs at most `MAX_CONVERSIONS` at the same time; more wait (up to `MAX_WAITING`) until a slot is free. */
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
		// The slot goes straight to the next one waiting.
		const next = waiting.shift();
		if (next) next();
		else running -= 1;
	}
}

/**
 * Checks the picture and converts it to the two sizes. Order: size of the file, format by content, number
 * of pixels from the header (before decoding), and only then the decoding. Only the first picture of a file
 * counts; rotation is applied, all metadata is dropped.
 */
async function convert(bytes: Uint8Array): Promise<Record<ImageSize, Buffer>> {
	if (bytes.length === 0) throw invalid('pictureEmpty');
	if (bytes.length > MAX_IMAGE_BYTES) throw invalid('pictureTooBig');
	if (sniff(bytes) === null) throw invalid('pictureFormat');

	const options = { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error', pages: 1 } as const;
	try {
		// Only the header is read; we check the limit ourselves so that the message is right.
		const { width = 0, height = 0, isProgressive, depth } = await sharp(bytes, { ...options, limitInputPixels: false }).metadata();
		if (width * height > MAX_IMAGE_PIXELS) throw invalid('pictureTooManyPixels');
		// Interlaced, progressive and more than 8 bits per colour: the whole picture is in memory while it is scaled down.
		if (width * height > MAX_HEAVY_IMAGE_PIXELS && (isProgressive || (depth !== undefined && depth !== 'uchar'))) {
			throw invalid('pictureTooHeavy');
		}
	} catch (problem) {
		if (problem instanceof DomainError) throw problem;
		throw invalid('pictureUnreadable');
	}

	return withSlot(async () => {
		try {
			const fit = (size: ImageSize) =>
				({ width: WIDTH[size], height: WIDTH[size] * HEIGHT_FACTOR, fit: 'inside', withoutEnlargement: true }) as const;
			// `rotate()` without a value rotates according to the EXIF data and deletes it; sharp writes no other metadata.
			const large = await sharp(bytes, options)
				.rotate()
				.resize(fit('large'))
				.webp({ quality: QUALITY.large })
				.toBuffer();
			// The small size is made from the large one: the picture is decoded only once.
			const small = await sharp(large).resize(fit('small')).webp({ quality: QUALITY.small }).toBuffer();
			return { large, small };
		} catch {
			throw invalid('pictureUnreadable');
		}
	});
}

const folderOf = (config: ImageConfig, id: number): string => {
	// Only a number becomes part of the path.
	if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid account id');
	return join(config.dataDir, 'images', String(id));
};
const accountFolder = (config: ImageConfig, owner: Owner): string => folderOf(config, accountOf(owner));
const fileName = (imageId: string, size: ImageSize, temporary = false) =>
	`${temporary ? TEMP_PREFIX : ''}${imageId}-${size}.webp`;

/** Identifier of the picture of a game in the account; `undefined` if the game does not exist there. */
function currentImageId(db: Database, owner: Owner, gameId: number): string | null | undefined {
	const row = db.prepare('SELECT image_id AS imageId FROM games WHERE id = ? AND account_id = ?').get(gameId, accountOf(owner)) as
		| { imageId: string | null }
		| undefined;
	return row === undefined ? undefined : row.imageId;
}

/** Throws `not_found` if the game does not exist in the account; this way an upload can be rejected before it is read. */
export function requireGame(db: Database, owner: Owner, gameId: number): void {
	if (currentImageId(db, owner, gameId) === undefined) throw new DomainError('not_found', NO_GAME);
}

/** Deletes both files of a picture without waiting. If that fails, an orphan is left; that is no reason to let the request fail. */
export function removeImageFiles(config: ImageConfig, owner: Owner, imageId: string | null): void {
	if (imageId === null || !ID.test(imageId)) return;
	for (const size of ['large', 'small'] as const) {
		try {
			rmSync(join(accountFolder(config, owner), fileName(imageId, size)), { force: true });
		} catch (problem) {
			// Only the kind of error: paths and identifiers do not belong in the log.
			console.error(`Pictures: a file could not be deleted (${(problem as NodeJS.ErrnoException).code ?? 'error'}).`);
		}
	}
}

async function writeFile(path: string, data: Buffer): Promise<void> {
	// `wx`: never overwrite an existing file.
	const handle = await open(path, 'wx', 0o600);
	try {
		await handle.writeFile(data);
		await handle.sync();
	} finally {
		await handle.close();
	}
}

/**
 * Stores the picture as the new picture of the game and returns its identifier. The old picture stays if
 * anything fails; otherwise its files are deleted after the change. Throws `not_found` for a game that does
 * not exist in the account, and `invalid` (field `image`) for a picture that cannot be used.
 */
export async function saveImage(
	db: Database,
	config: ImageConfig,
	owner: Owner,
	gameId: number,
	bytes: Uint8Array
): Promise<string> {
	requireGame(db, owner, gameId);
	const sizes = await convert(bytes);

	const imageId = randomBytes(16).toString('hex');
	const folder = accountFolder(config, owner);
	const place = (size: ImageSize, temporary = false) => join(folder, fileName(imageId, size, temporary));
	const clean = () => {
		for (const size of ['large', 'small'] as const) {
			rmSync(place(size, true), { force: true });
			rmSync(place(size), { force: true });
		}
	};

	try {
		await mkdir(folder, { recursive: true, mode: 0o700 });
		// Let both finish even if one fails: otherwise the other would still create its file after `clean`
		// below has already tidied up.
		const written = await Promise.allSettled([
			writeFile(place('large', true), sizes.large),
			writeFile(place('small', true), sizes.small)
		]);
		const failed = written.find((result) => result.status === 'rejected');
		if (failed) throw failed.reason;
		await rename(place('small', true), place('small'));
		await rename(place('large', true), place('large'));
	} catch (problem) {
		clean();
		throw problem;
	}

	let previous: string | null;
	try {
		previous = db
			.transaction(() => {
				const before = currentImageId(db, owner, gameId);
				// The game has been deleted in the meantime.
				if (before === undefined) throw new DomainError('not_found', NO_GAME);
				db.prepare('UPDATE games SET image_id = ? WHERE id = ? AND account_id = ?').run(imageId, gameId, accountOf(owner));
				return before;
			})
			.immediate();
	} catch (problem) {
		clean();
		throw problem;
	}
	removeImageFiles(config, owner, previous);
	return imageId;
}

/**
 * The picture of the game in this size. If the call gives the identifier (`imageId`, from the address), it
 * has to be that of the current picture; an old address gives `not_found`. A game that is unknown or
 * belongs to someone else and a game without a picture also give `not_found`.
 */
export async function readImage(
	db: Database,
	config: ImageConfig,
	owner: Owner,
	gameId: number,
	size: ImageSize,
	imageId?: string
): Promise<Buffer> {
	const current = currentImageId(db, owner, gameId);
	if (current === undefined) throw new DomainError('not_found', NO_GAME);
	if (current === null || !ID.test(current) || (imageId !== undefined && imageId !== current)) {
		throw new DomainError('not_found', problem('pictureMissing'));
	}
	return readPicture(join(accountFolder(config, owner), fileName(current, size)));
}

/** The content of a picture’s file; `not_found` if it is missing. */
async function readPicture(path: string): Promise<Buffer> {
	try {
		return await readFile(path);
	} catch (failure) {
		if ((failure as NodeJS.ErrnoException).code === 'ENOENT') throw new DomainError('not_found', problem('pictureMissing'));
		throw failure;
	}
}

/**
 * A picture for somebody who was let in by a link: only the small size, which is all the shared page shows, and only
 * if it is the current picture of a game on the shelf. Anything else gives `not_found`.
 */
export async function readSharedImage(
	db: Database,
	config: ImageConfig,
	viewer: GrantedReader,
	imageId: string
): Promise<Buffer> {
	const shown = db
		.prepare('SELECT 1 FROM games WHERE account_id = ? AND image_id = ? AND archived_at IS NULL')
		.get(sharedAccountOf(viewer), imageId);
	if (!shown || !ID.test(imageId)) throw new DomainError('not_found', problem('pictureMissing'));
	return readPicture(join(folderOf(config, sharedAccountOf(viewer)), fileName(imageId, 'small')));
}

/** Removes the picture of the game. Without a picture nothing happens; a game that is unknown or belongs to someone else gives `not_found`. */
export async function removeImage(db: Database, config: ImageConfig, owner: Owner, gameId: number): Promise<void> {
	const previous = db
		.transaction(() => {
			const before = currentImageId(db, owner, gameId);
			if (before === undefined) throw new DomainError('not_found', NO_GAME);
			if (before !== null) {
				db.prepare('UPDATE games SET image_id = NULL WHERE id = ? AND account_id = ?').run(gameId, accountOf(owner));
			}
			return before;
		})
		.immediate();
	removeImageFiles(config, owner, previous);
}

/**
 * Deletes orphans: files of the app under `DATA_DIR/images/<account id>/` that no game of the account
 * points to (or that still have a temporary name) and that are older than a day. Everything else stays:
 * files with other names, links, folders, folders of accounts that do not exist in the database, and
 * everything outside this folder. If the database knows no game at all, nothing happens. Returns the number
 * of deletions.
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
	// If the database knows not a single game, it is empty or the wrong one (newly created, reset): then
	// nothing points to the pictures, and yet they should not disappear because of that.
	if ((db.prepare('SELECT COUNT(*) FROM games').pluck().get() as number) === 0) return 0;
	let removed = 0;
	for (const account of accounts) {
		if (!account.isDirectory() || !/^[1-9]\d*$/.test(account.name)) continue;
		// A folder for which there is no account does not belong to this database.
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

/** At start-up: remove orphans without holding up the start. The result goes to the log, without names. */
export function cleanUpImages({ config, db }: { config: ImageConfig; db: Database }): void {
	removeOrphans(db, config).then(
		(removed) => {
			if (removed > 0) console.info(`Pictures: ${removed} orphaned ${removed === 1 ? 'file' : 'files'} removed.`);
		},
		(problem: unknown) => {
			const code = (problem as NodeJS.ErrnoException)?.code;
			console.error(`Pictures: clearing up failed: ${(problem as Error)?.name ?? 'Error'}${code ? ` ${code}` : ''}.`);
		}
	);
}
